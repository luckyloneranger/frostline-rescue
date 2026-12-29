// P1 acceptance: every FR-15 setting applies at once and survives a reload, Spanish UI end to end,
// sled attach in Level 2, analytics off by default and no network traffic when it is on.
import { expect, test, type Page } from '@playwright/test';
import { inject, snap, trackErrors, waitForLevel } from './helpers/page';
import { mutate } from './helpers/runs';

const open = async (page: Page): Promise<void> => {
  await page.goto('/');
  await page.getByTestId('title-settings').click();
};

test('each FR-15 setting applies immediately and survives a reload', async ({ page }) => {
  const errors = trackErrors(page);
  await open(page);
  const game = page.locator('#game');
  await page.getByTestId('setting-high-contrast').check();
  await expect(game).toHaveClass(/fr-high-contrast/);
  await page.getByTestId('setting-reduced-motion').check();
  await expect(game).toHaveClass(/fr-reduced-motion/);
  await page.getByTestId('setting-text-size').selectOption('1.25');
  expect(await game.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--fr-ts'))).toBe('1.25');
  await page.getByTestId('setting-mute').check();
  await page.getByTestId('setting-haptics').check();
  await page.getByTestId('setting-reduced-particles').check();
  await page.getByTestId('setting-music-volume').evaluate((el: HTMLInputElement) => {
    el.value = '40';
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.getByTestId('setting-effects-volume').evaluate((el: HTMLInputElement) => {
    el.value = '25';
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const tut = page.getByTestId('setting-tutorials');
  const tutEnabled = await tut.isEnabled();
  if (tutEnabled) await tut.uncheck();
  await page.getByTestId('setting-language-es').check();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');

  await page.reload();
  await expect(game).toHaveClass(/fr-high-contrast/);
  await expect(game).toHaveClass(/fr-reduced-motion/);
  await page.getByTestId('title-settings').click();
  await expect(page.getByTestId('setting-text-size')).toHaveValue('1.25');
  for (const id of ['mute', 'haptics', 'reduced-particles', 'high-contrast', 'reduced-motion']) {
    await expect(page.getByTestId(`setting-${id}`)).toBeChecked();
  }
  await expect(page.getByTestId('setting-music-volume')).toHaveValue('40');
  await expect(page.getByTestId('setting-effects-volume')).toHaveValue('25');
  if (tutEnabled) await expect(page.getByTestId('setting-tutorials')).not.toBeChecked();
  await expect(page.getByTestId('setting-language-es')).toBeChecked();
  expect(errors).toEqual([]);
});

test('Spanish UI end to end: title, settings, HUD and pause menu', async ({ page }) => {
  const errors = trackErrors(page);
  await open(page);
  await page.getByTestId('setting-language-es').check();
  await page.getByTestId('settings-back').click();
  await expect(page.getByTestId('title-play')).toHaveText('Jugar');
  await expect(page.getByTestId('title-settings')).toHaveText('Ajustes');
  await page.reload();
  await expect(page.getByTestId('title-play')).toHaveText('Jugar');
  await page.getByTestId('title-play').click();
  await waitForLevel(page, 'level-1');
  await expect(page.locator('.fr-hud')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  const hudText = await page.locator('.fr-hud').innerText();
  expect(hudText).not.toMatch(/\b(Pause|Settings|Objective|Resume)\b/);
  await page.getByTestId('hud-pause').click();
  await expect(page.getByTestId('hud-overlay')).toBeVisible();
  const overlay = await page.getByTestId('hud-overlay').innerText();
  expect(overlay).not.toMatch(/\b(Resume|Paused|Back to title|Retry)\b/);
  expect(errors).toEqual([]);
});

test('Level 2: the sled attaches once Workshop 1 is built and raises capacity', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/?level=level-2');
  await waitForLevel(page, 'level-2');
  type Sl = { sled?: { attached: boolean; available: boolean; capacityBonus: number } };
  const sled = (): Promise<Sl['sled']> => page.evaluate(() => (window.__frostline!.sim.snapshot() as unknown as Sl).sled);
  expect((await sled())?.attached).toBe(false);
  expect((await sled())?.available).toBe(false);
  const cp = await page.evaluate(() => window.__frostline!.sim.checkpoint());
  await inject(
    page,
    mutate(cp, (s) => {
      for (const p of s.camp.pads) if (p.id === 'pad-workshop-1') p.built = true;
      s.camp.buildings.workshop = 1;
      s.player.pos = { x: 1.5, y: 23.5 };
    }),
  );
  await page.waitForFunction(() => (window.__frostline!.sim.snapshot() as unknown as Sl).sled?.attached === true, null, { timeout: 10_000 });
  expect((await sled())!.capacityBonus).toBeGreaterThan(0);
  await expect(page.getByTestId('hud-sled')).toBeVisible();
  expect((await snap(page)).levelId).toBe('level-2');
  expect(errors).toEqual([]);
});

test('analytics is off by default and sends no network requests when turned on', async ({ page }) => {
  const errors = trackErrors(page);
  const foreign: string[] = [];
  const posts: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.hostname !== '127.0.0.1' && u.protocol.startsWith('http')) foreign.push(r.url());
    if (r.method() !== 'GET') posts.push(`${r.method()} ${r.url()}`);
  });
  await open(page);
  await expect(page.getByTestId('setting-analytics')).not.toBeChecked();
  await expect(page.getByTestId('analytics-count')).toContainText('0');
  await page.getByTestId('setting-analytics').check();
  await page.getByTestId('settings-back').click();
  await page.getByTestId('title-play').click();
  await waitForLevel(page, 'level-1');
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(1500);
  await page.keyboard.up('ArrowUp');
  await page.getByTestId('hud-pause').click();
  await page.getByTestId('hud-btn-pause-title').click();
  await page.getByTestId('title-settings').click();
  await expect(page.getByTestId('setting-analytics')).toBeChecked();
  expect(foreign).toEqual([]);
  expect(posts).toEqual([]);
  expect(errors).toEqual([]);
});
