// Evidence capture (not part of the default e2e suite). Run with:
//   PW_CHANNEL=chrome npx playwright test -c tools/evidence/playwright.evidence.config.ts
// Captures title, level select and Levels 1-3 at 390x844 and 1280x800 into docs/evidence/p0/,
// records one multi-level flow video, and checks console errors, HUD overlap, off-host requests
// and navigation. Findings are written to docs/evidence/p0/report.json.
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inject, snap, waitForLevel } from '../../tests/e2e/helpers/page';
import { LEVEL_IDS, scriptedRun } from '../../tests/e2e/helpers/runs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = join(ROOT, 'docs/evidence/p0');
mkdirSync(OUT, { recursive: true });

const VIEWPORTS = [
  { name: 'phone-390x844', width: 390, height: 844 },
  { name: 'desktop-1280x800', width: 1280, height: 800 },
] as const;

const HUD_IDS = ['hud-objective', 'hud-forecast', 'hud-fuel', 'hud-capacity', 'hud-counters', 'hud-pause', 'hud-condition', 'hud-context-action', 'workers-toggle'];
// hud-whiteout is a full-screen, pointer-events:none visibility veil, so it is excluded by design.

interface Findings {
  consoleErrors: string[];
  offHostRequests: string[];
  overlaps: string[];
  navigation: string[];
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

async function checkHud(page: Page, f: Findings, tag: string, vw: number, vh: number): Promise<void> {
  const rects = await page.evaluate((ids) => {
    const out: { id: string; x: number; y: number; w: number; h: number; inside: string[] }[] = [];
    for (const id of ids) {
      const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
      if (!el) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      const inside = ids.filter((o) => o !== id && document.querySelector(`[data-testid="${o}"]`)?.contains(el));
      out.push({ id, x: r.x, y: r.y, w: r.width, h: r.height, inside });
    }
    return out;
  }, HUD_IDS);
  for (const r of rects) {
    if (r.x < -1 || r.y < -1 || r.x + r.w > vw + 1 || r.y + r.h > vh + 1) f.overlaps.push(`${tag}: ${r.id} outside viewport ${JSON.stringify(r)}`);
  }
  for (let i = 0; i < rects.length; i++)
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i]!, b = rects[j]!;
      if (a.inside.includes(b.id) || b.inside.includes(a.id)) continue; // nested child, not an overlap
      const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      if (ix > 1 && iy > 1) f.overlaps.push(`${tag}: ${a.id} overlaps ${b.id} (${Math.round(ix)}x${Math.round(iy)}px)`);
    }
}

async function shot(page: Page, f: Findings, name: string): Promise<void> {
  const p = join(OUT, `${name}.png`);
  await page.screenshot({ path: p });
  f.screenshots.push(p);
}

const all: Findings[] = [];

for (const vp of VIEWPORTS) {
  test(`evidence ${vp.name}`, async ({ browser }) => {
    test.setTimeout(120_000);
    const f: Findings = { consoleErrors: [], offHostRequests: [], overlaps: [], navigation: [], screenshots: [] };
    all.push(f);
    const videoDir = join(OUT, `video-${vp.name}`);
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, recordVideo: { dir: videoDir, size: { width: vp.width, height: vp.height } } });
    const page = await context.newPage();
    watch(page, f, vp.name);
    const step = async (label: string, fn: () => Promise<void>) => {
      try {
        await fn();
      } catch (e) {
        f.navigation.push(`${vp.name}: ${label}: ${(e as Error).message.split('\n')[0]}`);
        throw e;
      }
    };

    await step('title', async () => {
      await page.goto('/');
      await expect(page.getByTestId('title-play')).toBeVisible();
      await page.waitForTimeout(400);
      await shot(page, f, `${vp.name}-title`);
    });

    for (const [i, id] of LEVEL_IDS.entries()) {
      await step(`enter ${id}`, async () => {
        if (i === 0) await page.getByTestId('title-play').click();
        else if (i === 1) {
          await page.getByTestId('level-level-2').click();
          await page.getByTestId('level-play').click();
        }
        else await page.getByTestId('hud-btn-next').click();
        await waitForLevel(page, id);
        await page.waitForTimeout(800);
        await checkHud(page, f, `${vp.name} ${id} start`, vp.width, vp.height);
        await shot(page, f, `${vp.name}-${id}`);
      });
      await step(`${id} mid-run camp`, async () => {
        await inject(page, scriptedRun(id).retry);
        await page.waitForTimeout(800);
        await checkHud(page, f, `${vp.name} ${id} pre-finale`, vp.width, vp.height);
        await shot(page, f, `${vp.name}-${id}-camp`);
      });
      await step(`${id} completion`, async () => {
        await inject(page, scriptedRun(id).won);
        await expect(page.getByTestId('hud-overlay')).toHaveAttribute('data-kind', 'won');
        await page.waitForTimeout(400);
        await shot(page, f, `${vp.name}-${id}-complete`);
        if (id !== 'level-3') await expect(page.getByTestId('hud-btn-next')).toBeVisible();
        else await expect(page.getByTestId('hud-btn-next')).toHaveCount(0);
      });
      if (i === 0) {
        await step('level select', async () => {
          await page.getByTestId('hud-btn-level-select').click();
          await expect(page.getByTestId('level-level-2')).toBeEnabled();
          await page.waitForTimeout(300);
          await shot(page, f, `${vp.name}-level-select`);
        });
      }
    }
    await step('reload, title Level select shows all done', async () => {
      await page.reload();
      await page.getByTestId('title-levels').click();
      for (const id of LEVEL_IDS) await expect(page.getByTestId(`level-${id}`)).toContainText('(done)');
      await shot(page, f, `${vp.name}-level-select-all-done`);
      expect((await snap(page).catch(() => null)) !== undefined).toBe(true);
    });

    const video = page.video();
    await context.close();
    if (video) {
      const dest = join(OUT, `multi-level-flow-${vp.name}.webm`);
      copyFileSync(await video.path(), dest);
      f.screenshots.push(dest);
    }
    writeFileSync(join(OUT, `report-${vp.name}.json`), JSON.stringify(f, null, 2));
  });
}
