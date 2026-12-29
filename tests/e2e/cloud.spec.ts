// P2-8 cloud saves against the local mock cloud on 127.0.0.1 (started and closed by these tests):
// off by default with zero requests, no provider fails closed, upload / download between two
// devices, and a conflict resolved with the player's choice. Tokens are fake and made at test time.
import { expect, test, type Browser, type Page } from '@playwright/test';
import { DEFAULT_PROFILE, encodeEnvelope } from '../../src/persist/schema';
import { startMockCloud, type MockCloud } from '../mock-cloud/server';
import { trackErrors } from './helpers/page';

let mock: MockCloud;
test.beforeEach(async () => {
  mock = await startMockCloud();
});
test.afterEach(async () => {
  await mock.close();
});

const profileText = (...ids: string[]): string =>
  encodeEnvelope('profile', {
    ...DEFAULT_PROFILE,
    completedLevels: ids,
    lastPlayedLevelId: ids[ids.length - 1] ?? null,
    levels: Object.fromEntries(ids.map((id) => [id, { completions: 1, bestTicks: 900, checkpointRetries: 0 }])),
  });

/** Write a profile into this device's IndexedDB save store, then reload so the game reads it. */
async function seedProfile(page: Page, text: string): Promise<void> {
  await page.evaluate(
    (t) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('frostline-rescue', 1);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(t, 'profile');
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        };
      }),
    text,
  );
  await page.reload();
}

async function storedProfile(page: Page): Promise<string> {
  return page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const req = indexedDB.open('frostline-rescue', 1);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const get = req.result.transaction('kv', 'readonly').objectStore('kv').get('profile');
          get.onsuccess = () => resolve(String(get.result ?? ''));
          get.onerror = () => reject(get.error);
        };
      }),
  );
}

async function newDevice(browser: Browser, withMock = true): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto(withMock ? `/?cloudMock=${mock.port}` : '/');
  return page;
}

async function openSettings(page: Page): Promise<void> {
  await page.getByTestId('title-settings').click();
  await expect(page.getByTestId('settings-section-cloud')).toBeVisible();
}

test('off by default: the toggle is unchecked and the game makes zero cloud requests', async ({ browser }) => {
  const page = await newDevice(browser);
  const errors = trackErrors(page);
  await openSettings(page);
  await expect(page.getByTestId('setting-cloud-sync')).not.toBeChecked();
  await expect(page.getByTestId('cloud-status')).toHaveAttribute('data-state', 'idle');
  await expect(page.getByTestId('cloud-signin')).toHaveCount(0);
  await page.getByTestId('settings-back').click();
  await page.getByTestId('title-play').click();
  await page.waitForTimeout(500);
  expect(mock.requests).toEqual([]);
  expect(errors).toEqual([]);
});

test('with no provider configured, turning sync on fails closed with a clear message', async ({ browser }) => {
  const page = await newDevice(browser, false);
  const seen: string[] = [];
  page.on('request', (r) => seen.push(r.url()));
  await openSettings(page);
  await page.getByTestId('setting-cloud-sync').check();
  await expect(page.getByTestId('cloud-status')).toContainText('not available');
  await expect(page.getByTestId('settings-section-cloud')).toHaveAttribute('data-phase', 'unavailable');
  await expect(page.getByTestId('cloud-signin')).toHaveCount(0);
  expect(mock.requests).toEqual([]);
  const origin = new URL(page.url()).origin;
  expect(seen.filter((u) => !u.startsWith(origin + '/'))).toEqual([]);
});

test('the panel is available in Spanish', async ({ browser }) => {
  const page = await newDevice(browser);
  await openSettings(page);
  await page.getByTestId('setting-language-es').check();
  await expect(page.getByTestId('settings-section-cloud').locator('legend')).toHaveText('Guardado en la nube');
  await expect(page.getByTestId('cloud-status')).toContainText('desactivada');
});

