#!/usr/bin/env node
// Screenshots the running game (loopback preview only) for the art evidence in docs/p1/art.md.
// Usage: node tools/art/capture-scenes.mjs <baseUrl http://127.0.0.1:PORT> <outDir>
import { chromium } from '@playwright/test';
const [base = 'http://127.0.0.1:4173', outDir = '.'] = process.argv.slice(2);
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)) throw new Error('loopback base URL only');
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
const errors = [];
const shots = [];
for (const [level, keys] of [['level-1', [['ArrowUp', 1800], ['ArrowRight', 600]]], ['level-2', [['ArrowUp', 1500]]], ['level-3', [['ArrowUp', 1500]]]]) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => errors.push(`${level}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${level}: ${m.text()}`); });
  page.on('request', (r) => { if (!r.url().startsWith(base) && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) errors.push(`external request ${r.url()}`); });
  await page.goto(`${base}/?level=${level}`);
  await page.waitForFunction(() => window.__frostline?.sim.snapshot().tick > 5, null, { timeout: 20000 });
  await page.screenshot({ path: `${outDir}/art-${level}-start.png` });
  shots.push(`${outDir}/art-${level}-start.png`);
  for (const [k, ms] of keys) { await page.keyboard.down(k); await page.waitForTimeout(ms); await page.keyboard.up(k); }
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${outDir}/art-${level}-explore.png` });
  shots.push(`${outDir}/art-${level}-explore.png`);
  await page.close();
}
await browser.close();
console.log(JSON.stringify({ shots, errors }, null, 1));
if (errors.length) process.exit(1);
