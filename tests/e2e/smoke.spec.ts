import { expect, test } from '@playwright/test';

type Frostline = { sim: { snapshot(): { tick: number; phase: string; player: { position: { x: number; y: number }; carried: number }; snow: number[]; objectives: { complete: boolean }[]; weather: { stage: string }; camp: { buildings: Record<string, number> } }; enqueue(a: unknown): unknown } };
const read = () => (window as unknown as { __frostline: Frostline }).__frostline.sim.snapshot();

test('Level 1 smoke: boots, HUD shows, keyboard and pointer movement, pause/resume', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/?level=level-1');
  await expect(page.locator('#game canvas')).toBeVisible();
  await page.waitForFunction(() => (window as unknown as { __frostline?: Frostline }).__frostline?.sim.snapshot().tick! > 5);

  // HUD: objective text and forecast/collapse-safe overlay root exist and carry text.
  await expect(page.locator('.fr-hud')).toBeVisible();
  await expect(page.locator('.fr-obj-title')).not.toBeEmpty();

  const start = await page.evaluate(read);
  expect(start.phase).toBe('playing');
  const startSnow = start.snow.reduce((a, b) => a + b, 0);

  // Keyboard: hold ArrowUp (north) for 2.5 s.
  await page.locator('#game canvas').click({ position: { x: 195, y: 420 }, trial: true }).catch(() => {});
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(2500);
  await page.keyboard.up('ArrowUp');
  const afterKey = await page.evaluate(read);
  expect(afterKey.player.position.y).toBeLessThan(start.player.position.y - 0.5);
  expect(afterKey.snow.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(startSnow);

  // Pointer drag (touch-style floating joystick) in the lower part of the screen moves the player east.
  const before = await page.evaluate(read);
  await page.mouse.move(150, 700);
  await page.mouse.down();
  await page.mouse.move(230, 700, { steps: 6 });
  await page.waitForTimeout(1200);
  await page.mouse.up();
  const afterPtr = await page.evaluate(read);
  expect(afterPtr.player.position.x).toBeGreaterThan(before.player.position.x + 0.3);

  // Pause toggles and freezes time; resume continues.
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const p1 = await page.evaluate(read);
  expect(p1.phase).toBe('paused');
  await page.waitForTimeout(400);
  expect((await page.evaluate(read)).tick).toBe(p1.tick);
  await page.keyboard.press('Escape');
  await page.waitForFunction((t) => (window as unknown as { __frostline: Frostline }).__frostline.sim.snapshot().tick > t, p1.tick);

  expect(errors).toEqual([]);
});
