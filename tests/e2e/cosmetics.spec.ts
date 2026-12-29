// P2-7 cosmetics: preview, equip, persistence, the TEST MODE purchase flow (success, cancel, fail),
// keyboard use, and that a level still runs with cosmetics equipped.
import { expect, test, type Page } from '@playwright/test';
import { trackErrors, waitForLevel } from './helpers/page';

const open = async (page: Page): Promise<void> => {
  await page.goto('/');
  await page.getByTestId('title-cosmetics').click();
  await expect(page.getByTestId('cosmetics')).toBeVisible();
};

test('preview and equip a free item, keep it after reload, and play with it equipped', async ({ page }) => {
  const errors = trackErrors(page);
  await open(page);
  const cos = page.getByTestId('cosmetics');
  await expect(cos).toHaveAttribute('data-test-mode', 'true');
  await expect(page.getByTestId('cosmetics-test-banner')).toContainText('TEST MODE');
  await page.getByTestId('cos-item-outfit-glacier').click();
  await expect(page.getByTestId('cosmetics-preview-name')).toHaveText('Preview: Glacier parka');
  await expect(cos).toHaveAttribute('data-equipped-outfit', '');
  await page.getByTestId('cosmetics-equip').click();
  await expect(cos).toHaveAttribute('data-equipped-outfit', 'outfit-glacier');
  await page.getByTestId('cos-item-camp-lanterns').click();
  await page.getByTestId('cosmetics-equip').click();
  await expect(cos).toHaveAttribute('data-equipped-camp', 'camp-lanterns');

  await page.reload();
  await page.getByTestId('title-cosmetics').click();
  await expect(page.getByTestId('cosmetics')).toHaveAttribute('data-equipped-outfit', 'outfit-glacier');
  await expect(page.getByTestId('cos-item-outfit-glacier')).toHaveAttribute('data-status', 'equipped');

  // Escape returns to the title; the game then runs normally with cosmetics on.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('title-play')).toBeVisible();
  await page.getByTestId('title-play').click();
  await waitForLevel(page, 'level-1');
  await expect(page.locator('#game canvas')).toBeVisible();
  expect(errors).toEqual([]);
});

test('test purchase: cancel and fail grant nothing, success unlocks then equips', async ({ page }) => {
  const errors = trackErrors(page);
  await open(page);
  const cos = page.getByTestId('cosmetics');
  await page.getByTestId('cos-item-sled-aurora').click();
  await expect(page.getByTestId('cosmetics-equip')).toHaveCount(0);
  await expect(page.getByTestId('cos-item-sled-aurora')).toHaveAttribute('data-status', 'locked');

  await page.getByTestId('cosmetics-outcome-cancel').click();
  await page.getByTestId('cosmetics-buy').click();
  await expect(cos).toHaveAttribute('data-last-purchase', 'cancelled');
  await expect(page.getByTestId('cosmetics-message')).toContainText('cancelled');
  await expect(page.getByTestId('cos-item-sled-aurora')).toHaveAttribute('data-status', 'locked');

  await page.getByTestId('cosmetics-outcome-fail').click();
  await page.getByTestId('cosmetics-buy').click();
  await expect(cos).toHaveAttribute('data-last-purchase', 'failed');
  await expect(page.getByTestId('cos-item-sled-aurora')).toHaveAttribute('data-status', 'locked');

  await page.getByTestId('cosmetics-outcome-success').click();
  await page.getByTestId('cosmetics-buy').click();
  await expect(cos).toHaveAttribute('data-last-purchase', 'success');
  await expect(page.getByTestId('cos-item-sled-aurora')).toHaveAttribute('data-status', 'owned');
  await expect(page.getByTestId('cosmetics-equip')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(cos).toHaveAttribute('data-equipped-sled', 'sled-aurora');

  // The purchase persists across a reload; keyboard Back works and targets are 44px+.
  await page.reload();
  await page.getByTestId('title-cosmetics').click();
  await expect(page.getByTestId('cos-item-sled-aurora')).toHaveAttribute('data-status', 'equipped');
  const box = (await page.getByTestId('cosmetics-back').boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  await page.getByTestId('cosmetics-back').click();
  await expect(page.getByTestId('title-play')).toBeVisible();
  expect(errors).toEqual([]);
});
