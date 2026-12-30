// Regressions: tab switches on the failure and completion screens, and Space at camp in the forecast.
import { expect, test } from '@playwright/test';
import { inject, setTabHidden, snap, trackErrors, waitForLevel } from './helpers/page';
import { failingState, justBeforeCheckpoint, mutate, scriptedRun } from './helpers/runs';

for (const id of ['retry', 'restart'] as const) {
  test(`failure screen: ${id} works after switching tabs`, async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/?level=level-1');
    await waitForLevel(page, 'level-1');
    const { current, retry } = failingState('level-1');
    await inject(page, current, retry);
    await expect(page.getByTestId('hud-overlay')).toHaveAttribute('data-kind', 'failure');
    await setTabHidden(page, true);
    await setTabHidden(page, false);
    await page.getByTestId(`hud-btn-${id}`).click();
    await expect(page.getByTestId('hud-overlay')).toBeHidden();
    expect((await snap(page)).phase).not.toBe('failed');
    expect(errors).toEqual([]);
  });
}

test('completion screen: switching tabs does not save the won run again', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('title-play').click();
  await waitForLevel(page, 'level-1');
  await inject(page, scriptedRun('level-1').won);
  await expect(page.getByTestId('hud-btn-next')).toBeVisible();
  await setTabHidden(page, true);
  await page.waitForTimeout(500); // long enough for a wrong save to land
  await setTabHidden(page, false);
  expect(await page.evaluate(() => window.__frostline!.shell.run)).toBeNull();
  // Continue goes on to the next level instead of reopening the finished one.
  await page.reload();
  await page.getByTestId('title-continue').click();
  await waitForLevel(page, 'level-2');
});

test('forecast: Space at camp feeds the furnace; only the storm button starts the blizzard', async ({ page }) => {
  await page.goto('/?level=level-1');
  await waitForLevel(page, 'level-1');
  await inject(page, mutate(justBeforeCheckpoint('level-1'), (s) => {
    s.weather = { stage: 'forecast', ticksRemaining: 1200 };
    s.camp.fuel = 3;
    s.camp.storage.coal = 4;
  }));
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__frostline!.sim.snapshot().camp.fuel > 6);
  expect((await snap(page)).weather.stage).toBe('forecast');
  // The button is still reachable from the keyboard.
  await page.getByTestId('hud-context-action').focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__frostline!.sim.snapshot().weather.stage === 'blizzard');
});
