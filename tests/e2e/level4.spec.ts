// P2 stage A browser tests for Level 4 "Driftwood Shore": boot and play (phone and desktop), offline
// boot and play after one online load (service-worker precache), and the Spanish HUD at 390x844 with
// the largest text size (heater and hazard chips never clipped). Servers are loopback only (config).
import { expect, test, type Locator, type Page } from '@playwright/test';
import type { Checkpoint, SimSnapshot } from '../../src/contracts';
import { DEFAULT_BALANCE } from '../../src/content/balance';
import { LEVEL_4 } from '../../src/content/level4';
import { createSim } from '../../src/sim';
import { Level4Autoplay } from '../integration/level4-autoplay';
import { VIEWPORTS, inject, snap, trackErrors, waitForLevel } from './helpers/page';
import { mutate } from './helpers/runs';

let wonCache: Checkpoint | null = null;
/** Level 4 won state from the deterministic scripted bot (same sim as the integration test). */
function level4Won(): Checkpoint {
  if (wonCache) return wonCache;
  const sim = createSim({ level: LEVEL_4, balance: DEFAULT_BALANCE });
  const bot = new Level4Autoplay(LEVEL_4);
  let s: SimSnapshot = sim.snapshot();
  for (let t = 0; t < 20 * 60 * 20 && s.phase !== 'won'; t++) {
    s = sim.step(bot.act(s));
    if (s.phase === 'failed') throw new Error(`level-4 bot failed: ${s.failure?.reason}`);
  }
  if (s.phase !== 'won') throw new Error('level-4 bot did not win');
  wonCache = sim.checkpoint();
  return wonCache;
}

async function moveUp(page: Page, ms = 1500): Promise<void> {
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(ms);
  await page.keyboard.up('ArrowUp');
}

for (const vp of VIEWPORTS) {
  test(`Level 4 boots, the player moves and the level can be completed (${vp.name})`, async ({ page }) => {
    const errors = trackErrors(page);
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('/?level=level-4');
    await waitForLevel(page, 'level-4');
    const start = (await page.evaluate(() => window.__frostline!.sim.snapshot())) as unknown as SimSnapshot;
    expect(start.width).toBe(16);
    expect(start.height).toBe(26);
    expect(start.survivors.map((s) => s.id).sort()).toEqual(['survivor-edda', 'survivor-nils', 'survivor-oskar']);
    expect(start.survivors.every((s) => s.status === 'hidden')).toBe(true);
    await expect(page.locator('.fr-hud')).toBeVisible();
    await expect(page.getByTestId('hud-objective')).toBeVisible();

    await moveUp(page);
    const moved = await snap(page);
    expect(moved.player.position.y).toBeLessThan(start.player.position.y - 0.5);

    // Completion: the bot's real won state shows the won overlay, complete with the way on to Level 5.
    await inject(page, level4Won());
    const overlay = page.getByTestId('hud-overlay');
    await expect(overlay).toHaveAttribute('data-kind', 'won');
    await expect(page.getByTestId('hud-btn-replay')).toBeVisible();
    await expect(page.getByTestId('hud-btn-next')).toBeVisible();
    expect(errors).toEqual([]);
  });
}

test('after one online load Level 4 boots and plays offline from the service worker', async ({ page, context }) => {
  const errors = trackErrors(page);
  const foreign: string[] = [];
  const failed: string[] = [];
  const notFromWorker: string[] = [];
  let offline = false;
  context.on('request', (r) => {
    const u = new URL(r.url());
    if (!['127.0.0.1', ''].includes(u.hostname) && u.protocol.startsWith('http')) foreign.push(r.url());
  });
  page.on('requestfailed', (r) => {
    if (r.failure()?.errorText !== 'net::ERR_ABORTED') failed.push(`${r.url()} ${r.failure()?.errorText}`);
  });
  page.on('response', (r) => {
    if (offline && r.url().startsWith('http') && !r.fromServiceWorker()) notFromWorker.push(r.url());
  });

  // One online load: the worker installs, precaches the build and controls the page.
  await page.goto('/');
  await page.waitForFunction(async () => {
    const reg = await navigator.serviceWorker.ready;
    return !!reg.active && navigator.serviceWorker.controller !== null;
  });
  const count = await page.evaluate(async () => {
    const names = (await caches.keys()).filter((n) => n.startsWith('frostline-rescue-'));
    return (await (await caches.open(names[0]!)).keys()).length;
  });
  expect(count).toBeGreaterThan(10);

  await context.setOffline(true);
  offline = true;
  await page.goto('/?level=level-4');
  await waitForLevel(page, 'level-4');
  await expect(page.locator('.fr-hud')).toBeVisible();
  const before = await snap(page);
  await moveUp(page);
  const after = await snap(page);
  expect(after.tick).toBeGreaterThan(before.tick + 10);
  expect(after.player.position.y).toBeLessThan(before.player.position.y - 0.5);

  await context.setOffline(false);
  expect(failed).toEqual([]);
  expect(notFromWorker).toEqual([]);
  expect(foreign).toEqual([]);
  expect(errors).toEqual([]);
});

