import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DomainEvent } from '../../../src/contracts';
import { createTelemetry, enableAnalytics, disableAnalytics, resetAnalytics } from '../../../src/analytics';

const SRC = join(__dirname, '../../../src/analytics');

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('analytics: no network and no storage', () => {
  it('never calls fetch, XMLHttpRequest, sendBeacon, WebSocket or storage while enabled', () => {
    const fetchSpy = vi.fn();
    const xhrOpen = vi.fn();
    const xhrCtor = vi.fn(function (this: { open: typeof xhrOpen; send: () => void }) {
      this.open = xhrOpen;
      this.send = vi.fn();
    });
    const beacon = vi.fn(() => true);
    const ws = vi.fn();
    const setItem = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('XMLHttpRequest', xhrCtor);
    vi.stubGlobal('WebSocket', ws);
    vi.stubGlobal('navigator', { sendBeacon: beacon });
    vi.stubGlobal('localStorage', { setItem, getItem: vi.fn(), removeItem: vi.fn() });
    vi.stubGlobal('sessionStorage', { setItem, getItem: vi.fn(), removeItem: vi.fn() });

    const a = createTelemetry();
    enableAnalytics();
    a.track({ type: 'level_start', levelId: 'level-1', resumed: false });
    a.observeActions('level-1', [{ type: 'MOVE', x: 1, y: 0 }], () => 1);
    a.observeEvents('level-1', [
      { type: 'SurvivorRescued', survivorId: 's', tick: 2 },
      { type: 'LevelFailed', reason: 'all-collapsed', tick: 3 },
      { type: 'LevelCompleted', tick: 4 },
    ] as DomainEvent[]);
    a.noteInput('touch');
    for (let i = 0; i < 200; i++) a.observeFrame(16);
    for (let i = 0; i < 500; i++) a.track({ type: 'setting_changed', key: 'muted' });
    a.flush();
    a.endLevel();
    resetAnalytics();
    disableAnalytics();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(xhrCtor).not.toHaveBeenCalled();
    expect(xhrOpen).not.toHaveBeenCalled();
    expect(beacon).not.toHaveBeenCalled();
    expect(ws).not.toHaveBeenCalled();
    expect(setItem).not.toHaveBeenCalled();
  });

  it('module source references no network, storage, identity or location APIs', () => {
    const forbidden = [
      /\bfetch\s*\(/,
      /XMLHttpRequest/,
      /sendBeacon/,
      /WebSocket/,
      /EventSource/,
      /localStorage/,
      /sessionStorage/,
      /indexedDB/,
      /document\.cookie/,
      /geolocation/,
      /userAgent/,
      /randomUUID|Math\.random/,
      /Date\.now|new Date\(/,
      /import\s*\(/,
    ];
    const files = readdirSync(SRC).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const code = readFileSync(join(SRC, f), 'utf8')
        .split('\n')
        .filter((l) => !l.trim().startsWith('//') && !l.trim().startsWith('*') && !l.trim().startsWith('/**'))
        .join('\n');
      for (const re of forbidden) expect(re.test(code), `${f} matches ${re}`).toBe(false);
    }
  });
});
