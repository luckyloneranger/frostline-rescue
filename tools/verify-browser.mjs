// Rendered verification: layouts, screenshots, and a driven Level 1 run with video. Server must already run on 127.0.0.1:4173.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const ROOT = new URL('..', import.meta.url).pathname;
const SHOT = ROOT + 'docs/evidence/screenshots/', MOT = ROOT + 'docs/evidence/motion/';
const URL_ = 'http://127.0.0.1:4173/';
const results = { layouts: {}, errors: [], run: {} };
const browser = await chromium.launch({ channel: 'chrome' });

async function layoutCheck(name, w, h, touch) {
  const bundle = fs.readFileSync(ROOT + 'tools/bot.bundle.js', 'utf8');
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => results.errors.push(name + ': ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') results.errors.push(name + ': ' + m.text()); });
  await page.goto(URL_);
  await page.waitForFunction(() => window.__frostline?.sim.snapshot().tick > 10);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${SHOT}${name}-start.png` });
  results.layouts[name] = {};
  await measure(page, name, w, h, 'start');
  await page.addScriptTag({ content: bundle });
  await page.evaluate(() => window.__startBot(6));
  for (const [stage, cond] of [['rescued', (x) => x.survivors.some((v) => v.status !== 'hidden')], ['forecast', (x) => x.weather.stage === 'forecast'], ['blizzard', (x) => x.weather.stage === 'blizzard']]) {
    await page.waitForFunction(`(${cond.toString()})(window.__frostline.sim.snapshot())`, null, { timeout: 120000 }).catch(() => {});
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOT}${name}-${stage}.png` });
    await measure(page, name, w, h, stage);
  }
  await ctx.close();
}
async function measure(page, name, w, h, stage) {
  const info = await page.evaluate(() => {
    const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const boxes = [...document.querySelectorAll('.fr-hud *')].filter(vis).map((el) => {
      const r = el.getBoundingClientRect();
      return { id: el.getAttribute('data-testid') || el.className?.toString(), tag: el.tagName, x: r.x, y: r.y, w: r.width, h: r.height, text: (el.textContent || '').slice(0, 30), pe: getComputedStyle(el).pointerEvents };
    });
    const top = [...document.querySelectorAll('[data-testid]')].filter(vis).map((el) => { const r = el.getBoundingClientRect(); return { id: el.getAttribute('data-testid'), x: r.x, y: r.y, r: r.right, b: r.bottom, w: r.width, h: r.height, sw: el.scrollWidth, cw: el.clientWidth, pe: getComputedStyle(el).pointerEvents, tag: el.tagName }; });
    const buttons = [...document.querySelectorAll('.fr-hud button, .fr-hud [role=button]')].filter(vis).map((el) => { const r = el.getBoundingClientRect(); return { id: el.getAttribute('data-testid') || el.textContent, w: r.width, h: r.height }; });
    return { vw: innerWidth, vh: innerHeight, top, buttons, scrollW: document.documentElement.scrollWidth, scrollH: document.documentElement.scrollHeight };
  });
  const problems = [];
  const leaf = info.top;
  for (const t of leaf) {
    if (t.x < -0.5 || t.y < -0.5 || t.r > info.vw + 0.5 || t.b > info.vh + 0.5) problems.push(`clipped offscreen: ${t.id} ${JSON.stringify([t.x, t.y, t.r, t.b])}`);
    if (t.sw > t.cw + 1 && t.cw > 0) problems.push(`text overflow: ${t.id} scrollW ${t.sw} > ${t.cw}`);
  }
  const named = leaf.filter((t) => !['hud', 'hud-live', 'hud-overlay', 'game-root'].includes(t.id) && t.w * t.h > 0);
  for (let i = 0; i < named.length; i++) for (let j = i + 1; j < named.length; j++) {
    const a = named[i], b = named[j];
    const ox = Math.min(a.r, b.r) - Math.max(a.x, b.x), oy = Math.min(a.b, b.b) - Math.max(a.y, b.y);
    if (ox > 1 && oy > 1) problems.push(`overlap: ${a.id} x ${b.id} (${ox.toFixed(0)}x${oy.toFixed(0)})`);
  }
  for (const b of info.buttons) if (b.w < 44 || b.h < 44) problems.push(`small touch target: ${b.id} ${b.w.toFixed(0)}x${b.h.toFixed(0)}`);
  if (info.scrollW > info.vw + 1 || info.scrollH > info.vh + 1) problems.push(`page scrolls: ${info.scrollW}x${info.scrollH} vs ${info.vw}x${info.vh}`);
  results.layouts[name][stage] = { viewport: `${w}x${h}`, elements: leaf.map((t) => `${t.id} ${t.w.toFixed(0)}x${t.h.toFixed(0)}@${t.x.toFixed(0)},${t.y.toFixed(0)}`), buttons: info.buttons, problems };
}
await layoutCheck('mobile-390x844', 390, 844, true);
await layoutCheck('desktop-1280x800', 1280, 800, false);

// Driven run with video at mobile portrait.
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, recordVideo: { dir: MOT, size: { width: 390, height: 844 } } });
const page = await ctx.newPage();
page.on('pageerror', (e) => results.errors.push('run: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') results.errors.push('run: ' + m.text()); });
await page.goto(URL_);
await page.waitForFunction(() => window.__frostline?.sim.snapshot().tick > 10);
await page.addScriptTag({ content: fs.readFileSync(ROOT + 'tools/bot.bundle.js', 'utf8') });
await page.evaluate(() => window.__startBot(3));
const shots = new Set();
const marks = [['SurvivorFound', 'rescue'], ['BuildingCompleted', 'building'], ['BlizzardStarted', 'blizzard'], ['LevelCompleted', 'complete']];
let n = 0, last = null;
const t0 = Date.now();
while (Date.now() - t0 < 420000) {
  const s = await page.evaluate(() => { const x = window.__frostline.sim.snapshot(); return { phase: x.phase, tick: x.tick, log: window.__botLog, snow: x.snow.reduce((a, b) => a + b, 0), stage: x.weather.stage }; });
  last = s;
  if (n++ % 5 === 0 && n < 400) await page.screenshot({ path: `${MOT}frame-${String(n).padStart(3, '0')}-t${s.tick}-${s.stage}.png` });
  for (const [ev, name] of marks) if (s.log.some((l) => l.startsWith(ev)) && !shots.has(name)) { shots.add(name); await page.screenshot({ path: `${SHOT}run-${name}.png` }); }
  if (!shots.has('clearing') && s.snow < (results.run.snow0 ??= s.snow) ) { shots.add('clearing'); await page.screenshot({ path: `${SHOT}run-snow-clearing.png` }); }
  if (s.phase === 'won' || s.phase === 'failed') break;
  await page.waitForTimeout(1000);
}
await page.waitForTimeout(1500);
await page.screenshot({ path: `${SHOT}run-final.png` });
results.run = { ...results.run, final: last, shots: [...shots] };
const vid = page.video();
await ctx.close();
if (vid) { const p = await vid.path(); fs.renameSync(p, MOT + 'level1-run-mobile.webm'); }
await browser.close();
fs.writeFileSync(ROOT + 'docs/logs/verify-browser.json', JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
