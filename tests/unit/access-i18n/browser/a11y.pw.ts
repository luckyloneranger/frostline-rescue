// P1 access_i18n browser checks on the loopback preview build. Every step uses the keyboard
// only (no clicks): settings, language switch, all three levels and their summaries (won states
// injected from the deterministic bots, as in tests/e2e), level select, workers, pause and reload.
import { expect, test, type Page } from '@playwright/test';
import { inject, snap, trackErrors, waitForLevel } from '../../../e2e/helpers/page';
import { level1WorkerAtCamp, scriptedRun } from '../../../e2e/helpers/runs';

const focusedId = (page: Page): Promise<string | null> => page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null);

/** Press Tab until the element with `testid` has focus (fails after `max` presses). */
async function tabTo(page: Page, testid: string, max = 30): Promise<void> {
  for (let i = 0; i < max; i++) {
    if ((await focusedId(page)) === testid) return;
    await page.keyboard.press('Tab');
  }
  expect(await focusedId(page)).toBe(testid);
}

function watchNetwork(page: Page): string[] {
  const foreign: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if ((u.protocol === 'http:' || u.protocol === 'https:') && u.hostname !== '127.0.0.1') foreign.push(r.url());
  });
  return foreign;
}

test('keyboard-only: settings, Spanish, three levels, summaries, level select, reload', async ({ page }) => {
  const errors = trackErrors(page);
  const foreign = watchNetwork(page);
  await page.goto('/');
  await expect(page.getByTestId('title-play')).toBeFocused();

  // Title -> Settings (Continue is disabled and skipped by Tab).
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('title-settings')).toBeFocused();
  // Visible focus ring after keyboard navigation.
  const ring = await page.getByTestId('title-settings').evaluate((e) => getComputedStyle(e).outlineWidth + ' ' + getComputedStyle(e).outlineStyle);
  expect(ring).toBe('3px solid');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('setting-mute')).toBeFocused();

  // Separate particles toggle with Space; reduced motion stays off (FR-15).
  await tabTo(page, 'setting-reduced-particles');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('setting-reduced-particles')).toBeChecked();
  await expect(page.getByTestId('setting-reduced-particles')).toBeFocused(); // focus kept after redraw
  await expect(page.getByTestId('setting-reduced-motion')).not.toBeChecked();
  await expect(page.getByTestId('a11y-live')).toContainText('Reduce particles: on');

  // Music volume with the arrow keys (100 -> 80).
  await tabTo(page, 'setting-music-volume');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('setting-music-volume')).toHaveValue('80');
  await expect(page.getByTestId('setting-music-volume')).toHaveAttribute('aria-valuetext', '80%');

  // Haptics off.
  await tabTo(page, 'setting-haptics');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('setting-haptics')).not.toBeChecked();

  // Language -> Español with the keyboard.
  // Tab enters the radio group on the checked option; ArrowDown picks the next language.
  await tabTo(page, 'setting-language-en');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByTestId('setting-language-es')).toBeChecked();
  await expect(page.getByTestId('setting-language-es')).toBeFocused();
  await expect(page.locator('[data-screen=settings] h2')).toHaveText('Ajustes');
  await expect(page.getByTestId('settings-back')).toHaveText('Atr\u00e1s');
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('es');

  // Analytics copy is present and the toggle is off by default.
  await expect(page.getByTestId('setting-analytics')).not.toBeChecked();
  await expect(page.getByTestId('analytics-note')).toContainText('Nunca se env\u00eda nada');

  // Escape goes back to the title, now in Spanish.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('title-play')).toBeFocused();
  await expect(page.getByTestId('title-play')).toHaveText('Jugar');

  // Level 1 with WASD, then pause with Escape: focus lands on Resume and Tab stays in the dialog.
  await page.keyboard.press('Enter');
  await waitForLevel(page, 'level-1');
  const start = await snap(page);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(1200);
  await page.keyboard.up('KeyW');
  expect((await snap(page)).player.position.y).toBeLessThan(start.player.position.y - 0.3);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('hud-overlay')).toHaveAttribute('data-kind', 'paused');
  await expect(page.getByTestId('hud-btn-resume')).toBeFocused();
  await expect(page.getByTestId('hud-overlay')).toContainText('En pausa');
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="hud-overlay"]'))).toBe(true);
  }
  await page.keyboard.press('Escape'); // from a focused dialog button, Escape still resumes
  await expect(page.getByTestId('hud-overlay')).toBeHidden();

  // Workers: Tab to the toggle and a role button, Enter assigns, WASD still moves from the button.
  await inject(page, level1WorkerAtCamp());
  await expect(page.getByTestId('workers-toggle')).toBeVisible();
  await tabTo(page, 'workers-toggle');
  await page.keyboard.press('Enter');
  await tabTo(page, 'assign-survivor-mara-stoker');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('assign-survivor-mara-stoker')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('workers-toggle')).toHaveText('Trabajadores');
  const before = await snap(page);
  await page.keyboard.down('ArrowDown');
  await page.waitForTimeout(800);
  await page.keyboard.up('ArrowDown');
  expect((await snap(page)).player.position.y).toBeGreaterThan(before.player.position.y + 0.2);

  // Level 1 summary -> Next (focused) -> Level 2 -> Next -> Level 3.
  await inject(page, scriptedRun('level-1').won);
  await expect(page.getByTestId('hud-overlay')).toHaveAttribute('data-kind', 'won');
  await expect(page.getByTestId('hud-btn-next')).toBeFocused();
  await expect(page.getByTestId('hud-summary')).toContainText('Supervivientes rescatados');
  await page.keyboard.press('Enter');
  await waitForLevel(page, 'level-2');
  await inject(page, scriptedRun('level-2').won);
  await expect(page.getByTestId('hud-btn-next')).toBeFocused();
  await page.keyboard.press('Enter');
  await waitForLevel(page, 'level-3');
  await inject(page, scriptedRun('level-3').won);
  await expect(page.getByTestId('hud-overlay')).toHaveAttribute('data-kind', 'won');
  await expect(page.getByTestId('hud-btn-replay')).toBeFocused();

  // Summary -> Level select -> cards in Spanish -> Escape back to title.
  await tabTo(page, 'hud-btn-level-select');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('level-level-4')).toBeFocused();
  await expect(page.getByTestId('level-level-1')).toContainText('(completado)');
  await expect(page.getByTestId('level-level-3')).toContainText('Estaci\u00f3n silenciosa');
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('level-level-3')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('title-play')).toBeFocused();

  // Reload: every setting survived.
  await page.reload();
  await expect(page.getByTestId('title-play')).toHaveText('Jugar');
  await tabTo(page, 'title-settings');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('setting-reduced-particles')).toBeChecked();
  await expect(page.getByTestId('setting-reduced-motion')).not.toBeChecked();
  await expect(page.getByTestId('setting-haptics')).not.toBeChecked();
  await expect(page.getByTestId('setting-music-volume')).toHaveValue('80');
  await expect(page.getByTestId('setting-language-es')).toBeChecked();

  expect(errors).toEqual([]);
  expect(foreign).toEqual([]);
});

test('English stays the default and Tab is trapped in the menu screen', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await expect(page.getByTestId('title-play')).toHaveText('Play');
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('en');
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('[data-testid="screen"]'))).toBe(true);
  }
  expect(errors).toEqual([]);
});
