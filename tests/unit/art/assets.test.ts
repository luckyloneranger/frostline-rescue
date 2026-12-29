// OWNER: art
// Content test for the P1 art pass: every asset the renderer or HUD references exists, is a
// self-contained original SVG (no network, no embedded raster, no script), is listed in the
// generated manifest with a matching hash, and has a provenance entry.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUILDING_TYPES, RESOURCE_TYPES, WORKER_ROLES, type PadState, type SurvivorStatus } from '../../../src/contracts';
import {
  ASSETS,
  buildingTextureKey,
  clueArtKey,
  HUD_ICONS,
  padArtKey,
  playerArtKey,
  resourceTextureKey,
  snowTextureKey,
  snowVariantKey,
  survivorArtKey,
} from '../../../src/game/render-config';

const ROOT = resolve(__dirname, '..', '..', '..');
const PUBLIC = join(ROOT, 'public');
const provenance = readFileSync(join(ROOT, 'docs', 'asset-provenance.md'), 'utf8');
const manifest = JSON.parse(readFileSync(join(PUBLIC, 'assets', 'asset-manifest.json'), 'utf8')) as {
  assets: { key: string; file: string; bytes: number; sha256: string; width: number; height: number }[];
};
const byFile = new Map(manifest.assets.map((a) => [a.file, a]));
const referenced = [...new Set([...Object.values(ASSETS), ...Object.values(HUD_ICONS)])];

describe('art assets', () => {
  it.each(referenced)('%s exists, is in the manifest and has provenance', (url) => {
    const file = join(PUBLIC, url);
    expect(existsSync(file), file).toBe(true);
    const data = readFileSync(file, 'utf8');
    const entry = byFile.get(url);
    expect(entry, `manifest entry for ${url}`).toBeDefined();
    expect(entry?.sha256).toBe(createHash('sha256').update(data).digest('hex'));
    expect(provenance).toContain(`\`public/${url}\``);
  });

  it.each(referenced)('%s is a self-contained, offline-safe SVG', (url) => {
    const data = readFileSync(join(PUBLIC, url), 'utf8');
    expect(data.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(data).toMatch(/viewBox="0 0 \d+ \d+"/);
    expect(data).toMatch(/width="\d+" height="\d+"/);
    expect(data.trimEnd().endsWith('</svg>')).toBe(true);
    // Only the xmlns namespace URI may look like a URL; nothing is fetched.
    expect(data.replace('http://www.w3.org/2000/svg', '')).not.toMatch(/https?:|\/\/|href=|<image|<script|@import|<foreignObject|on\w+=/i);
    expect(data).not.toMatch(/whiteout survival/i);
  });

  it('keeps the art small for offline play', () => {
    const total = referenced.reduce((n, u) => n + statSync(join(PUBLIC, u)).size, 0);
    expect(total).toBeLessThan(400_000);
    for (const u of referenced) expect(statSync(join(PUBLIC, u)).size, u).toBeLessThan(16_000);
  });

  it('every manifest file is referenced and has provenance (no orphans)', () => {
    const refs = new Set<string>(referenced);
    for (const a of manifest.assets) {
      expect(refs.has(a.file), `${a.file} not referenced by ASSETS or HUD_ICONS`).toBe(true);
      expect(provenance).toContain(`\`public/${a.file}\``);
    }
  });

  it('generated files match the committed generator (deterministic)', () => {
    const out = execFileSync(process.execPath, [join(ROOT, 'tools', 'art', 'gen-art.mjs'), '--check'], { encoding: 'utf8' });
    expect(out).toContain('art up to date');
  });

  it('provenance states the licence and original-IP terms', () => {
    expect(provenance).toMatch(/Original work authored for Frostline Rescue/);
    expect(provenance).toMatch(/No Whiteout Survival/);
    expect(provenance).toContain('tools/art/gen-art.mjs');
  });
});

describe('art key mapping resolves to loaded textures', () => {
  const has = (k: string) => k in ASSETS;
  const statuses: SurvivorStatus[] = ['hidden', 'stranded', 'warming', 'following', 'separated', 'resting', 'worker', 'collapsed'];
  const padStates: PadState[] = ['locked', 'unaffordable', 'affordable', 'confirming', 'building', 'built'];

  it('terrain, resources and buildings', () => {
    for (let d = 0; d <= 3; d++) for (let i = 0; i < 8; i++) expect(has(snowVariantKey(snowTextureKey(d), i))).toBe(true);
    for (const r of RESOURCE_TYPES) expect(has(resourceTextureKey(r))).toBe(true);
    for (const b of BUILDING_TYPES) expect(has(buildingTextureKey(b))).toBe(true);
  });

  it('survivors, workers and player states', () => {
    for (const s of statuses) expect(has(survivorArtKey(s, null))).toBe(true);
    for (const r of WORKER_ROLES) expect(survivorArtKey('worker', r)).toBe(`worker-${r}`);
    for (const collapsed of [false, true]) for (const carryFull of [false, true]) for (const shoveling of [false, true]) expect(has(playerArtKey({ collapsed, carryFull, shoveling }))).toBe(true);
    expect(playerArtKey({ collapsed: true, carryFull: true, shoveling: true })).toBe('player-collapsed');
  });

  it('pads, construction, bridge and clues', () => {
    for (const st of padStates) for (const id of ['pad-furnace-1', 'pad-bridge']) for (const lit of [true, false]) expect(has(padArtKey('furnace', st, id, lit))).toBe(true);
    expect(padArtKey('build-pad', 'locked', 'p', true)).toBe('build-pad-locked');
    expect(padArtKey('furnace', 'built', 'p', false)).toBe('furnace-unlit');
    expect(padArtKey('shelter', 'built', 'pad-bridge', true)).toBe('bridge');
    expect(padArtKey('build-pad', 'affordable', 'pad-bridge', true)).toBe('build-pad');
    for (const c of ['signpost', 'footprints', 'smoke', 'structure-edge', 'unknown']) expect(has(clueArtKey(c) ?? '')).toBe(true);
    expect(clueArtKey('campfire')).toBeNull();
    expect(has('campfire') && has('scaffold') && has('sled') && has('heater') && has('blizzard-streaks')).toBe(true);
  });

  it('snow variants are stable per tile', () => {
    const a = Array.from({ length: 64 }, (_, i) => snowVariantKey('snow-depth-2', i));
    expect(a).toEqual(Array.from({ length: 64 }, (_, i) => snowVariantKey('snow-depth-2', i)));
    expect(new Set(a).size).toBe(2);
  });
});
