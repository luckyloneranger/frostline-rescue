// Level 2 "Buried Road" browser acceptance (phone and desktop), loaded by id through the registry.
import { expect, test } from '@playwright/test';
import { VIEWPORTS, inject, snap, trackErrors, waitForLevel } from './helpers/page';
import { level2KitchenAtCamp } from './helpers/runs';

for (const vp of VIEWPORTS) {
  test(`Level 2 boots, the player moves and a Cook prepares meals (${vp.name})`, async ({ page }) => {
    const errors = trackErrors(page);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('/?level=level-2');
    await waitForLevel(page, 'level-2');
    const start = await snap(page);
    expect(start.survivors.map((s) => s.id).sort()).toEqual(['survivor-bruno', 'survivor-ines', 'survivor-tomas']);
    expect(start.camp.pads.map((p) => p.id)).toEqual(expect.arrayContaining(['pad-bridge', 'pad-workshop-2', 'pad-kitchen-1']));
    await expect(page.locator('.fr-hud')).toBeVisible();
    await expect(page.locator('.fr-obj-title')).not.toBeEmpty();

    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(1500);
    await page.keyboard.up('ArrowUp');
    expect((await snap(page)).player.position.y).toBeLessThan(start.player.position.y - 0.3);

    // FR-08 cook: assign from the role selector; one food becomes one meal within cookMealSec.
    await inject(page, level2KitchenAtCamp());
    await page.getByTestId('workers-toggle').click();
    await page.getByTestId('assign-survivor-ines-cook').click();
    await page.waitForFunction(() => (window.__frostline!.sim.snapshot() as unknown as { camp: { meals: number } }).camp.meals >= 1, null, { timeout: 10_000 });
    const after = await snap(page);
    expect(after.survivors.find((s) => s.id === 'survivor-ines')?.role).toBe('cook');
    expect(after.camp.storage.food).toBe(1);
    expect(errors).toEqual([]);
  });
}
