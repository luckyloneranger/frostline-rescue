// Phase D integration acceptance: the shipped multi-level flow (title -> L1 -> level select -> L2 ->
// L3), failure and checkpoint retry for every level, the worker role selector, hidden-tab pause and
// keyboard, touch and pointer navigation. Won and failing states come from the deterministic sim
// (tests/e2e/helpers/runs.ts) and are injected through the `__frostline` hook.
import { expect, test } from '@playwright/test';
import { getLevel } from '../../src/content/levels';
import { VIEWPORTS, inject, setTabHidden, snap, stateHash, trackErrors, waitForLevel } from './helpers/page';
import { LEVEL_IDS, failingState, level1WorkerAtCamp, scriptedRun } from './helpers/runs';

for (const vp of VIEWPORTS) {
  test(`full flow: title -> Level 1 -> level select -> Level 2 -> Level 3 (${vp.name})`, async ({ page }) => {
    test.setTimeout(90_000);
    const errors = trackErrors(page);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('/');
    await expect(page.getByTestId('title-levels')).toHaveCount(0);

    // First launch: Play goes straight into Level 1.
    await page.getByTestId('title-play').click();
    await waitForLevel(page, 'level-1');
    await inject(page, scriptedRun('level-1').won);
    const overlay = page.getByTestId('hud-overlay');
    await expect(overlay).toHaveAttribute('data-kind', 'won');
    await expect(overlay).toContainText('Survivors rescued');
    await expect(page.getByTestId('hud-btn-next')).toBeVisible();
    await expect(page.getByTestId('hud-btn-replay')).toBeVisible();

    // Level select after Level 1: Level 2 unlocked, Level 3 still locked.
    await page.getByTestId('hud-btn-level-select').click();
    await expect(page.getByTestId('level-level-1')).toContainText('(done)');
    await page.getByTestId('level-level-3').click();
    await expect(page.getByTestId('level-play')).toBeDisabled();
    await page.getByTestId('level-level-2').click();
    await expect(page.getByTestId('level-play')).toBeEnabled();
    await page.getByTestId('level-play').click();
    await waitForLevel(page, 'level-2');
    const l2 = await snap(page);
    expect(l2.camp.pads.map((p) => p.id)).toContain('pad-bridge');

    // Level 2 completion -> Next level -> Level 3.
    await inject(page, scriptedRun('level-2').won);
    await expect(overlay).toHaveAttribute('data-kind', 'won');
    await page.getByTestId('hud-btn-next').click();
    await waitForLevel(page, 'level-3');

    // Level 3 completion offers Replay, Level select and Next level (Level 4, P2). The last-level
    // case (no Next level) is covered in tests/e2e/level4.spec.ts.
    await inject(page, scriptedRun('level-3').won);
    await expect(overlay).toHaveAttribute('data-kind', 'won');
    await expect(page.getByTestId('hud-btn-replay')).toBeVisible();
    await expect(page.getByTestId('hud-btn-level-select')).toBeVisible();
    await expect(page.getByTestId('hud-btn-next')).toBeVisible();

    // Progress survives a reload: title shows Level select with Levels 1-3 done.
    await page.reload();
    await page.getByTestId('title-levels').click();
    for (const id of LEVEL_IDS) await expect(page.getByTestId(`level-${id}`)).toContainText('(done)');

    // Replay from level select launches a fresh run.
    await page.getByTestId('level-level-1').click();
    await page.getByTestId('level-play').click();
    await waitForLevel(page, 'level-1');
    expect((await snap(page)).phase).toBe('playing');
    expect(errors).toEqual([]);
  });
}

for (const levelId of LEVEL_IDS) {
  test(`failure shows a clear cause and retry restores the pre-finale checkpoint (${levelId})`, async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto(`/?level=${levelId}`);
    await waitForLevel(page, levelId);
    const { current, retry } = failingState(levelId);
    await inject(page, current, retry);

    const overlay = page.getByTestId('hud-overlay');
    await expect(overlay).toHaveAttribute('data-kind', 'failure');
    await expect(page.getByTestId('hud-failure-cause')).not.toBeEmpty();
    const failed = await snap(page);
    expect(failed.phase).toBe('failed');
    expect(failed.failure?.reason).toBe('furnace-out');
    expect(failed.checkpointAvailable).toBe(true);

    await page.getByTestId('hud-btn-retry').click();
    await expect(overlay).toBeHidden();
    const after = await snap(page);
    expect(after.failure).toBeNull();
    expect(after.phase).not.toBe('failed');
    expect(after.tick).toBeGreaterThanOrEqual(retry.tick);
    expect(after.tick).toBeLessThan(retry.tick + 200);
    // Optional survivors may still be out in the snow; everyone the level requires is back at work.
    const required = getLevel(levelId)!.entities.flatMap((e) => (e.kind === 'survivor' && e.mandatory ? [e.id] : []));
    expect(after.survivors.filter((s) => required.includes(s.id)).map((s) => s.status)).toEqual(required.map(() => 'worker'));
    expect(errors).toEqual([]);
  });
}

