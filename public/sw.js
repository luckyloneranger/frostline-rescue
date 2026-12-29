/* Frostline Rescue service worker (classic script, same-origin, no external requests).
 *
 * Lifecycle
 * - install: precache every file of this build into `frostline-rescue-<version>` (atomic: any
 *   failed file fails the install, so a half-cached build is never activated). No skipWaiting.
 * - waiting: an updated worker waits until the page shows the update prompt and the player
 *   accepts it (message FR_SKIP_WAITING), or until every tab of the app is closed.
 * - activate: delete older `frostline-rescue-*` caches only, then claim clients so the very first
 *   online load is already offline-capable.
 * - fetch: same-origin GETs inside the scope are served cache-first from the current version;
 *   navigations get the cached index.html (query strings such as ?level=level-3 are app state).
 *   Offline misses get a small offline response. Everything else is left to the network.
 *
 * The build (tools/pwa/vite-plugin-precache.ts) replaces the marker below with
 * {"version": "...", "files": [...]}. Unbuilt (dev) it stays null and the worker does nothing.
 */
'use strict';

const PRECACHE = /*__FR_PRECACHE__*/ null;
const CACHE_PREFIX = 'frostline-rescue-';
const MATCH_OPTIONS = { ignoreVary: true };

function cacheNameFor(version) {
  return CACHE_PREFIX + version;
}

function isOwnCache(name) {
  return typeof name === 'string' && name.indexOf(CACHE_PREFIX) === 0;
}

/** Caches of this app that are not the current version (never another app's caches). */
function staleCaches(names, current) {
  return names.filter(function (n) {
    return isOwnCache(n) && n !== current;
  });
}

function precacheUrls(files, scope) {
  return files.map(function (f) {
    return new URL(f, scope).href;
  });
}

/** 'navigate' | 'asset' | 'bypass' for a request under the given scope URL. */
function classify(request, scope) {
  if (request.method !== 'GET') return 'bypass';
  const url = new URL(request.url);
  const scopeUrl = new URL(scope);
  if (url.origin !== scopeUrl.origin) return 'bypass';
  if (url.pathname.indexOf(scopeUrl.pathname) !== 0) return 'bypass';
  if (request.mode === 'navigate') return 'navigate';
  return 'asset';
}

function offlineResponse(isNavigation) {
  if (isNavigation) {
    return new Response(
      '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<title>Frostline Rescue</title><body style="font-family:system-ui,sans-serif;background:#1D3142;color:#fff;' +
        'display:grid;place-items:center;height:100vh;margin:0;text-align:center"><p>Frostline Rescue is offline.<br>' +
        'Connect once to finish installing, then play without a connection.</p></body>',
      { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
    );
  }
  return new Response('', { status: 503, statusText: 'Offline' });
}

function scopeOf(sw) {
  return (sw.registration && sw.registration.scope) || new URL('./', sw.location.href).href;
}

function handleInstall(sw) {
  if (!PRECACHE) return Promise.resolve();
  const name = cacheNameFor(PRECACHE.version);
  const urls = precacheUrls(PRECACHE.files, scopeOf(sw));
  return sw.caches.open(name).then(function (cache) {
    // cache: 'reload' bypasses the HTTP cache so a new version never stores stale bytes.
    return cache.addAll(
      urls.map(function (u) {
        return new Request(u, { cache: 'reload' });
      }),
    );
  });
}

function handleActivate(sw) {
  if (!PRECACHE) return Promise.resolve();
  const current = cacheNameFor(PRECACHE.version);
  return sw.caches
    .keys()
    .then(function (names) {
      return Promise.all(
        staleCaches(names, current).map(function (n) {
          return sw.caches.delete(n);
        }),
      );
    })
    .then(function () {
      return sw.clients.claim();
    });
}

function handleFetch(sw, request) {
  const scope = scopeOf(sw);
  const kind = classify(request, scope);
  if (!PRECACHE || kind === 'bypass') return null;
  const name = cacheNameFor(PRECACHE.version);
  return sw.caches.open(name).then(function (cache) {
    // ignoreVary: exactly one copy of each file is precached, but servers often send
    // `Vary: Origin`, which would otherwise miss for CORS-mode module scripts (crossorigin).
    const key = kind === 'navigate' ? new URL('index.html', scope).href : request;
    const lookup = cache.match(key, MATCH_OPTIONS);
    return lookup.then(function (hit) {
      if (hit) return hit;
      return sw.fetch(request).catch(function () {
        return offlineResponse(kind === 'navigate');
      });
    });
  });
}

function handleMessage(sw, event) {
  const data = event.data || {};
  if (data.type === 'FR_SKIP_WAITING') return sw.skipWaiting();
  if (data.type === 'FR_GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: PRECACHE ? PRECACHE.version : null });
  }
  return undefined;
}

self.addEventListener('install', function (event) {
  event.waitUntil(handleInstall(self));
});
self.addEventListener('activate', function (event) {
  event.waitUntil(handleActivate(self));
});
self.addEventListener('fetch', function (event) {
  const res = handleFetch(self, event.request);
  if (res) event.respondWith(res);
});
self.addEventListener('message', function (event) {
  handleMessage(self, event);
});

// Exposed for unit tests (tests/unit/pwa/sw.test.ts); harmless in the browser.
self.__frostlineSw = { PRECACHE: PRECACHE, CACHE_PREFIX: CACHE_PREFIX, cacheNameFor: cacheNameFor, isOwnCache: isOwnCache, staleCaches: staleCaches, precacheUrls: precacheUrls, classify: classify };
