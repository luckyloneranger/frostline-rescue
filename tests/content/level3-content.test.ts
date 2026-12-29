// Level 3 "Silent Station" authored-data validation (spec 6, 11.8).
import { describe, expect, it } from 'vitest';
import type { LevelData } from '../../src/contracts';
import { DEFAULT_BALANCE } from '../../src/content/balance';
import { LEVEL_3, LEVEL_3_HEATERS, LEVEL_3_STRINGS } from '../../src/content/level3';
import { STRINGS_EN } from '../../src/ui/strings';
import { validateLevel } from './level3-validator';

const KEYS = new Set([...Object.keys(STRINGS_EN), ...Object.keys(LEVEL_3_STRINGS)]);
const L = LEVEL_3;
const survivors = L.entities.filter((e) => e.kind === 'survivor');

describe('Level 3 data passes the validator', () => {
  it('has no problems (ids, bounds, reachability, cycles, 15% margin, keys)', () => {
    expect(validateLevel(L, { margin: DEFAULT_BALANCE.safetyMargin, knownKeys: KEYS })).toEqual([]);
  });

  it('uses the Level 3 id and a 30-60 s whiteout finale', () => {
    expect(L.id).toBe('level-3');
    expect(L.weather.blizzardSec).toBe(60);
    expect(L.weather.severity).toBe('severe');
    expect((L.weather as { whiteout?: boolean }).whiteout).toBe(true);
  });
});

describe('Level 3 design', () => {
  it('has four survivors in two separated areas (two each, split by the pass wall)', () => {
    expect(survivors).toHaveLength(4);
    expect(survivors.filter((s) => s.y < 12)).toHaveLength(2);
    expect(survivors.filter((s) => s.y > 13)).toHaveLength(2);
  });

  it('connects the two areas only through the 2-tile pass', () => {
    const passRow = L.collision[12]!;
    const open = [...passRow].map((c, x) => (c === '.' ? x : -1)).filter((x) => x >= 0);
    expect(open).toEqual([7, 8]);
    const blocked: LevelData = { ...L, collision: L.collision.map((r, y) => (y === 12 ? '#'.repeat(L.width) : r)) };
    const errs = validateLevel(blocked);
    expect(errs.some((e) => e.includes('unreachable from spawn: survivor-anka'))).toBe(true);
  });

  it('reveals the final survivor only after the signal tower is built', () => {
    const bram = survivors.find((s) => s.id === 'survivor-bram')!;
    expect(bram.kind === 'survivor' && bram.signalAfter).toBe('pad-signal-tower');
    const tower = L.pads.find((p) => p.id === 'pad-signal-tower')!;
    expect(tower.building).toBe('signalTower');
    expect(tower.y).toBeLessThan(12); // built at the remote station
    expect(survivors.filter((s) => s.kind === 'survivor' && s.signalAfter)).toHaveLength(1);
  });

  it('has a remote station heater gated on the tower, plus the main furnace upgrade', () => {
    expect(LEVEL_3_HEATERS).toHaveLength(1);
    const h = LEVEL_3_HEATERS[0]!;
    expect(h.y).toBeLessThan(12);
    expect(h.requires).toEqual(['pad-signal-tower']);
    expect((L as { heaters?: unknown }).heaters).toBe(LEVEL_3_HEATERS);
    expect(L.pads.some((p) => p.building === 'furnace' && p.level === 2)).toBe(true);
  });

  it('requires all four rescues, the tower, furnace 2, stored coal and the finale', () => {
    const comp = L.completionObjectives.map((id) => L.objectives.find((o) => o.id === id)!);
    expect(comp.some((o) => o.type === 'rescue' && o.count === 4)).toBe(true);
    expect(comp.some((o) => o.type === 'building' && o.building === 'signalTower')).toBe(true);
    expect(comp.some((o) => o.type === 'building' && o.building === 'furnace' && o.level === 2)).toBe(true);
    expect(comp.some((o) => o.type === 'storage' && o.resource === 'coal')).toBe(true);
    expect(comp.some((o) => o.type === 'survive-blizzard')).toBe(true);
  });

  it('main-area supply alone pays for the furnace, workshop and signal tower before the trip north', () => {
    const main = (r: string) => L.entities.reduce((n, e) => n + (e.kind === 'resource' && e.mandatory && e.resource === r && e.y > 13 ? e.amount : 0), 0);
    const cost = (r: 'wood' | 'coal' | 'scrap') => L.pads.filter((p) => p.level === 1).reduce((n, p) => n + (p.cost[r] ?? 0), 0);
    for (const r of ['wood', 'coal', 'scrap'] as const) expect(main(r), r).toBeGreaterThanOrEqual(cost(r));
  });

  it('every cache fits the Workshop 1 carry capacity', () => {
    for (const e of L.entities) if (e.kind === 'resource') expect(e.amount).toBeLessThanOrEqual(DEFAULT_BALANCE.player.capacityByWorkshop[1]!);
  });
});

describe('validator catches authoring mistakes', () => {
  const mutate = (f: (l: LevelData) => LevelData): string[] => validateLevel(f(L), { knownKeys: KEYS });

  it('duplicate ids', () => {
    expect(mutate((l) => ({ ...l, pads: [...l.pads, l.pads[0]!] })).some((e) => e.startsWith('duplicate id'))).toBe(true);
  });
  it('out of bounds and non-walkable points', () => {
    expect(mutate((l) => ({ ...l, camp: { x: 99, y: 3 } })).some((e) => e.includes('camp out of bounds'))).toBe(true);
    expect(mutate((l) => ({ ...l, playerSpawn: { x: 0.5, y: 0.5 } })).some((e) => e.includes('playerSpawn not on walkable'))).toBe(true);
  });
  it('dependency cycles and unknown references', () => {
    const cyc = mutate((l) => ({ ...l, pads: l.pads.map((p) => (p.id === 'pad-furnace-1' ? { ...p, requires: ['pad-furnace-2'] } : p)) }));
    expect(cyc.some((e) => e.includes('cycle'))).toBe(true);
    const unk = mutate((l) => ({ ...l, objectives: l.objectives.map((o) => (o.id === 'obj-coal' ? { ...o, prerequisites: ['nope'] } : o)) }));
    expect(unk.some((e) => e.includes('unknown id nope'))).toBe(true);
  });
  it('resource margin below 15%', () => {
    const thin = mutate((l) => ({ ...l, entities: l.entities.map((e) => (e.kind === 'resource' && e.resource === 'scrap' ? { ...e, amount: 1 } : e)) }));
    expect(thin.some((e) => e.startsWith('scrap margin'))).toBe(true);
  });
  it('missing localisation key', () => {
    expect(mutate((l) => ({ ...l, nameKey: 'level9.name' })).some((e) => e.includes('missing localisation key level9.name'))).toBe(true);
  });
});
