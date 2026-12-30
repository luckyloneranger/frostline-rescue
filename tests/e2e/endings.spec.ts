// The moment between the end of a run and its card: saved at once, skippable by a press that does
// nothing else, and the card complete when it is shown.
import { expect, test, type Page } from '@playwright/test';
import { inject, trackErrors, waitForLevel } from './helpers/page';
import { failingState, scriptedRun } from './helpers/runs';

async function win(page: Page): Promise<void> {
  await page.goto('/?level=level-1');
  await waitForLevel(page, 'level-1');
  // Notes every size the card has had, and when the card and its first button were there.
  await page.evaluate(() => {
    const seen = { at: 0, card: 0, usable: 0, heights: [] as number[] };
    (window as unknown as { __seen: typeof seen }).__seen = seen;
    const look = (): void => {
      const over = document.querySelector<HTMLElement>('[data-testid=hud-overlay]')!;
      if (!seen.at && window.__frostline!.sim.snapshot().phase === 'won') seen.at = performance.now();
      if (!over.hidden) {
        seen.card ||= performance.now();
        const h = over.querySelector<HTMLElement>('.fr-dialog')!.offsetHeight;
        if (seen.heights.at(-1) !== h) seen.heights.push(h);
        if (!seen.usable && getComputedStyle(over.querySelector('.fr-btn')!).pointerEvents === 'auto') seen.usable = performance.now();
      }
      requestAnimationFrame(look);
    };
    look();
  });
  await inject(page, scriptedRun('level-1').won);
}

test('a win is celebrated first, saved at once, and the card never changes size', async ({ page }) => {
  const errors = trackErrors(page);
  await win(page);
  const overlay = page.getByTestId('hud-overlay');
  await expect(page.getByTestId('hud-cheer')).toBeVisible();
  // Already saved while the card is still to come.
  await page.waitForFunction(() => window.__frostline!.shell.profile.completedLevels.includes('level-1'));
  await expect(overlay).toBeHidden();
  await expect(overlay).toHaveAttribute('data-kind', 'won');
  await expect(page.getByTestId('hud-btn-next')).toBeFocused();
  await expect(overlay).toHaveAttribute('data-reveal', 'done');
  const seen = await page.evaluate(() => (window as unknown as { __seen: { at: number; card: number; usable: number; heights: number[] } }).__seen);
  expect(seen.heights).toHaveLength(1);
  expect(seen.card - seen.at).toBeGreaterThan(2000);
  expect(seen.usable - seen.at).toBeLessThan(4200); // 3.4 s by the clock, plus slow frames
  await page.getByTestId('hud-btn-next').click();
  await waitForLevel(page, 'level-2');
  expect(errors).toEqual([]);
});

test('closing the page during the celebration keeps the win', async ({ page }) => {
  await win(page);
  // On disk, not only in memory, while the card is still to come.
  const onDisk = (): Promise<string> =>
    page.evaluate(
      () =>
        new Promise<string>((done) => {
          const open = indexedDB.open('frostline-rescue', 1);
          open.onsuccess = () => {
            const read = open.result.transaction('kv').objectStore('kv').get('profile');
            read.onsuccess = () => {
              open.result.close();
              done(String(read.result));
            };
          };
        }),
    );
  await expect.poll(onDisk, { intervals: [50] }).toMatch(/completedLevels[^\]]*level-1/);
  await expect(page.getByTestId('hud-overlay')).toBeHidden();
  await page.reload();
  await waitForLevel(page, 'level-1');
  expect(await page.evaluate(() => window.__frostline!.shell.profile.completedLevels)).toContain('level-1');
});

for (const how of ['Enter', 'Space', 'click'] as const) {
  test(`skipping with ${how} brings the card and presses nothing on it`, async ({ page }) => {
    await win(page);
    await expect(page.getByTestId('hud-cheer')).toBeVisible();
    await page.waitForTimeout(450);
    if (how === 'click') await page.mouse.click(195, 560); // where the buttons come up
    else {
      await page.keyboard.down(how);
      await page.keyboard.down(how); // held: the browser repeats it
    }
    await expect(page.getByTestId('hud-btn-next')).toBeFocused({ timeout: 1200 });
    if (how !== 'click') {
      await page.keyboard.down(how);
      await page.keyboard.up(how);
    }
    await page.waitForTimeout(300);
    await expect(page.getByTestId('hud-overlay')).toHaveAttribute('data-kind', 'won');
    expect(await page.evaluate(() => window.__frostline!.sim.snapshot().phase)).toBe('won');
    // The next press is the player's own.
    if (how === 'click') await page.getByTestId('hud-btn-next').click();
    else await page.keyboard.press(how);
    await waitForLevel(page, 'level-2');
  });
}

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('a tap skips without pressing the button that comes up under it', async ({ page }) => {
    await win(page);
    await expect(page.getByTestId('hud-cheer')).toBeVisible();
    await page.waitForTimeout(450);
    await page.touchscreen.tap(195, 560);
    await expect(page.getByTestId('hud-overlay')).toBeVisible({ timeout: 1200 });
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.__frostline!.sim.snapshot().phase)).toBe('won');
    await page.getByTestId('hud-btn-next').tap();
    await waitForLevel(page, 'level-2');
  });
});

test('a loss takes a moment before its dialog; Retry has the focus', async ({ page }) => {
  await page.goto('/?level=level-1');
  await waitForLevel(page, 'level-1');
  const { current, retry } = failingState('level-1');
  await inject(page, current, retry);
  await page.waitForFunction(() => window.__frostline!.sim.snapshot().phase === 'failed');
  await expect(page.getByTestId('hud-overlay')).toBeHidden();
  await expect(page.getByTestId('hud-btn-retry')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('hud-overlay')).toBeHidden();
});
