// Evidence capture for P2 stage C (cosmetics, TEST MODE purchase, cloud sync, Spanish).
// Skipped unless CAPTURE_P2C=1. Loopback preview server and the 127.0.0.1 mock cloud only.
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { DEFAULT_PROFILE, encodeEnvelope } from '../../src/persist/schema';
import { startMockCloud } from '../mock-cloud/server';
import { VIEWPORTS, waitForLevel } from './helpers/page';

test.skip(!process.env.CAPTURE_P2C, 'evidence capture only');

const OUT = resolve(process.cwd(), 'docs/evidence/p2c');
const profileText = (...ids: string[]): string =>
  encodeEnvelope('profile', {
    ...DEFAULT_PROFILE,
    completedLevels: ids,
    lastPlayedLevelId: ids[ids.length - 1] ?? null,
    levels: Object.fromEntries(ids.map((id) => [id, { completions: 1, bestTicks: 900, checkpointRetries: 0 }])),
  });

async function seedProfile(page: Page, text: string): Promise<void> {
  await page.evaluate(
    (t) =>
      new Promise<void>((res, rej) => {
        const req = indexedDB.open('frostline-rescue', 1);
        req.onerror = () => rej(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(t, 'profile');
          tx.oncomplete = () => res();
          tx.onerror = () => rej(tx.error);
        };
      }),
    text,
  );
  await page.reload();
}

for (const vp of VIEWPORTS) {
  test(`p2c evidence ${vp.name}`, async ({ browser }) => {
    test.setTimeout(120_000);
    mkdirSync(OUT, { recursive: true });
    const shot = (page: Page, name: string) => page.screenshot({ path: `${OUT}/${vp.name}-${name}.png` });
    const mock = await startMockCloud();
    try {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();
      await page.goto('/');
      await page.getByTestId('title-cosmetics').click();
      await expect(page.getByTestId('cosmetics')).toBeVisible();
      await shot(page, 'cosmetics-catalogue');

      await page.getByTestId('cos-item-outfit-glacier').click();
      await expect(page.getByTestId('cosmetics-preview-name')).toHaveText('Preview: Glacier parka');
      await shot(page, 'cosmetic-preview');

      await page.getByTestId('cosmetics-equip').click();
      await page.getByTestId('cos-item-camp-lanterns').click();
      await page.getByTestId('cosmetics-equip').click();

      await page.getByTestId('cos-item-sled-aurora').click();
      await page.getByTestId('cosmetics-outcome-success').click();
      await shot(page, 'test-purchase-test-mode');
      await page.getByTestId('cosmetics-buy').click();
      await expect(page.getByTestId('cosmetics')).toHaveAttribute('data-last-purchase', 'success');
      await shot(page, 'test-purchase-success');

      await page.keyboard.press('Escape');
      await page.getByTestId('title-play').click();
      await waitForLevel(page, 'level-1');
      await page.waitForTimeout(1500);
      await shot(page, 'equipped-cosmetic-gameplay');

      // Cloud sync settings, off by default (no mock on this page).
      const p2 = await (await browser.newContext({ viewport: { width: vp.width, height: vp.height } })).newPage();
      await p2.goto(`/?cloudMock=${mock.port}`);
      await p2.getByTestId('title-settings').click();
      const section = p2.getByTestId('settings-section-cloud');
      await expect(section).toBeVisible();
      await expect(p2.getByTestId('setting-cloud-sync')).not.toBeChecked();
      await section.scrollIntoViewIfNeeded();
      await shot(p2, 'cloud-sync-settings-off');

      // Conflict: device A uploads, device B has different progress.
      const a = await (await browser.newContext({ viewport: { width: vp.width, height: vp.height } })).newPage();
      await a.goto(`/?cloudMock=${mock.port}`);
      await seedProfile(a, profileText('level-1'));
      await a.getByTestId('title-settings').click();
      await a.getByTestId('setting-cloud-sync').check();
      await a.getByTestId('cloud-signin').click();
      await expect(a.getByTestId('cloud-status')).toHaveAttribute('data-state', 'uploaded');

      const b = await (await browser.newContext({ viewport: { width: vp.width, height: vp.height } })).newPage();
      await b.goto(`/?cloudMock=${mock.port}`);
      await seedProfile(b, profileText('level-1', 'level-9'));
      await b.getByTestId('title-settings').click();
      await b.getByTestId('setting-cloud-sync').check();
      await b.getByTestId('cloud-signin').click();
      await expect(b.getByTestId('cloud-conflict')).toBeVisible();
      await b.getByTestId('cloud-conflict').scrollIntoViewIfNeeded();
      await shot(b, 'cloud-sync-conflict-choice');

      // Spanish screen: cosmetics catalogue.
      await b.getByTestId('settings-back').click();
      await b.getByTestId('title-settings').click();
      await b.getByTestId('setting-language-es').check();
      await b.getByTestId('settings-back').click();
      await b.getByTestId('title-cosmetics').click();
      await expect(b.getByTestId('cosmetics')).toBeVisible();
      await shot(b, 'spanish-cosmetics-catalogue');
    } finally {
      await mock.close();
    }
  });
}
