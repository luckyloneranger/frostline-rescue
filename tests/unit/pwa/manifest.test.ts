// Installability checks: manifest fields, icon files and sizes, index.html metadata, loopback binds.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import viteConfig from '../../../vite.config';

const ROOT = join(__dirname, '../../..');
const manifest = JSON.parse(readFileSync(join(ROOT, 'public/manifest.webmanifest'), 'utf8')) as {
  name: string;
  short_name: string;
  start_url: string;
  scope: string;
  display: string;
  orientation: string;
  theme_color: string;
  background_color: string;
  icons: { src: string; sizes: string; type: string; purpose: string }[];
};

function pngSize(file: string): [number, number] {
  const b = readFileSync(file);
  expect(b.subarray(1, 4).toString('ascii')).toBe('PNG');
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

describe('web app manifest', () => {
  it('has the installability fields', () => {
    expect(manifest.name).toBe('Frostline Rescue');
    expect(manifest.short_name.length).toBeLessThanOrEqual(12);
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    expect(manifest.display).toBe('standalone');
    expect(manifest.orientation).toBe('portrait');
    expect(manifest.theme_color).toMatch(/^#[0-9A-F]{6}$/i);
    expect(manifest.background_color).toMatch(/^#[0-9A-F]{6}$/i);
  });

  it('ships any and maskable PNG icons at 192 and 512 that exist with matching sizes', () => {
    for (const purpose of ['any', 'maskable']) {
      for (const size of [192, 512]) {
        const icon = manifest.icons.find((i) => i.purpose === purpose && i.sizes === `${size}x${size}` && i.type === 'image/png');
        expect(icon, `${purpose} ${size}`).toBeDefined();
        expect(pngSize(join(ROOT, 'public', icon!.src))).toEqual([size, size]);
      }
    }
    for (const i of manifest.icons) {
      expect(i.src).not.toMatch(/^(https?:)?\/\//);
      expect(existsSync(join(ROOT, 'public', i.src))).toBe(true);
    }
  });

  it('index.html links the manifest, theme colour and touch icon with same-origin paths', () => {
    const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
    expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
    expect(html).toContain(`name="theme-color" content="${manifest.theme_color}"`);
    expect(html).toMatch(/rel="apple-touch-icon"[^>]*href="\/icons\/apple-touch-icon-180.png"/);
    expect(pngSize(join(ROOT, 'public/icons/apple-touch-icon-180.png'))).toEqual([180, 180]);
    expect(html).not.toMatch(/(src|href)="(https?:)?\/\//);
  });

  it('dev and preview servers stay bound to 127.0.0.1 with strict ports', () => {
    const cfg = viteConfig as { server?: { host?: unknown; strictPort?: unknown }; preview?: { host?: unknown; strictPort?: unknown } };
    expect(cfg.server?.host).toBe('127.0.0.1');
    expect(cfg.preview?.host).toBe('127.0.0.1');
    expect(cfg.server?.strictPort).toBe(true);
    expect(cfg.preview?.strictPort).toBe(true);
  });
});
