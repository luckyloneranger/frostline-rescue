// P2 stage B daily challenge UI: title entry, today's challenge from the local date, a run through
// the normal game flow that never changes campaign progress, the summary, local history, the
// already-played-today state with replay, and keyboard use. The clock is fixed so the pick is known.
import { expect, test, type Page } from '@playwright/test';
import { inject, trackErrors, waitForLevel } from './helpers/page';
import { scriptedRun } from './helpers/runs';

// 2027-01-01 (local) selects 'daily-first-flame-rush' on level-1 (see src/daily/select.ts).
const DAY = new Date(2027, 0, 1, 12, 0, 0);

const openDaily = async (page: Page): Promise<void> => {
  await page.clock.setFixedTime(DAY);
  await page.goto('/');
  await page.getByTestId('title-daily').click();
  await expect(page.getByTestId('daily')).toBeVisible();
};

test('title entry shows today, a win shows the summary, then played-today allows replay', async ({ page }) => {
  test.setTimeout(60_000);
  const errors = trackErrors(page);
  await openDaily(page);
  const daily = page.getByTestId('daily');
  await expect(daily).toHaveAttribute('data-date', '2027-01-01');
  await expect(daily).toHaveAttribute('data-challenge', 'daily-first-flame-rush');
  await expect(daily).toHaveAttribute('data-played', 'false');
  await expect(page.getByTestId('daily-modifier')).toContainText('Speed run');
  await expect(page.getByTestId('daily-objective')).toContainText('3 stars');
  await expect(page.getByTestId('daily-history-empty')).toBeVisible();
  await expect(page.getByTestId('daily-start')).toBeFocused();
  const box = (await page.getByTestId('daily-start').boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);

  await page.getByTestId('daily-start').click();
  await waitForLevel(page, 'level-1');
  await inject(page, scriptedRun('level-1').won);
  await expect(daily).toHaveAttribute('data-mode', 'summary');
  await expect(daily).toHaveAttribute('data-completed', 'true');
  await expect(page.getByTestId('daily-summary-status')).toContainText('Challenge complete');
  await expect(page.getByTestId('daily-summary-score')).not.toHaveText('0');
  await expect(page.getByTestId('daily-summary-continue')).toBeFocused();

  // Campaign progress is untouched by the daily run.
  const completed = await page.evaluate(() => (window as unknown as { __frostline?: { shell: { profile: { completedLevels: string[] } } } }).__frostline?.shell.profile.completedLevels ?? null);
  expect(completed ?? []).not.toContain('level-1');

  await page.keyboard.press('Enter');
  await expect(daily).toHaveAttribute('data-played', 'true');
  await expect(page.getByTestId('daily-played')).toBeVisible();
  await expect(page.getByTestId('daily-start')).toHaveText('Play again');
  await expect(page.getByTestId('daily-history-0')).toBeVisible();
  await expect(page.getByTestId('daily-best')).toContainText('stars');

  // History survives a reload (local only).
  await page.reload();
  await page.getByTestId('title-daily').click();
  await expect(page.getByTestId('daily')).toHaveAttribute('data-played', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('daily')).toBeHidden();
  await expect(page.getByTestId('title-play')).toBeVisible();
  expect(errors).toEqual([]);
});

test('leaving a run from the pause menu records an unfinished attempt', async ({ page }) => {
  await openDaily(page);
  await page.getByTestId('daily-start').click();
  await waitForLevel(page, 'level-1');
  await page.getByTestId('hud-pause').click();
  await page.getByTestId('hud-btn-daily-quit').click();
  const daily = page.getByTestId('daily');
  await expect(daily).toHaveAttribute('data-completed', 'false');
  await expect(daily).toHaveAttribute('data-stars', '0');
  await page.getByTestId('daily-summary-continue').click();
  await expect(daily).toHaveAttribute('data-played', 'true');
  await expect(page.getByTestId('daily-today-result')).toContainText('Not finished');
  await page.getByTestId('daily-back').click();
  await expect(page.getByTestId('title-play')).toBeVisible();
});
