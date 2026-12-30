import { expect, test } from '@playwright/test';

// While the world holds still (pause, upgrade choice) the fire light must hold still too. It once fed
// its own flicker back every frame, so a few seconds of choosing an upgrade turned the screen white.
test('the fire light stays level while the world is on hold', async ({ page }) => {
  await page.goto('/?level=level-1');
  type Hook = { __frostline?: { sim: { snapshot(): { tick: number } }; session: { dispatch(a: { type: string }): void }; world: { fireLight: { intensity: number } } } };
  await page.waitForFunction(() => ((window as Hook).__frostline?.sim.snapshot().tick ?? 0) > 10);
  await page.evaluate(() => (window as Hook).__frostline!.session.dispatch({ type: 'PAUSE' }));
  await expect(page.getByTestId('hud-overlay').or(page.locator('.fr-overlay[data-kind=paused]')).first()).toBeVisible();
  const light = (): Promise<number> => page.evaluate(() => (window as Hook).__frostline!.world.fireLight.intensity);
  await page.waitForTimeout(200);
  const before = await light();
  await page.waitForTimeout(1200);
  expect(before).toBeGreaterThan(0);
  expect(await light()).toBeCloseTo(before, 5);
});
