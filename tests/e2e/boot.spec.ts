import { expect, test } from '@playwright/test';

test('empty game boots, canvas renders and sim ticks', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/?level=level-1');
  await expect(page.locator('#game canvas')).toBeVisible();
  const tick = await page.waitForFunction(() => {
    const f = (window as unknown as { __frostline?: { sim: { snapshot(): { tick: number } } } }).__frostline;
    const t = f?.sim.snapshot().tick ?? 0;
    return t > 5 ? t : false;
  });
  expect(await tick.jsonValue()).toBeGreaterThan(5);
  expect(errors).toEqual([]);
});
