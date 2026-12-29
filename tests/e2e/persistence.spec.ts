// Persistence acceptance (spec 11.9, FR-11, FR-13): Continue after reload restores the exact saved
// state and the persisted retry checkpoint, a damaged save falls back to the last valid one with a
// plain message, and Reset progress sits behind a confirmation step.
import { expect, test, type Page } from '@playwright/test';
import { inject, snap, stateHash, trackErrors, waitForLevel, waitForSavedTick } from './helpers/page';
import { failingState, justBeforeCheckpoint, scriptedRun } from './helpers/runs';

async function pauseAndWaitForSave(page: Page): Promise<number> {
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__frostline!.sim.snapshot().phase === 'paused');
  const tick = (await snap(page)).tick;
  await waitForSavedTick(page, tick);
  return tick;
}

test('Continue after reload restores byte-identical state and the persisted retry checkpoint', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await page.getByTestId('title-play').click();
  await waitForLevel(page, 'level-1');

  // Jump to just before the pre-finale checkpoint; the game creates and saves it, then pause (a save point).
  const { retry } = scriptedRun('level-1');
  await inject(page, justBeforeCheckpoint('level-1'));
  await page.waitForFunction(() => window.__frostline!.sim.snapshot().checkpointAvailable);
  await pauseAndWaitForSave(page);
  const savedHash = await stateHash(page);
  const savedFuel = (await snap(page)).camp.fuel;

  await page.reload();
  await expect(page.getByTestId('title-continue')).toBeEnabled();
  await page.getByTestId('title-continue').click();
  await expect(page.getByTestId('resume-btn')).toBeVisible();
  await waitForLevel(page, 'level-1');
  expect(await stateHash(page)).toBe(savedHash);
  const restored = await snap(page);
  expect(restored.camp.fuel).toBe(savedFuel);
  expect(restored.checkpointAvailable).toBe(true);
  await page.getByTestId('resume-btn').click();

  // The retry checkpoint came back from storage: fail, then retry to the pre-finale state.
  await inject(page, failingState('level-1').current);
  await expect(page.getByTestId('hud-overlay')).toHaveAttribute('data-kind', 'failure');
  await page.getByTestId('hud-btn-retry').click();
  await expect(page.getByTestId('hud-overlay')).toBeHidden();
  const after = await snap(page);
  expect(after.failure).toBeNull();
  expect(after.tick).toBeGreaterThanOrEqual(retry.tick);
  expect(after.tick).toBeLessThan(retry.tick + 200);
  expect(errors).toEqual([]);
});

test('a damaged latest save falls back to the last valid save with a plain message', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await page.getByTestId('title-play').click();
  await waitForLevel(page, 'level-1');

  const first = await pauseAndWaitForSave(page);
  await page.keyboard.press('Escape'); // resume
  await page.waitForFunction((t) => window.__frostline!.sim.snapshot().tick > t + 10, first);
  const second = await pauseAndWaitForSave(page);
  expect(second).toBeGreaterThan(first);

  // Corrupt the latest run slot directly in IndexedDB.
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('frostline-rescue', 1);
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const tx = req.result.transaction('kv', 'readwrite');
          tx.objectStore('kv').put('{"v":1,"kind":"run","payload":{"broken', 'run');
          tx.oncomplete = () => {
            req.result.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );

  await page.reload();
  await expect(page.getByTestId('save-notice')).toContainText('damaged');
  await page.getByTestId('title-continue').click();
  await expect(page.getByTestId('resume-btn')).toBeVisible();
  await waitForLevel(page, 'level-1');
  expect((await snap(page)).tick).toBe(first);
  expect(errors).toEqual([]);
});

test('Reset progress needs confirmation and then clears progress', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/');
  await page.getByTestId('title-play').click();
  await waitForLevel(page, 'level-1');
  await inject(page, scriptedRun('level-1').won);
  await expect(page.getByTestId('hud-btn-level-select')).toBeVisible();

  await page.reload();
  await expect(page.getByTestId('title-levels')).toBeVisible();
  await page.getByTestId('title-settings').click();
  await page.getByTestId('reset-progress').click();
  await page.getByTestId('reset-cancel').click();
  await page.getByTestId('settings-back').click();
  await expect(page.getByTestId('title-levels')).toBeVisible();

  await page.getByTestId('title-settings').click();
  await page.getByTestId('reset-progress').click();
  await page.getByTestId('reset-confirm').click();
  await expect(page.getByTestId('title-play')).toBeVisible();
  await expect(page.getByTestId('title-levels')).toHaveCount(0);
  await expect(page.getByTestId('title-continue')).toBeDisabled();

  await page.reload();
  await expect(page.getByTestId('title-levels')).toHaveCount(0);
  expect(errors).toEqual([]);
});
