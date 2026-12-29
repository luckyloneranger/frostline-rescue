// P2 stage A (P1 gap): at 390x844 the sled and portable-heater HUD chips stay fully inside the
// viewport, with Spanish text at the largest text size (1.5), and their text never spills out of the chip.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { inject, trackErrors, waitForLevel } from './helpers/page';
import { mutate } from './helpers/runs';

const useSpanishLargeText = async (page: Page): Promise<void> => {
  await page.goto('/');
  await page.getByTestId('title-settings').click();
  await page.getByTestId('setting-language-es').check();
  await page.getByTestId('setting-text-size').selectOption('1.5');
  await page.getByTestId('settings-back').click();
};

/** The chip box is inside the viewport, and its content (icon + text) is inside the chip box. */
async function expectFits(chip: Locator, page: Page): Promise<void> {
  await expect(chip).toBeVisible();
  const vp = page.viewportSize()!;
  const m = await chip.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const kids = Array.from(el.children).map((c) => c.getBoundingClientRect());
    return {
      box: { l: r.left, t: r.top, r: r.right, b: r.bottom },
      kids: kids.map((k) => ({ l: k.left, t: k.top, r: k.right, b: k.bottom })),
      overflowX: el.scrollWidth - el.clientWidth,
      overflowY: el.scrollHeight - el.clientHeight,
    };
  });
  const tol = 0.5;
  expect(m.box.l).toBeGreaterThanOrEqual(-tol);
  expect(m.box.t).toBeGreaterThanOrEqual(-tol);
  expect(m.box.r).toBeLessThanOrEqual(vp.width + tol);
  expect(m.box.b).toBeLessThanOrEqual(vp.height + tol);
  expect(m.overflowX).toBeLessThanOrEqual(1);
  expect(m.overflowY).toBeLessThanOrEqual(1);
  for (const k of m.kids) {
    expect(k.l).toBeGreaterThanOrEqual(m.box.l - tol);
    expect(k.r).toBeLessThanOrEqual(m.box.r + tol);
    expect(k.t).toBeGreaterThanOrEqual(m.box.t - tol);
    expect(k.b).toBeLessThanOrEqual(m.box.b + tol);
  }
}

test('Level 2 sled chip fits at 390x844 in Spanish with largest text (hint and attached)', async ({ page }) => {
  const errors = trackErrors(page);
  await useSpanishLargeText(page);
  await page.goto('/?level=level-2');
  await waitForLevel(page, 'level-2');
  const cp = await page.evaluate(() => window.__frostline!.sim.checkpoint());
  const withWorkshop = (x: number) =>
    mutate(cp, (s) => {
      for (const p of s.camp.pads) if (p.id === 'pad-workshop-1') p.built = true;
      s.camp.buildings.workshop = 1;
      s.player.pos = { x, y: 23.5 };
    });
  const chip = page.getByTestId('hud-sled');
  // Hint state: the longest sled text ("Súbete al trineo para cargar más").
  await inject(page, withWorkshop(4));
  await expect(chip).toHaveAttribute('data-state', 'nearby');
  await expectFits(chip, page);
  // Attached state.
  await inject(page, withWorkshop(1.5));
  await expect(chip).toHaveAttribute('data-state', 'attached');
  await expectFits(chip, page);
  expect(errors).toEqual([]);
});

test('Level 4 heater chip fits at 390x844 in Spanish with largest text (carried)', async ({ page }) => {
  const errors = trackErrors(page);
  await useSpanishLargeText(page);
  await page.goto('/?level=level-4');
  await waitForLevel(page, 'level-4');
  const cp = await page.evaluate(() => window.__frostline!.sim.checkpoint());
  await inject(
    page,
    mutate(cp, (s) => {
      // Longest heater text: "Calentador listo. Toca Colocar calentador."
      s.portableHeaters = [{ id: 'heater-coast', status: 'carried', ticksLeft: 600 }];
    }),
  );
  const chip = page.getByTestId('hud-heater');
  await expect(chip).toHaveAttribute('data-state', 'carried');
  await expectFits(chip, page);
  expect(errors).toEqual([]);
});
