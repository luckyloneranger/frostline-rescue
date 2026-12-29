#!/usr/bin/env node
// Renders every generated asset at 2x and 4x onto snow and dark panels and screenshots the sheet
// with Playwright (local file:// only, no network). Usage: node tools/art/contact-sheet.mjs <out.png>
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = resolve(process.argv[2] ?? join(ROOT, 'docs', 'p1', 'art-contact-sheet.png'));
const manifest = JSON.parse(readFileSync(join(ROOT, 'public', 'assets', 'asset-manifest.json'), 'utf8'));
const cells = manifest.assets
  .map((a) => {
    const url = pathToFileURL(join(ROOT, 'public', a.file)).href;
    const bg = a.kind === 'hud-icon' || a.kind === 'weather' ? '#1D3142' : '#E6EFF8';
    return `<figure style="background:${bg}"><img src="${url}" width="${a.width * 3}" height="${a.height * 3}"><figcaption>${a.key}</figcaption></figure>`;
  })
  .join('');
const html = `<!doctype html><html><body style="margin:0;padding:12px;background:#24384A;font:11px system-ui;color:#fff;display:flex;flex-wrap:wrap;gap:8px;width:1180px">
<style>figure{margin:0;padding:6px;border-radius:6px;display:flex;flex-direction:column;align-items:center;min-width:110px}figcaption{color:#1D3142;margin-top:4px}figure[style*="1D3142"] figcaption{color:#fff}</style>${cells}</body></html>`;
const dir = mkdtempSync(join(tmpdir(), 'frost-sheet-'));
const file = join(dir, 'sheet.html');
writeFileSync(file, html);
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
const page = await browser.newPage({ viewport: { width: 1204, height: 800 } });
await page.goto(pathToFileURL(file).href);
await page.screenshot({ path: out, fullPage: true });
await browser.close();
console.log(out);
