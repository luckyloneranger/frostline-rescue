// FR-14 / spec 13 browser test 10: after one online load, with the network disabled, the title,
// settings, saves and all three levels still work, served by the service worker.
import { expect, test } from '@playwright/test';
import { trackErrors, waitForLevel, waitForSavedTick, snap } from './helpers/page';

test('after one online load the game works fully offline (title, settings, saves, levels 1-3)', async ({ page, context }) => {
  const errors = trackErrors(page);
  const foreign: string[] = [];
  const failed: string[] = [];
  context.on('request', (r) => {
    const u = new URL(r.url());
    if (!['127.0.0.1', ''].includes(u.hostname) && u.protocol.startsWith('http')) foreign.push(r.url());
  });
  const notFromWorker: string[] = [];
  let offline = false;
  // ERR_ABORTED is a request cancelled by the next page.goto, not a cache miss.
  page.on('requestfailed', (r) => {
    if (r.failure()?.errorText !== 'net::ERR_ABORTED') failed.push(`${r.url()} ${r.failure()?.errorText}`);
  });
  page.on('response', (r) => {
    if (offline && r.url().startsWith('http') && !r.fromServiceWorker()) notFromWorker.push(r.url());
  });

  // 1. One online load: the worker installs, precaches the build and claims this page.
  await page.goto('/');
  await page.waitForFunction(async () => {
    const reg = await navigator.serviceWorker.ready;
    return !!reg.active && navigator.serviceWorker.controller !== null;
  });
  const cached = await page.evaluate(async () => {
    const names = (await caches.keys()).filter((n) => n.startsWith('frostline-rescue-'));
    const cache = await caches.open(names[0]!);
    return { names, count: (await cache.keys()).length };
  });
  expect(cached.names).toHaveLength(1);
  expect(cached.count).toBeGreaterThan(10);

  // Change a setting and create a save while online.
  await page.getByTestId('title-settings').click();
  await page.getByTestId('setting-text-size').selectOption('1.25');
  await page.getByTestId('settings-back').click();
  await page.getByTestId('title-play').click();
  await waitForLevel(page, 'level-1');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__frostline!.sim.snapshot().phase === 'paused');
  await waitForSavedTick(page, (await snap(page)).tick);

  // 2. Network off. Reload: title, the saved setting and Continue come back from cache + storage.
  await context.setOffline(true);
  offline = true;
  await page.reload();
  await expect(page.getByTestId('title-play')).toBeVisible();
  expect(await page.locator('#game').evaluate((el) => (el as HTMLElement).style.getPropertyValue('--fr-ts'))).toBe('1.25');
  await expect(page.getByTestId('title-continue')).toBeEnabled();
  await page.getByTestId('title-settings').click();
  await expect(page.getByTestId('setting-text-size')).toHaveValue('1.25');
  await page.getByTestId('settings-back').click();
  await page.getByTestId('title-continue').click();
  await waitForLevel(page, 'level-1');

  // 3. Every shipped level boots and runs offline (cold navigation, query string included).
  for (const id of ['level-1', 'level-2', 'level-3']) {
    await page.goto(`/?level=${id}`);
    await waitForLevel(page, id);
    await page.waitForFunction(() => window.__frostline!.sim.snapshot().tick > 30);
    await expect(page.locator('.fr-hud')).toBeVisible();
  }

  await context.setOffline(false);
  expect(failed).toEqual([]);
  expect(notFromWorker).toEqual([]);
  expect(foreign).toEqual([]);
  expect(errors).toEqual([]);
});

test('the manifest is served and the page is installable-ready', async ({ page }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const res = await page.request.get(new URL(href!, page.url()).href);
  expect(res.ok()).toBe(true);
  const m = (await res.json()) as { display: string; icons: { purpose: string }[] };
  expect(m.display).toBe('standalone');
  expect(m.icons.some((i) => i.purpose === 'maskable')).toBe(true);
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#1D3142');
});
