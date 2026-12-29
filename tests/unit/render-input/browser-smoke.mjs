// Manual scene harness smoke (not part of vitest): boots the dev server page, drives keyboard and
// touch-emulated joystick input, and checks the scene renders snapshots without page errors.
// Usage: start `npx vite --host 127.0.0.1 --port 5199 --strictPort`, then
//   node tests/unit/render-input/browser-smoke.mjs http://127.0.0.1:5199/ <screenshot-dir>
import { chromium } from '@playwright/test';

const url = process.argv[2] ?? 'http://127.0.0.1:5199/';
const outDir = process.argv[3] ?? 'docs/logs';
const sizes = [
  [390, 844],
  [320, 568],
  [768, 1024],
  [1440, 900],
];
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
const results = [];
let failed = false;
for (const [w, h] of sizes) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, hasTouch: true });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => (window.__frostline?.sim.snapshot().tick ?? 0) > 5);
  // Record the typed actions the input adapter hands to the sim each step (movement itself is
  // owned by the sim-terrain-resources module and may still be a stub).
  await page.evaluate(() => {
    const sim = window.__frostline.sim;
    const orig = sim.step.bind(sim);
    window.__actions = [];
    sim.step = (a) => {
      if (a && a.length) window.__actions.push(...a);
      return orig(a);
    };
  });
  const start = await page.evaluate(() => window.__frostline.sim.snapshot().player.position);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(600);
  await page.keyboard.up('KeyW');
  const afterKey = await page.evaluate(() => window.__frostline.sim.snapshot().player.position);
  // Mouse drag emulates the joystick (pointer events, same code path as touch).
  await page.mouse.move(w / 2, h * 0.8);
  await page.mouse.down();
  await page.mouse.move(w / 2 + 60, h * 0.8, { steps: 4 });
  await page.waitForTimeout(600);
  const stickVisible = await page.evaluate(() => document.querySelector('[data-testid="joystick-base"]')?.style.display === 'block');
  await page.mouse.up();
  const afterStick = await page.evaluate(() => window.__frostline.sim.snapshot().player.position);
  const stickHidden = await page.evaluate(() => document.querySelector('[data-testid="joystick-base"]')?.style.display === 'none');
  const shot = `${outDir}/render-input-${w}x${h}.png`;
  await page.screenshot({ path: shot });
  const actions = await page.evaluate(() => window.__actions);
  const types = actions.map((a) => a.type);
  const keyMove = actions.some((a) => a.type === 'MOVE' && a.x === 0 && a.y === -1);
  const stickMove = actions.some((a) => a.type === 'MOVE' && a.x > 0.9);
  const stops = types.filter((t) => t === 'STOP_MOVE').length;
  const r = { size: `${w}x${h}`, actions, keyMove, stickMove, stops, start, afterKey, afterStick, stickVisible, stickHidden, errors, shot };
  const ok = errors.length === 0 && keyMove && stickMove && types.at(-1) === 'STOP_MOVE' && stickVisible && stickHidden;
  if (!ok) failed = true;
  results.push({ ...r, ok });
  await page.close();
}
await browser.close();
console.log(JSON.stringify(results, null, 2));
process.exit(failed ? 1 : 0);
