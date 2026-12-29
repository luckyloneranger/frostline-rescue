// P1 evidence capture (not part of the default e2e suite). Run with:
//   PW_CHANNEL=chrome npx playwright test -c tools/evidence/playwright.p1-evidence.config.ts
// Saves PNGs at 390x844 and 1280x800 into docs/evidence/p1/: title, settings (en, es), level select,
// Levels 1-3 in play, a completion summary and the Level 2 sled. Records one title -> Level 1
// completion video. Off-host requests and console errors go to docs/evidence/p1/report-<vp>.json.
import { expect, test, type Page } from '@playwright/test';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inject, waitForLevel } from '../../tests/e2e/helpers/page';
import { mutate, scriptedRun } from '../../tests/e2e/helpers/runs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = join(ROOT, 'docs/evidence/p1');
mkdirSync(OUT, { recursive: true });

const VIEWPORTS = [
  { name: 'phone-390x844', width: 390, height: 844 },
  { name: 'desktop-1280x800', width: 1280, height: 800 },
] as const;

interface Findings {
  consoleErrors: string[];
  offHostRequests: string[];
  screenshots: string[];
}

function watch(page: Page, f: Findings, tag: string): void {
  page.on('console', (m) => {
    if (m.type() === 'error') f.consoleErrors.push(`${tag}: ${m.text()}`);
  });
  page.on('pageerror', (e) => f.consoleErrors.push(`${tag}: pageerror ${e.message}`));
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(u.protocol)) return;
    if (u.hostname !== '127.0.0.1') f.offHostRequests.push(`${tag}: ${r.url()}`);
  });
}

async function shot(page: Page, f: Findings, name: string): Promise<void> {
  const p = join(OUT, `${name}.png`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: p });
  f.screenshots.push(p);
}

for (const vp of VIEWPORTS) {
  test(`p1 evidence ${vp.name}`, async ({ browser }) => {
    const f: Findings = { consoleErrors: [], offHostRequests: [], screenshots: [] };
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = await context.newPage();
    watch(page, f, vp.name);

    await page.goto('/');
    await expect(page.getByTestId('title-play')).toBeVisible();
    await shot(page, f, `${vp.name}-title`);

    await page.getByTestId('title-settings').click();
    await expect(page.getByTestId('setting-language-es')).toBeVisible();
    await shot(page, f, `${vp.name}-settings-en`);
    await page.getByTestId('setting-language-es').check();
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await shot(page, f, `${vp.name}-settings-es`);
    // Back to English for the rest of the captures.
    await page.getByTestId('setting-language-en').check();
    await page.getByTestId('settings-back').click();

    // Unlock all levels by winning each one, so level select shows real summaries.
    await page.getByTestId('title-play').click();
    await waitForLevel(page, 'level-1');
    await shot(page, f, `${vp.name}-level-1-play`);
    await inject(page, scriptedRun('level-1').won);
    await expect(page.getByTestId('hud-overlay')).toHaveAttribute('data-kind', 'won');
    await shot(page, f, `${vp.name}-completion-summary`);

    await page.getByTestId('hud-btn-next').click();
    await waitForLevel(page, 'level-2');
    await shot(page, f, `${vp.name}-level-2-play`);

    const cp = await page.evaluate(() => window.__frostline!.sim.checkpoint());
    await inject(
      page,
      mutate(cp, (s) => {
        for (const p of s.camp.pads) if (p.id === 'pad-workshop-1') p.built = true;
        s.camp.buildings.workshop = 1;
        s.player.pos = { x: 1.5, y: 23.5 };
      }),
    );
    await page.waitForFunction(() => (window.__frostline!.sim.snapshot() as unknown as { sled?: { attached: boolean } }).sled?.attached === true, null, { timeout: 10_000 });
    await expect(page.getByTestId('hud-sled')).toBeVisible();
    await shot(page, f, `${vp.name}-sled`);

    await inject(page, scriptedRun('level-2').won);
    await expect(page.getByTestId('hud-overlay')).toHaveAttribute('data-kind', 'won');
    await page.getByTestId('hud-btn-next').click();
    await waitForLevel(page, 'level-3');
    await shot(page, f, `${vp.name}-level-3-play`);

    await page.getByTestId('hud-pause').click();
    await page.getByTestId('hud-btn-pause-title').click();
    await page.getByTestId('title-levels').click();
    await expect(page.getByTestId('level-level-3')).toBeVisible();
    await shot(page, f, `${vp.name}-level-select`);

    await context.close();
    writeFileSync(join(OUT, `report-${vp.name}.json`), JSON.stringify(f, null, 2));
    expect(f.offHostRequests).toEqual([]);
  });
}

test('p1 complete-flow recording (phone)', async ({ browser }) => {
  const videoDir = join(ROOT, 'test-results/evidence-p1/video');
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, recordVideo: { dir: videoDir, size: { width: 390, height: 844 } } });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByTestId('title-play')).toBeVisible();
  await page.waitForTimeout(1200);
  await page.getByTestId('title-play').click();
  await waitForLevel(page, 'level-1');
  // A few seconds of real keyboard play, then the scripted bot's won state is injected.
  for (const key of ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft']) {
    await page.keyboard.down(key);
    await page.waitForTimeout(900);
    await page.keyboard.up(key);
  }
  await inject(page, scriptedRun('level-1').retry);
  await page.waitForTimeout(2000);
  await inject(page, scriptedRun('level-1').won);
  await expect(page.getByTestId('hud-overlay')).toHaveAttribute('data-kind', 'won');
  await page.waitForTimeout(2000);
  const video = page.video();
  await context.close();
  if (video) copyFileSync(await video.path(), join(OUT, 'p1-flow-title-to-level-1-complete-phone.webm'));
});
