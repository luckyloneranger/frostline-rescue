import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildPrecacheList, CACHE_PREFIX, computeVersion, injectPrecache, PRECACHE_MARKER, shouldPrecache } from '../../../src/pwa/precache';

const SW_SOURCE = readFileSync(join(__dirname, '../../../public/sw.js'), 'utf8');

describe('precache manifest', () => {
  it('excludes the worker itself, docs, source maps and dotfiles', () => {
    expect(shouldPrecache('sw.js')).toBe(false);
    expect(shouldPrecache('assets/README.md')).toBe(false);
    expect(shouldPrecache('assets/index-abc.js.map')).toBe(false);
    expect(shouldPrecache('icons/.DS_Store')).toBe(false);
    expect(shouldPrecache('assets/index-abc.js')).toBe(true);
    expect(shouldPrecache('manifest.webmanifest')).toBe(true);
  });

  it('normalises, de-duplicates and sorts, and requires index.html', () => {
    expect(buildPrecacheList(['./index.html', 'assets\\b.png', 'assets/a.png', 'assets/a.png', 'sw.js'])).toEqual([
      'assets/a.png',
      'assets/b.png',
      'index.html',
    ]);
    expect(() => buildPrecacheList(['assets/a.png'])).toThrow(/index.html/);
  });

  it('version is order-independent and changes when any file content changes', () => {
    const a = [
      { path: 'index.html', hash: '1' },
      { path: 'assets/x.js', hash: '2' },
    ];
    const v = computeVersion(a);
    expect(v).toMatch(/^[0-9a-f]{16}$/);
    expect(computeVersion([...a].reverse())).toBe(v);
    expect(computeVersion([a[0]!, { path: 'assets/x.js', hash: '3' }])).not.toBe(v);
  });

  it('injects the manifest into the shipped sw.js marker exactly once', () => {
    expect(SW_SOURCE).toContain(PRECACHE_MARKER);
    expect(SW_SOURCE).toContain(`'${CACHE_PREFIX}'`);
    const out = injectPrecache(SW_SOURCE, { version: 'abc123', files: ['index.html'] });
    expect(out).toContain('const PRECACHE = {"version":"abc123","files":["index.html"]};');
    expect(out).not.toContain(PRECACHE_MARKER);
    expect(() => injectPrecache(out, { version: 'abc123', files: [] })).toThrow(/marker/);
    expect(() => injectPrecache(SW_SOURCE, { version: 'a"b', files: [] })).toThrow(/version/);
  });

  it('the worker makes no requests to other origins', () => {
    expect(SW_SOURCE).not.toMatch(/importScripts|https?:\/\/(?!www\.w3)/);
  });
});
