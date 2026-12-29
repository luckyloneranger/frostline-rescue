// P2 stage B evidence capture (not part of the default e2e suite). Run with:
//   PW_CHANNEL=chrome npx playwright test -c tools/evidence/playwright.p2b-evidence.config.ts
// Saves PNGs into docs/evidence/p2b/ at 390x844 and 1280x800: editor with a valid level, editor with
// a problem shown, play test, daily challenge screen, daily summary and a world pad label view.
// Off-host requests and console errors go to report-p2b.json.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getLevel } from '../../src/content/levels';
import { inject, waitForLevel } from '../../tests/e2e/helpers/page';
import { mutate, scriptedRun } from '../../tests/e2e/helpers/runs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = join(ROOT, 'docs/evidence/p2b');
mkdirSync(OUT, { recursive: true });
const VIEWPORTS = [
  { name: 'phone-390x844', width: 390, height: 844 },
  { name: 'desktop-1280x800', width: 1280, height: 800 },
] as const;
// 2027-01-01 (local) selects 'daily-first-flame-rush' on level-1 (see src/daily/select.ts).
const DAY = new Date(2027, 0, 1, 12, 0, 0);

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
const frames = (page: Page, n: number) =>
  page.evaluate((k) => new Promise<void>((done) => { let i = 0; const s = () => (++i >= k ? done() : requestAnimationFrame(s)); requestAnimationFrame(s); }), n);

for (const vp of VIEWPORTS) {
  test(`p2b evidence ${vp.name}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
    const page = await context.newPage();
    watch(page, vp.name);
    await page.clock.setFixedTime(DAY);

    // Editor with the default (valid) level.
    await page.goto('/');
    await page.getByTestId('title-editor').click();
    const editor = page.getByTestId('editor');
    await expect(editor).toBeVisible();
    await expect(page.getByTestId('editor-playtest')).toHaveAttribute('aria-disabled', 'false');
    expect(await editor.getAttribute('data-issues')).toBe('0');
    await shot(page, `${vp.name}-editor-valid-level`);

    // Play test of the valid level.
    await page.getByTestId('editor-playtest').click();
    await expect(page.getByTestId('playtest-banner')).toBeVisible();
    await page.waitForFunction(() => (window.__frostline?.sim.snapshot().tick ?? 0) > 5);
    await shot(page, `${vp.name}-editor-playtest`);
    await page.getByTestId('playtest-back').click();
    await expect(editor).toBeVisible();

    // Editor with a problem: paint terrain over the camp, then show the checks list.
    await page.getByTestId('editor-canvas').focus();
    await page.keyboard.press('t');
    await page.keyboard.press('Enter');
    expect(Number(await editor.getAttribute('data-issues'))).toBeGreaterThan(0);
    await page.getByTestId('editor-tab-issues').click();
    await expect(page.getByTestId('editor-issue-0')).toBeVisible();
    await expect(page.getByTestId('editor-playtest')).toHaveAttribute('aria-disabled', 'true');
    await shot(page, `${vp.name}-editor-error-shown`);
    await page.keyboard.press('Control+z');

    // Daily challenge screen and summary.
    await page.goto('/');
    await page.getByTestId('title-daily').click();
    const daily = page.getByTestId('daily');
    await expect(daily).toBeVisible();
    await expect(daily).toHaveAttribute('data-challenge', 'daily-first-flame-rush');
    await shot(page, `${vp.name}-daily-challenge-screen`);
    await page.getByTestId('daily-start').click();
    await waitForLevel(page, 'level-1');
    await inject(page, scriptedRun('level-1').won);
    await expect(daily).toHaveAttribute('data-mode', 'summary');
    await expect(page.getByTestId('daily-summary-status')).toBeVisible();
    await shot(page, `${vp.name}-daily-challenge-summary`);

    // World pad labels near the right map edge (labels clamped inside the view).
    await page.goto('/?level=level-1');
    await waitForLevel(page, 'level-1');
    const level = getLevel('level-1')!;
    const cp = await page.evaluate(() => window.__frostline!.sim.checkpoint());
    await inject(page, mutate(cp, (s) => { s.player.pos = { x: level.width - 1.5, y: level.pads[0]!.y }; }));
    await frames(page, 30);
    const labels = await page.evaluate(() => (window as unknown as { __frostlineLabels?: () => unknown[] }).__frostlineLabels?.() ?? []);
    expect(labels.length).toBeGreaterThan(0);
    await shot(page, `${vp.name}-world-pad-labels-right-edge`);

    await context.close();
  });
}

test.afterAll(() => {
  writeFileSync(join(OUT, 'report-p2b.json'), JSON.stringify(f, null, 2));
});
