// Level 3 browser acceptance (phone and desktop). Loads the level through the registry's `?level=` id.
// Skips with a clear reason until progression-persistence lands the registry (bootstrap is still LEVEL_1).
import { expect, test } from '@playwright/test';

type Snap = { levelId: string; tick: number; phase: string; width: number; height: number; player: { position: { x: number; y: number } }; survivors: { id: string; status: string }[]; camp: { pads: { id: string }[] } };
type Frostline = { sim: { snapshot(): Snap } };
const read = () => (window as unknown as { __frostline: Frostline }).__frostline.sim.snapshot();

const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
] as const;

for (const vp of VIEWPORTS) {
  test(`Level 3 boots and the player can move (${vp.name})`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('/?level=level-3');
    await expect(page.locator('#game canvas')).toBeVisible();
    await page.waitForFunction(() => (window as unknown as { __frostline?: Frostline }).__frostline?.sim.snapshot().tick! > 5);
    const start = await page.evaluate(read);
    test.skip(start.levelId !== 'level-3', 'level registry (?level=) not wired yet: progression-persistence');

    expect(start.width).toBe(16);
    expect(start.height).toBe(28);
    expect(start.survivors.map((s) => s.id).sort()).toEqual(['survivor-anka', 'survivor-bram', 'survivor-ilse', 'survivor-tomas']);
    expect(start.survivors.every((s) => s.status === 'hidden')).toBe(true);
    expect(start.camp.pads.map((p) => p.id)).toContain('pad-signal-tower');
    await expect(page.locator('.fr-hud')).toBeVisible();

    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(2000);
    await page.keyboard.up('ArrowUp');
    const moved = await page.evaluate(read);
    expect(moved.player.position.y).toBeLessThan(start.player.position.y - 0.5);
    expect(errors).toEqual([]);
  });
}
