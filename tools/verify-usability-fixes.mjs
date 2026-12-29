// Rendered check for the usability-review critical fixes (refuel hint, cold-furnace deposit, rescue).
// Server must already run on 127.0.0.1:4173 (npm run preview). Writes docs/evidence/usability-fixes/.
import { chromium } from '@playwright/test';
import fs from 'node:fs';
const ROOT = new URL('..', import.meta.url).pathname;
const OUT = ROOT + 'docs/evidence/usability-fixes/';
const URL_ = 'http://127.0.0.1:4173/';
const bundle = fs.readFileSync(ROOT + 'tools/bot.bundle.js', 'utf8');
const results = { errors: [], viewports: {} };
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'chrome' });
const snap = (page) => page.evaluate(() => window.__frostline.sim.snapshot());
const waitSnap = (page, cond, timeout = 120000) =>
  page.waitForFunction(`(${cond.toString()})(window.__frostline.sim.snapshot())`, null, { timeout }).then(() => true, () => false);

async function layoutProblems(page) {
  return page.evaluate(() => {
    const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const out = [];
    // hud-live is the 1px clipped screen-reader region (.fr-sr); overflow there is by design.
    const els = [...document.querySelectorAll('[data-testid]')].filter((el) => vis(el) && el.getAttribute('data-testid') !== 'hud-live');
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (r.x < -0.5 || r.y < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5) out.push('offscreen: ' + el.getAttribute('data-testid'));
      if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1) out.push('text overflow: ' + el.getAttribute('data-testid'));
    }
    // Children must sit inside their HUD panel (catches wrapped text spilling past the panel edge).
    for (const panel of document.querySelectorAll('.fr-hud .fr-panel')) {
      if (!vis(panel)) continue;
      const pr = panel.getBoundingClientRect();
      for (const c of panel.querySelectorAll('*')) { if (!vis(c)) continue; const cr = c.getBoundingClientRect(); if (cr.bottom > pr.bottom + 1 || cr.right > pr.right + 1) out.push('spills out of panel: ' + (panel.getAttribute('data-testid') || panel.className) + ' > ' + c.className); }
    }
    for (const b of document.querySelectorAll('.fr-hud button')) { if (!vis(b)) continue; const r = b.getBoundingClientRect(); if (r.width < 44 || r.height < 44) out.push('small target: ' + b.textContent); }
    if (document.documentElement.scrollWidth > innerWidth + 1 || document.documentElement.scrollHeight > innerHeight + 1) out.push('page scrolls');
    return out;
  });
}

async function run(name, w, h, touch) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: touch, isMobile: touch });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => results.errors.push(name + ': ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') results.errors.push(name + ': ' + m.text()); });
  const r = (results.viewports[name] = { viewport: `${w}x${h}`, checks: {}, problems: {} });
  await page.goto(URL_);
  await page.waitForFunction(() => window.__frostline?.sim.snapshot().tick > 10);
  await page.addScriptTag({ content: bundle });

  // 1. Build the furnace with the bot, then stop and let fuel run low: HUD must say how to refuel.
  await page.evaluate(() => window.__startBot(6));
  r.checks.furnaceBuilt = await waitSnap(page, (x) => x.camp.buildings.furnace >= 1);
  await page.evaluate(() => window.__stopBot());
  r.checks.lowFuelHintShown = await page.waitForFunction(() => {
    const sim = window.__frostline.sim;
    for (let i = 0; i < 40; i++) sim.step();
    const el = document.querySelector('[data-testid=hud-fuel]');
    return el && !el.hidden && /Bring coal to the fire/.test(el.textContent || '');
  }, null, { timeout: 60000, polling: 100 }).then(() => true, () => false);
  r.fuelText = await page.locator('[data-testid=hud-fuel]').textContent();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}${name}-low-fuel-hint.png` });
  r.problems.lowFuel = await layoutProblems(page);
  r.objectiveText = await page.locator('.fr-obj-title').textContent();

  // 2. Continue with the bot: the rescue must register and the level must still be winnable.
  await page.evaluate(() => window.__startBot(6));
  r.checks.rescueRegistered = await waitSnap(page, (x) => x.objectives.some((o) => o.id === 'obj-rescue' && o.complete));
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}${name}-rescued.png` });
  r.problems.rescued = await layoutProblems(page);
  r.checks.won = await waitSnap(page, (x) => x.phase === 'won', 240000);
  const end = await snap(page);
  r.endPhase = end.phase;
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${OUT}${name}-end.png` });
  r.problems.end = await layoutProblems(page);
  await ctx.close();
}

await run('mobile-390x844', 390, 844, true);
await run('desktop-1280x800', 1280, 800, false);
await browser.close();
fs.writeFileSync(OUT + 'rendered-check.json', JSON.stringify(results, null, 2));
const ok = Object.values(results.viewports).every((v) => Object.values(v.checks).every(Boolean) && Object.values(v.problems).every((p) => p.length === 0)) && results.errors.length === 0;
console.log(JSON.stringify(results, null, 2));
console.log(ok ? 'RENDERED CHECK PASS' : 'RENDERED CHECK FAIL');
process.exit(ok ? 0 : 1);
