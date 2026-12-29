// Runs the shipped public/sw.js in a Node vm with fake caches, clients and fetch, after the same
// injection the build performs. Covers install, activate cleanup, fetch routing and messages.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { injectPrecache } from '../../../src/pwa/precache';

const SW_SOURCE = readFileSync(join(__dirname, '../../../public/sw.js'), 'utf8');
const SCOPE = 'http://127.0.0.1:4173/';
const FILES = ['assets/index-abc.js', 'assets/player.png', 'icons/icon-192.png', 'index.html', 'manifest.webmanifest'];

class FakeCache {
  store = new Map<string, Response>();
  async addAll(reqs: Request[]): Promise<void> {
    for (const r of reqs) this.store.set(r.url, new Response(`body:${r.url}`));
  }
  matchOptions: unknown[] = [];
  async match(req: Request | string, options?: unknown): Promise<Response | undefined> {
    this.matchOptions.push(options);
    const url = typeof req === 'string' ? req : req.url;
    return this.store.get(url)?.clone();
  }
}

function loadWorker(opts: { manifest?: { version: string; files: string[] } | null; existing?: string[]; network?: boolean } = {}) {
  const manifest = opts.manifest === undefined ? { version: 'v2', files: FILES } : opts.manifest;
  const source = manifest ? injectPrecache(SW_SOURCE, manifest) : SW_SOURCE;
  const caches = new Map<string, FakeCache>();
  for (const n of opts.existing ?? []) caches.set(n, new FakeCache());
  const handlers: Record<string, (e: unknown) => void> = {};
  const calls = { skipWaiting: 0, claim: 0, fetch: [] as string[], deleted: [] as string[] };
  const self = {
    location: { href: SCOPE + 'sw.js' },
    registration: { scope: SCOPE },
    addEventListener: (type: string, fn: (e: unknown) => void) => (handlers[type] = fn),
    caches: {
      open: async (n: string) => {
        if (!caches.has(n)) caches.set(n, new FakeCache());
        return caches.get(n)!;
      },
      keys: async () => [...caches.keys()],
      delete: async (n: string) => {
        calls.deleted.push(n);
        return caches.delete(n);
      },
    },
    clients: { claim: async () => void calls.claim++ },
    skipWaiting: async () => void calls.skipWaiting++,
    fetch: async (req: Request) => {
      calls.fetch.push(req.url);
      if (opts.network === false) throw new TypeError('Failed to fetch');
      return new Response('net');
    },
  };
  runInNewContext(source, { self, URL, Request, Response, Promise });

  const extendable = () => {
    let p: Promise<unknown> = Promise.resolve();
    return { e: { waitUntil: (x: Promise<unknown>) => (p = x) }, done: () => p };
  };
  return {
    caches,
    calls,
    api: (self as unknown as { __frostlineSw: Record<string, (...a: unknown[]) => unknown> }).__frostlineSw,
    async install() {
      const x = extendable();
      handlers.install!(x.e);
      await x.done();
    },
    async activate() {
      const x = extendable();
      handlers.activate!(x.e);
      await x.done();
    },
    async fetch(url: string, init: { method?: string; mode?: string } = {}): Promise<Response | null> {
      const request = { url, method: init.method ?? 'GET', mode: init.mode ?? 'cors' } as unknown as Request;
      let res: Promise<Response> | null = null;
      handlers.fetch!({ request, respondWith: (r: Promise<Response>) => (res = r) });
      return res ? await res : null;
    },
    message(data: unknown, port?: { postMessage(m: unknown): void }) {
      handlers.message!({ data, ports: port ? [port] : [] });
    },
  };
}

