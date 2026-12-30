#!/usr/bin/env node
// Renders src/ui/level-art/*.webp: the two trek maps, one picture per level and the hero marker.
// Usage: node tools/art/level-map/render.mjs [map|hero|shots [level-id]] (all by default)
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const out = join(root, 'src/ui/level-art');
const only = process.argv[2];
mkdirSync(out, { recursive: true });
const server = await createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 5199, strictPort: true } });
await server.listen();
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined, executablePath: process.env.PW_CHROMIUM || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  page.on('pageerror', (e) => console.error(e));
  page.on('console', (m) => m.type() === 'error' && console.error(m.text()));
  page.setDefaultTimeout(600_000);
  await page.goto('http://127.0.0.1:5199/tools/art/level-map/index.html');
  await page.waitForFunction(() => window.bake);
  const save = async (name, fn, args) => {
    const url = await page.evaluate(([f, a]) => window.bake[f](...a), [fn, args]);
    const bytes = Buffer.from(url.split(',')[1], 'base64');
    writeFileSync(join(out, `${name}.webp`), bytes);
    console.log(name, `${Math.round(bytes.length / 1024)} KB`);
  };
  if (!only || only === 'hero') await save('hero', 'hero', [144, 200]);
  if (!only || only === 'map') {
    await save('map-tall', 'map', ['tall', 860, 0.6]);
    await save('map-wide', 'map', ['wide', 1760, 0.6]);
  }
  if (!only || only === 'shots') for (const id of await page.evaluate(() => window.bake.shots)) if (!process.argv[3] || process.argv[3] === id) await save(id, 'shot', [id, 0.72]);
} finally {
  await browser.close();
  await server.close();
}
