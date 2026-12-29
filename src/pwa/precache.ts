// Pure build-time helpers for the service-worker precache (no Node or DOM imports, unit-tested).
// The Vite plugin in tools/pwa/vite-plugin-precache.ts walks dist/, then uses these to pick the
// files, derive a content version and inject both into dist/sw.js.

/** Every cache this app creates starts with this prefix; cleanup never touches other caches. */
export const CACHE_PREFIX = 'frostline-rescue-';

/** Marker in public/sw.js that the build replaces with the precache manifest JSON. */
export const PRECACHE_MARKER = '/*__FR_PRECACHE__*/ null';

export interface PrecacheManifest {
  version: string;
  files: string[];
}

/** Whether a dist-relative path (forward slashes) belongs in the offline precache. */
export function shouldPrecache(path: string): boolean {
  const p = path.replace(/\\/g, '/').replace(/^\.?\//, '');
  if (!p) return false;
  if (p === 'sw.js') return false; // the worker is never cached by itself
  const base = p.slice(p.lastIndexOf('/') + 1);
  if (base.startsWith('.')) return false; // .DS_Store and other dotfiles
  if (/\.(map|md|txt)$/i.test(base)) return false;
  return true;
}

/** Filter, normalise and sort the build output; index.html must be present. */
export function buildPrecacheList(paths: readonly string[]): string[] {
  const out = new Set<string>();
  for (const raw of paths) {
    const p = raw.replace(/\\/g, '/').replace(/^\.?\//, '');
    if (shouldPrecache(p)) out.add(p);
  }
  if (!out.has('index.html')) throw new Error('precache: index.html missing from build output');
  return [...out].sort();
}

/** FNV-1a 32-bit, hex. Deterministic and dependency-free. */
function fnv1a(text: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/**
 * Version string derived from each file's path and content hash. Any change to any precached
 * byte yields a new version, so a new sw.js is detected and a fresh versioned cache is built.
 */
export function computeVersion(entries: readonly { path: string; hash: string }[]): string {
  const text = [...entries]
    .map((e) => `${e.path}:${e.hash}`)
    .sort()
    .join('\n');
  const a = fnv1a(text).toString(16).padStart(8, '0');
  const b = fnv1a(text, 0x01000193 ^ 0x5bd1e995).toString(16).padStart(8, '0');
  return a + b;
}

/** Replace the marker in the service-worker source with the manifest. Throws if absent. */
export function injectPrecache(swSource: string, manifest: PrecacheManifest): string {
  if (!swSource.includes(PRECACHE_MARKER)) throw new Error('precache: marker not found in sw.js');
  if (!/^[0-9a-z-]+$/i.test(manifest.version)) throw new Error('precache: invalid version');
  return swSource.replace(PRECACHE_MARKER, JSON.stringify(manifest));
}