/** The chip box is inside the viewport and its content (icon + text) is inside the chip box. */
async function expectFits(chip: Locator, page: Page): Promise<{ t: number; b: number }> {
  await expect(chip).toBeVisible();
  const vp = page.viewportSize()!;
  const m = await chip.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return {
      box: { l: r.left, t: r.top, r: r.right, b: r.bottom },
      kids: Array.from(el.children).map((c) => {
        const k = c.getBoundingClientRect();
        return { l: k.left, t: k.top, r: k.right, b: k.bottom };
      }),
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
  return { t: m.box.t, b: m.box.b };
}

test('Level 4 Spanish HUD at 390x844 with largest text: heater and hazard chips are not clipped', async ({ page }) => {
  const errors = trackErrors(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByTestId('title-settings').click();
  await page.getByTestId('setting-language-es').check();
  await page.getByTestId('setting-text-size').selectOption('1.5');
  await page.getByTestId('settings-back').click();
  await page.goto('/?level=level-4');
  await waitForLevel(page, 'level-4');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  const cp = await page.evaluate(() => window.__frostline!.sim.checkpoint());
  const heater = page.getByTestId('hud-heater');
  const hazard = page.getByTestId('hud-hazard');

  const expectStacked = async () => {
    const h = await expectFits(heater, page);
    const z = await expectFits(hazard, page);
    // The hazard chip sits above the heater chip and they do not overlap.
    expect(z.b).toBeLessThanOrEqual(h.t + 0.5);
  };

  // Carried heater + avalanche warning (player near the cornice, outside the zone).
  await inject(
    page,
    mutate(cp, (s) => {
      s.portableHeaters = [{ id: 'heater-coast', status: 'carried', ticksLeft: 600 }];
      s.hazards = { crossings: {}, broken: [], avalanches: { 'av-cornice': { phase: 'warning', ticksLeft: 110 } } };
      s.player.pos = { x: 9.5, y: 9.5 };
    }),
  );
  await expect(heater).toHaveAttribute('data-state', 'carried');
  await expect(hazard).toHaveAttribute('data-state', 'avalanche');
  await expect(hazard).toContainText(/\d/);
  await expectStacked();

  // Carried heater + critical ice (one crossing left) next to the causeway.
  await inject(
    page,
    mutate(cp, (s) => {
      s.portableHeaters = [{ id: 'heater-coast', status: 'carried', ticksLeft: 600 }];
      s.hazards = { crossings: { 'ice-w-north': 2, 'ice-e-north': 2, 'ice-w-south': 2, 'ice-e-south': 2 }, broken: [], avalanches: {} };
      s.player.pos = { x: 4.5, y: 10.5 };
    }),
  );
  await expect(hazard).toHaveAttribute('data-state', 'ice-critical');
  await expectStacked();

  // Cracked ice (two crossings left) shows its count.
  await inject(
    page,
    mutate(cp, (s) => {
      s.hazards = { crossings: { 'ice-w-south': 1, 'ice-e-south': 1 }, broken: [], avalanches: {} };
      s.player.pos = { x: 4.5, y: 10.5 };
    }),
  );
  await expect(hazard).toHaveAttribute('data-state', 'ice-cracked');
  await expectFits(hazard, page);
  expect(errors).toEqual([]);
});
