// Title, settings, save and resume acceptance (phone and desktop).
import { expect, test } from '@playwright/test';

type Frostline = { sim: { snapshot(): { tick: number; phase: string } } };
const tickOf = () => (window as unknown as { __frostline: Frostline }).__frostline.sim.snapshot().tick;

for (const vp of [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
]) {
  test(`title, settings, Play, refresh and Continue (${vp.name})`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('/');
    await expect(page.getByTestId('title-play')).toBeVisible();
    await expect(page.getByTestId('title-continue')).toBeDisabled();
    await expect(page.getByTestId('title-levels')).toHaveCount(0);

    await page.getByTestId('title-settings').click();
    await page.getByTestId('setting-high-contrast').check();
    await page.getByTestId('setting-reduced-motion').check();
    await page.getByTestId('setting-mute').check();
    await expect(page.locator('#game.fr-high-contrast')).toHaveCount(1);
    await page.getByTestId('settings-back').click();

    await page.getByTestId('title-play').click();
    await expect(page.locator('#game canvas')).toBeVisible();
    await page.waitForFunction(() => (window as unknown as { __frostline?: Frostline }).__frostline?.sim.snapshot().tick! > 5);
    await page.getByTestId('hud-pause').click();
    await expect(page.getByTestId('hud-overlay')).toBeVisible();
    await page.getByTestId('hud-btn-pause-title').click();
    await expect(page.getByTestId('title-continue')).toBeEnabled();

    await page.reload();
    await expect(page.getByTestId('title-continue')).toBeEnabled();
    await expect(page.locator('#game.fr-high-contrast')).toHaveCount(1);
    await page.getByTestId('title-continue').click();
    await expect(page.getByTestId('resume-btn')).toBeVisible();
    const frozen = await page.evaluate(tickOf);
    await page.waitForTimeout(500);
    expect(await page.evaluate(tickOf)).toBe(frozen);
    await page.getByTestId('resume-btn').click();
    await page.waitForFunction((t) => (window as unknown as { __frostline: Frostline }).__frostline.sim.snapshot().tick > t, frozen);
    expect(errors).toEqual([]);
  });
}
