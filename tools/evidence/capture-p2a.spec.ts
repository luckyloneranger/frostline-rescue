// P2 stage A evidence capture (not part of the default e2e suite). Run with:
//   PW_CHANNEL=chrome npx playwright test -c tools/evidence/playwright.p2a-evidence.config.ts
// Saves PNGs into docs/evidence/p2a/: Level 4 select entry, heater placed, hazard warning (390x844 and
// 1280x800) and the Spanish HUD (390x844). Off-host requests and console errors go to report-p2a.json.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inject, waitForLevel } from '../../tests/e2e/helpers/page';
import { mutate, scriptedRun } from '../../tests/e2e/helpers/runs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = join(ROOT, 'docs/evidence/p2a');
mkdirSync(OUT, { recursive: true });
const VIEWPORTS = [
  { name: 'phone-390x844', width: 390, height: 844 },
  { name: 'desktop-1280x800', width: 1280, height: 800 },
] as const;

const f = { consoleErrors: [] as string[], offHostRequests: [] as string[], screenshots: [] as string[] };
function watch(page: Page, tag: string): void {
  page.on('console', (m) => { if (m.type() === 'error') f.consoleErrors.push(`${tag}: ${m.text()}`); });
  page.on('pageerror', (e) => f.consoleErrors.push(`${tag}: pageerror ${e.message}`));
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (['http:', 'https:', 'ws:', 'wss:'].includes(u.protocol) && u.hostname !== '127.0.0.1') f.offHostRequests.push(`${tag}: ${r.url()}`);
  });
}
async function shot(page: Page, name: string): Promise<void> {
  const p = join(OUT, `${name}.png`);
  await page.waitForTimeout(600);
  await page.screenshot({ path: p });
  f.screenshots.push(p);
}

for (const vp of VIEWPORTS) {
  test(`p2a evidence ${vp.name}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = await context.newPage();
    watch(page, vp.name);
    await page.goto('/');
    await page.getByTestId('title-play').click();
    await waitForLevel(page, 'level-1');
    for (const [id, next] of [['level-1', 'level-2'], ['level-2', 'level-3']] as const) {
      await inject(page, scriptedRun(id).won);
      await expect(page.getByTestId('hud-overlay')).toHaveAttribute('data-kind', 'won');
      await page.getByTestId('hud-btn-next').click();
      await waitForLevel(page, next);
    }
    await inject(page, scriptedRun('level-3').won);
    await expect(page.getByTestId('hud-overlay')).toHaveAttribute('data-kind', 'won');
    await page.getByTestId('hud-btn-next').click();
    await waitForLevel(page, 'level-4');
    await page.getByTestId('hud-pause').click();
    await page.getByTestId('hud-btn-pause-title').click();
    await page.getByTestId('title-levels').click();
    await expect(page.getByTestId('level-level-4')).toBeVisible();
    await shot(page, `${vp.name}-level-4-select-entry`);

    await page.goto('/?level=level-4');
    await waitForLevel(page, 'level-4');
    const cp = await page.evaluate(() => window.__frostline!.sim.checkpoint());
    await inject(page, mutate(cp, (s) => {
      s.portableHeaters = [{ id: 'heater-coast', status: 'placed', x: 8.5, y: 12.5, ticksLeft: 900 }];
      s.player.pos = { x: 8.5, y: 13.5 };
    }));
    await expect(page.getByTestId('hud-heater')).toBeVisible();
    await shot(page, `${vp.name}-level-4-heater-placed-hud`);

    await inject(page, mutate(cp, (s) => {
      s.hazards = { crossings: {}, broken: [], avalanches: { 'av-cornice': { phase: 'warning', ticksLeft: 110 } } };
      s.player.pos = { x: 9.5, y: 9.5 };
    }));
    await expect(page.getByTestId('hud-hazard')).toHaveAttribute('data-state', 'avalanche');
    await shot(page, `${vp.name}-level-4-hazard-warning-avalanche`);

    await inject(page, mutate(cp, (s) => {
      s.hazards = { crossings: { 'ice-w-north': 2, 'ice-e-north': 2, 'ice-w-south': 2, 'ice-e-south': 2 }, broken: [], avalanches: {} };
      s.player.pos = { x: 4.5, y: 10.5 };
    }));
    await expect(page.getByTestId('hud-hazard')).toHaveAttribute('data-state', 'ice-critical');
    await shot(page, `${vp.name}-level-4-hazard-warning-ice`);

    if (vp.width === 390) {
      await page.goto('/');
      await page.getByTestId('title-settings').click();
      await page.getByTestId('setting-language-es').check();
      await page.getByTestId('settings-back').click();
      await page.goto('/?level=level-4');
      await waitForLevel(page, 'level-4');
      await expect(page.locator('html')).toHaveAttribute('lang', 'es');
      const cp2 = await page.evaluate(() => window.__frostline!.sim.checkpoint());
      await inject(page, mutate(cp2, (s) => {
        s.portableHeaters = [{ id: 'heater-coast', status: 'placed', x: 8.5, y: 12.5, ticksLeft: 900 }];
        s.hazards = { crossings: {}, broken: [], avalanches: { 'av-cornice': { phase: 'warning', ticksLeft: 110 } } };
        s.player.pos = { x: 9.5, y: 9.5 };
      }));
      await expect(page.getByTestId('hud-hazard')).toBeVisible();
      await shot(page, 'phone-390x844-level-4-spanish-hud');
    }
    await context.close();
    writeFileSync(join(OUT, 'report-p2a.json'), JSON.stringify(f, null, 2));
    expect(f.offHostRequests).toEqual([]);
  });
}