describe('service worker cache logic', () => {
  it('names caches by version with the app prefix and only treats its own caches as stale', () => {
    const w = loadWorker();
    expect(w.api.cacheNameFor!('v2')).toBe('frostline-rescue-v2');
    expect(w.api.staleCaches!(['frostline-rescue-v1', 'frostline-rescue-v2', 'other-app-v1', 'frostline-rescue'], 'frostline-rescue-v2')).toEqual([
      'frostline-rescue-v1',
    ]);
    expect(w.api.isOwnCache!('frostline-rescuer')).toBe(false);
  });

  it('install precaches every build file into the versioned cache without skipWaiting', async () => {
    const w = loadWorker();
    await w.install();
    const cache = w.caches.get('frostline-rescue-v2')!;
    expect([...cache.store.keys()].sort()).toEqual(FILES.map((f) => SCOPE + f).sort());
    expect(w.calls.skipWaiting).toBe(0);
  });

  it('activate deletes older versions of this app only, keeps other apps, and claims clients', async () => {
    const w = loadWorker({ existing: ['frostline-rescue-v1', 'frostline-rescue-v0', 'someone-else', 'workbox-precache'] });
    await w.install();
    await w.activate();
    expect(w.calls.deleted.sort()).toEqual(['frostline-rescue-v0', 'frostline-rescue-v1']);
    expect([...w.caches.keys()].sort()).toEqual(['frostline-rescue-v2', 'someone-else', 'workbox-precache']);
    expect(w.calls.claim).toBe(1);
  });

  it('serves navigations (any query, e.g. ?level=level-3) from the cached index.html while offline', async () => {
    const w = loadWorker({ network: false });
    await w.install();
    for (const url of [SCOPE, SCOPE + '?level=level-1', SCOPE + '?level=level-3', SCOPE + 'index.html']) {
      const res = await w.fetch(url, { mode: 'navigate' });
      expect(await res!.text()).toBe(`body:${SCOPE}index.html`);
    }
    expect(w.calls.fetch).toEqual([]);
  });

  it('serves precached assets cache-first and never hits the network for them', async () => {
    const w = loadWorker();
    await w.install();
    const res = await w.fetch(SCOPE + 'assets/player.png');
    expect(await res!.text()).toBe(`body:${SCOPE}assets/player.png`);
    expect(w.calls.fetch).toEqual([]);
    // Must ignore Vary so CORS-mode module scripts match the single precached copy.
    expect(w.caches.get('frostline-rescue-v2')!.matchOptions).toEqual([{ ignoreVary: true }]);
  });

  it('falls back to the network for uncached same-origin files, and to 503 when offline', async () => {
    const online = loadWorker();
    await online.install();
    expect(await (await online.fetch(SCOPE + 'assets/new.png'))!.text()).toBe('net');
    const offline = loadWorker({ network: false });
    await offline.install();
    expect((await offline.fetch(SCOPE + 'assets/new.png'))!.status).toBe(503);
  });

  it('returns an offline page for navigations when nothing is cached and the network is down', async () => {
    const w = loadWorker({ network: false });
    const res = await w.fetch(SCOPE, { mode: 'navigate' });
    expect(res!.status).toBe(503);
    expect(res!.headers.get('Content-Type')).toContain('text/html');
    expect(await res!.text()).toContain('offline');
  });

  it('leaves cross-origin, out-of-scope and non-GET requests to the browser', async () => {
    const w = loadWorker({ manifest: { version: 'v2', files: FILES } });
    await w.install();
    expect(await w.fetch('https://example.com/x.js')).toBeNull();
    expect(await w.fetch('http://127.0.0.1:9999/x.js')).toBeNull();
    expect(await w.fetch(SCOPE + 'assets/player.png', { method: 'POST' })).toBeNull();
    expect(w.api.classify!({ url: 'http://127.0.0.1:4173/other/x', method: 'GET', mode: 'cors' }, 'http://127.0.0.1:4173/game/')).toBe('bypass');
  });

  it('skips waiting only when the page sends FR_SKIP_WAITING, and reports its version', () => {
    const w = loadWorker();
    w.message({ type: 'other' });
    expect(w.calls.skipWaiting).toBe(0);
    w.message({ type: 'FR_SKIP_WAITING' });
    expect(w.calls.skipWaiting).toBe(1);
    const got: unknown[] = [];
    w.message({ type: 'FR_GET_VERSION' }, { postMessage: (m) => got.push(m) });
    expect(got).toEqual([{ version: 'v2' }]);
  });

  it('unbuilt worker (marker not injected) caches nothing and intercepts nothing', async () => {
    const w = loadWorker({ manifest: null });
    await w.install();
    await w.activate();
    expect(w.caches.size).toBe(0);
    expect(await w.fetch(SCOPE, { mode: 'navigate' })).toBeNull();
  });
});