test('upload from one device, download on a second, then resolve a conflict', async ({ browser }) => {
  // Device A: has progress, turns sync on, signs in: first upload.
  const a = await newDevice(browser);
  const errorsA = trackErrors(a);
  await seedProfile(a, profileText('level-1', 'level-2'));
  await openSettings(a);
  await a.getByTestId('setting-cloud-sync').check();
  await expect(a.getByTestId('cloud-signin')).toBeVisible();
  await a.getByTestId('cloud-signin').click();
  await expect(a.getByTestId('cloud-status')).toHaveAttribute('data-state', 'uploaded');
  expect(mock.stored()).toContain('"schemaVersion":1');
  expect(mock.stored()).toContain('level-2');
  expect(mock.requests.every((r) => r.method === 'OPTIONS' || r.path === '/auth/test-token' || r.authorized)).toBe(true);

  // Device B: fresh, turns sync on, signs in: downloads and reloads with the cloud progress.
  const b = await newDevice(browser);
  await openSettings(b);
  await b.getByTestId('setting-cloud-sync').check();
  await b.getByTestId('cloud-signin').click();
  await expect(b.getByTestId('cloud-status')).toHaveAttribute('data-state', 'downloaded');
  await b.waitForLoadState('load');
  await expect.poll(() => storedProfile(b)).toContain('level-2');

  // Syncing again changes nothing.
  await openSettings(b);
  await b.getByTestId('cloud-signin').click();
  await expect(b.getByTestId('cloud-status')).toHaveAttribute('data-state', 'in-sync');

  // A moves ahead and uploads.
  await seedProfile(a, profileText('level-1', 'level-2', 'level-3'));
  await openSettings(a);
  await a.getByTestId('cloud-signin').click();
  await expect(a.getByTestId('cloud-status')).toHaveAttribute('data-state', 'uploaded');
  expect(mock.stored()).toContain('level-3');

  // B changes differently without syncing first: both sides changed, so sync must stop.
  await seedProfile(b, profileText('level-1', 'level-2', 'level-4'));
  await openSettings(b);
  await b.getByTestId('cloud-signin').click();
  await expect(b.getByTestId('cloud-conflict')).toBeVisible();
  await expect(b.getByTestId('cloud-keep-device')).toBeVisible();
  await expect(b.getByTestId('cloud-keep-cloud')).toBeVisible();
  await expect(b.getByTestId('cloud-keep-newest')).toBeVisible();
  expect(mock.stored()).toContain('level-3');
  expect(mock.stored()).not.toContain('level-4');
  expect(await storedProfile(b)).toContain('level-4');

  // Keep this device: the cloud copy is replaced.
  await b.getByTestId('cloud-keep-device').click();
  await expect(b.getByTestId('cloud-status')).toHaveAttribute('data-state', 'uploaded');
  expect(mock.stored()).toContain('level-4');
  expect(mock.stored()).not.toContain('level-3');

  // A now has older progress than the cloud and has not changed: it downloads without a prompt.
  await a.getByTestId('cloud-sync-now').click();
  await expect(a.getByTestId('cloud-status')).toHaveAttribute('data-state', 'downloaded');
  await a.waitForLoadState('load');
  await expect.poll(() => storedProfile(a)).toContain('level-4');
  expect(errorsA).toEqual([]);
});

test('conflict: keep cloud replaces this device after a backup', async ({ browser }) => {
  const a = await newDevice(browser);
  await seedProfile(a, profileText('level-1'));
  await openSettings(a);
  await a.getByTestId('setting-cloud-sync').check();
  await a.getByTestId('cloud-signin').click();
  await expect(a.getByTestId('cloud-status')).toHaveAttribute('data-state', 'uploaded');

  const b = await newDevice(browser);
  await seedProfile(b, profileText('level-1', 'level-9'));
  await openSettings(b);
  await b.getByTestId('setting-cloud-sync').check();
  await b.getByTestId('cloud-signin').click();
  await expect(b.getByTestId('cloud-conflict')).toBeVisible();
  await b.getByTestId('cloud-keep-cloud').click();
  await expect(b.getByTestId('cloud-status')).toHaveAttribute('data-state', 'downloaded');
  await b.waitForLoadState('load');
  await expect.poll(() => storedProfile(b)).not.toContain('level-9');
  const backup = await b.evaluate(() => localStorage.getItem('frostline:cloud-backup'));
  expect(backup).toContain('level-9');
});