test('worker role selector assigns a Stoker who moves coal into the furnace', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?level=level-1');
  await waitForLevel(page, 'level-1');
  await inject(page, level1WorkerAtCamp());
  await page.getByTestId('workers-toggle').click();
  await expect(page.getByTestId('workers-panel')).toBeVisible();
  const before = await snap(page);
  await page.getByTestId('assign-survivor-mara-stoker').click();
  await expect(page.getByTestId('assign-survivor-mara-stoker')).toHaveAttribute('aria-pressed', 'true');
  // The selector does not pause the world.
  expect((await snap(page)).phase).toBe('playing');
  await page.waitForFunction(
    (coal) => (window.__frostline!.sim.snapshot().camp.storage.coal ?? 0) < coal,
    before.camp.storage.coal ?? 0,
    { timeout: 10_000 },
  );
  const after = await snap(page);
  expect(after.survivors.find((s) => s.id === 'survivor-mara')?.role).toBe('stoker');
  expect(errors).toEqual([]);
});

test('a hidden tab pauses the sim, then a compact resume overlay continues it', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?level=level-1');
  await waitForLevel(page, 'level-1');
  await setTabHidden(page, true);
  await page.waitForFunction(() => window.__frostline!.sim.snapshot().phase === 'paused');
  const frozen = await snap(page);
  const hash = await stateHash(page);
  await page.waitForTimeout(1500);
  expect(await stateHash(page)).toBe(hash);

  await setTabHidden(page, false);
  await expect(page.getByTestId('resume-btn')).toBeVisible();
  await page.waitForTimeout(300);
  expect((await snap(page)).tick).toBe(frozen.tick);
  await page.getByTestId('resume-btn').click();
  await page.waitForFunction((t) => window.__frostline!.sim.snapshot().tick > t, frozen.tick);
  expect(errors).toEqual([]);
});

test('keyboard-only navigation: title, settings, play, move, pause and resume', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('title-play')).toBeFocused();
  // Tab to Settings (Continue is disabled on a fresh profile, so it is skipped).
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('title-settings')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.getByTestId('setting-mute').focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('setting-mute')).toBeChecked();
  await page.getByTestId('settings-back').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('title-play')).toBeFocused();
  await page.keyboard.press('Enter');
  await waitForLevel(page, 'level-1');

  const start = await snap(page);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1500);
  await page.keyboard.up('KeyW');
  expect((await snap(page)).player.position.y).toBeLessThan(start.player.position.y - 0.3);

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('hud-overlay')).toHaveAttribute('data-kind', 'paused');
  await page.getByTestId('hud-btn-resume').focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('hud-overlay')).toBeHidden();
  expect(errors).toEqual([]);
});

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('touch: tap Play, then drag the floating joystick to move', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/');
    await page.getByTestId('title-play').tap();
    await waitForLevel(page, 'level-1');
    const start = await snap(page);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 150, y: 700 }] });
    for (let i = 1; i <= 6; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 150 + i * 14, y: 700 }] });
    }
    await page.waitForTimeout(1500);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect((await snap(page)).player.position.x).toBeGreaterThan(start.player.position.x + 0.3);

    await page.getByTestId('hud-pause').tap();
    await expect(page.getByTestId('hud-overlay')).toHaveAttribute('data-kind', 'paused');
    await page.getByTestId('hud-btn-resume').tap();
    await expect(page.getByTestId('hud-overlay')).toBeHidden();
    expect(errors).toEqual([]);
  });
});

test('pointer: mouse clicks drive menus and a mouse drag moves the player', async ({ page }) => {
  const errors = trackErrors(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await page.getByTestId('title-settings').click();
  await page.getByTestId('setting-text-size').selectOption('1.25');
  expect(await page.locator('#game').evaluate((el) => (el as HTMLElement).style.getPropertyValue('--fr-ts'))).toBe('1.25');
  await page.getByTestId('settings-back').click();
  await page.getByTestId('title-play').click();
  await waitForLevel(page, 'level-1');
  const start = await snap(page);
  const box = (await page.locator('#game').boundingBox())!;
  const y = box.y + box.height * 0.8;
  await page.mouse.move(box.x + box.width * 0.4, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.4 + 90, y, { steps: 6 });
  await page.waitForTimeout(1200);
  await page.mouse.up();
  expect((await snap(page)).player.position.x).toBeGreaterThan(start.player.position.x + 0.3);
  expect(errors).toEqual([]);
});
