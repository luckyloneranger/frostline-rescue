// Level 4 "Driftwood Shore" content checks (P2 stage A): frozen-coast biome, validator (bounds, ids,
// reachability, dependency cycles, 15% margin), unlock order, hazards and heater authoring, strings.
import { describe, expect, it } from 'vitest';
import type { LevelData } from '../../src/contracts';
import { DEFAULT_BALANCE } from '../../src/content/balance';
import { BIOMES, DEFAULT_BIOME_ID, biomeForLevel, biomeSnowTint, getBiome, terrainVariantIndex } from '../../src/content/biomes';
import { LEVEL_3_STRINGS } from '../../src/content/level3';
import { LEVEL_4, LEVEL_4_BIOME, LEVEL_4_STRINGS } from '../../src/content/level4';
import { LEVELS, LEVEL_ORDER, getLevel } from '../../src/content/levels';
import { reachableTiles, resourceBudget, validateLevel } from '../../src/content/validate-level';
import { englishCatalog, validateCatalog } from '../../src/i18n/catalog';
import { localeTable } from '../../src/i18n/runtime';
import { STRINGS_EN } from '../../src/ui/strings';

const STRINGS = { ...STRINGS_EN, ...LEVEL_3_STRINGS, ...LEVEL_4_STRINGS };
const L = LEVEL_4;

describe('Level 4 validates', () => {
  it('has no validator issues with the shipped strings', () => {
    expect(validateLevel(L, { strings: STRINGS })).toEqual([]);
  });

  it('keeps at least a 15% margin on every mandatory resource', () => {
    const { needed, supply } = resourceBudget(L, reachableTiles(L, L.playerSpawn));
    expect(DEFAULT_BALANCE.safetyMargin).toBe(0.15);
    for (const r of ['wood', 'coal', 'scrap'] as const) {
      expect(needed[r]).toBeGreaterThan(0);
      expect(supply[r]).toBeGreaterThanOrEqual(needed[r] * 1.15);
    }
  });

  it('rejects broken variants: a dependency cycle, an out-of-bounds survivor, a duplicate id, an unknown biome', () => {
    const cyc: LevelData = { ...L, pads: L.pads.map((p) => (p.id === 'pad-furnace-1' ? { ...p, requires: ['pad-furnace-2'] } : p)) };
    expect(validateLevel(cyc, { strings: STRINGS }).map((i) => i.code)).toContain('cycle');
    const oob: LevelData = { ...L, entities: L.entities.map((e) => (e.id === 'survivor-nils' ? { ...e, x: 40 } : e)) };
    expect(validateLevel(oob, { strings: STRINGS }).map((i) => i.code)).toContain('out-of-bounds');
    const dup: LevelData = { ...L, fragileIce: [...(L.fragileIce ?? []), { id: 'pad-furnace-1', x: 4, y: 8 }] };
    expect(validateLevel(dup, { strings: STRINGS }).map((i) => i.code)).toContain('duplicate-id');
    const biome: LevelData = { ...L, biome: 'lava-field' };
    expect(validateLevel(biome, { strings: STRINGS }).map((i) => i.code)).toContain('unknown-key');
  });

  it('closing the east passage leaves the spit reachable only over fragile ice, which the validator rejects', () => {
    const closed: LevelData = { ...L, collision: L.collision.map((r, y) => (y === 8 || y === 9 ? `${r.slice(0, 11)}####${r.slice(15)}` : r)) };
    const issues = validateLevel(closed, { strings: STRINGS });
    expect(issues.some((i) => i.code === 'unreachable' && i.message.includes('only reachable over fragile ice'))).toBe(true);
  });
});

describe('Level 4 registry and design', () => {
  it('is registered after Level 3 so it unlocks once Level 3 is cleared', () => {
    expect(LEVEL_ORDER.slice(0, 4)).toEqual(['level-1', 'level-2', 'level-3', 'level-4']);
    expect(getLevel('level-4')).toBe(L);
    expect(LEVELS[3]).toBe(L);
  });

  it('uses the frozen-coast biome; Levels 1-3 keep the default tundra', () => {
    expect(L.biome).toBe(LEVEL_4_BIOME);
    expect(biomeForLevel(L).id).toBe('frozen-coast');
    for (const l of LEVELS.slice(0, 3)) {
      expect(l.biome).toBeUndefined();
      expect(biomeForLevel(l).id).toBe(DEFAULT_BIOME_ID);
    }
  });

  it('teaches the heater and both hazards with tutorials', () => {
    expect(L.portableHeaters?.map((h) => h.id)).toEqual(['heater-coast']);
    expect(L.fragileIce?.length).toBeGreaterThan(0);
    expect(L.avalancheZones?.length).toBe(1);
    const shows = new Set(L.tutorials.map((t) => t.showOn));
    for (const e of ['IceStageChanged', 'AvalancheWarning', 'ForecastStarted', 'PortableHeaterPicked']) expect(shows.has(e as never), e).toBe(true);
    const completes = new Set(L.tutorials.map((t) => t.completeOn));
    expect(completes.has('PortableHeaterPlaced')).toBe(true);
    expect(L.weather.severity).toBe('severe');
    expect(L.weather.blizzardSec).toBeGreaterThanOrEqual(30);
  });

  it('every ice tile sits on ground in the inlet causeway, and the inlet is otherwise water', () => {
    for (const ice of L.fragileIce ?? []) expect(L.collision[ice.y]?.[ice.x]).toBe('.');
    expect(L.collision[8]!.slice(1, 10)).toBe('~~~..~~~~');
    expect(L.collision[9]!.slice(1, 10)).toBe('~~~..~~~~');
  });
});

describe('Level 4 strings', () => {
  it('every Level 4 key has English and Spanish text and the catalog validator passes', () => {
    const es = localeTable('es');
    const en = englishCatalog();
    for (const k of [...Object.keys(LEVEL_4_STRINGS), 'levels.tagline.level-4']) {
      expect(en[k], k).toBeTruthy();
      expect(es[k], k).toBeTruthy();
    }
    expect(validateCatalog()).toEqual([]);
  });
});

describe('biomes (presentation data)', () => {
  it('the default biome leaves the P1 look untouched (pure white tints)', () => {
    const tundra = getBiome(undefined);
    expect(tundra.id).toBe(DEFAULT_BIOME_ID);
    expect(tundra.groundTint).toBe(0xffffff);
    for (let i = 0; i < 64; i++) for (let d = 0; d <= 3; d++) expect(biomeSnowTint(tundra, i, d)).toBe(0xffffff);
    expect(tundra.weather).toEqual({ overlayTint: null, windFactor: 1, liftFactor: 1, snowfallFactor: 1 });
  });

  it('the frozen coast has a palette, several terrain variants and a weather look; variants are stable', () => {
    const coast = getBiome('frozen-coast');
    expect(coast.groundTint).not.toBe(0xffffff);
    expect(coast.terrainVariants.length).toBeGreaterThanOrEqual(3);
    const seen = new Set<number>();
    for (let i = 0; i < L.width * L.height; i++) {
      const v = terrainVariantIndex(coast, i);
      expect(v).toBe(terrainVariantIndex(coast, i));
      seen.add(v);
    }
    expect(seen.size).toBe(coast.terrainVariants.length);
    expect(coast.weather.windFactor).toBeGreaterThan(1);
    expect(new Set(BIOMES.map((b) => b.id)).size).toBe(BIOMES.length);
  });

  it('adds no new asset files (tints only), so the offline precache list is unchanged', () => {
    expect(JSON.stringify(BIOMES)).not.toMatch(/\.(svg|png|webp|json)|assets\//);
  });
});
