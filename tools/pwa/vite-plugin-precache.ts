// Vite build plugin: after the bundle and public/ are written to dist/, list every output file,
// hash it, and inject {version, files} into dist/sw.js. Build-only; dev serves the unbuilt
// public/sw.js (marker left as null), and the app never registers a worker in dev anyway.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { buildPrecacheList, computeVersion, injectPrecache } from '../../src/pwa/precache';

function walk(dir: string, root: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, root, out);
    else out.push(relative(root, full).split('\\').join('/'));
  }
}

export function precachePlugin(): Plugin {
  let outDir = 'dist';
  return {
    name: 'frostline-precache',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const all: string[] = [];
      walk(outDir, outDir, all);
      const files = buildPrecacheList(all);
      const entries = files.map((path) => ({
        path,
        hash: createHash('sha256').update(readFileSync(join(outDir, path))).digest('hex'),
      }));
      const version = computeVersion(entries);
      const swPath = join(outDir, 'sw.js');
      writeFileSync(swPath, injectPrecache(readFileSync(swPath, 'utf8'), { version, files }));
      this.info?.(`precached ${files.length} files, version ${version}`);
    },
  };
}
