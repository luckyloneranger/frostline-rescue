// P2 stage B: at 390x844 no world pad label (cost, LOCKED, BUILD, %) is drawn cut off at the
// screen edge. The player is moved next to each pad row at both map edges; every label box that
// is on screen must lie fully inside the viewport. Reads `window.__frostlineLabels` (render-only hook).
import { expect, test, type Page } from '@playwright/test';
import { getLevel } from '../../src/content/levels';
import { inject, trackErrors, waitForLevel } from './helpers/page';
import { mutate } from './helpers/runs';

type LabelRect = { id: string; text: string; left: number; top: number; right: number; bottom: number };
declare global {
  interface Window {
    __frostlineLabels?: () => LabelRect[];
  }
}

const frames = (page: Page, n: number) =>
  page.evaluate((k) => new Promise<void>((done) => { let i = 0; const f = () => (++i >= k ? done() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);

for (const id of ['level-1', 'level-2', 'level-3', 'level-4']) {
  test(`${id} pad labels stay inside the 390x844 viewport`, async ({ page }) => {
    test.setTimeout(90_000); // 240 frames of 3D take about 30 s with software rendering
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = trackErrors(page);
    await page.goto(`/?level=${id}`);
    await waitForLevel(page, id);
    const level = getLevel(id)!;
    const cp = await page.evaluate(() => window.__frostline!.sim.checkpoint());
    const rows = [...new Set(level.pads.map((p) => p.y))];
    const vp = page.viewportSize()!;
    let checked = 0;
    for (const y of rows) {
      for (const x of [1.5, level.width - 1.5]) {
        await inject(page, mutate(cp, (s) => { s.player.pos = { x, y }; }));
        await frames(page, 30);
        const rects = await page.evaluate(() => window.__frostlineLabels?.() ?? []);
        for (const r of rects) {
          const onScreen = r.right > 0 && r.left < vp.width && r.bottom > 0 && r.top < vp.height;
          if (!onScreen) continue;
          checked++;
          const tol = 0.5;
          expect(r.left, `${r.id} "${r.text}" left`).toBeGreaterThanOrEqual(-tol);
          expect(r.right, `${r.id} "${r.text}" right`).toBeLessThanOrEqual(vp.width + tol);
          expect(r.top, `${r.id} "${r.text}" top`).toBeGreaterThanOrEqual(-tol);
          expect(r.bottom, `${r.id} "${r.text}" bottom`).toBeLessThanOrEqual(vp.height + tol);
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });
}
