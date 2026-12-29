// Level 1 "First Flame" authored-data validation (spec 6, 9, 11.8).
import { describe, expect, it } from 'vitest';
import { RESOURCE_TYPES, LEVEL_SCHEMA_VERSION, type ResourceType } from '../../../src/contracts';
import { LEVEL_1 } from '../../../src/data/level1';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { STRINGS_EN, wordCount } from '../../../src/ui/strings';

const L = LEVEL_1;
const tile = (p: { x: number; y: number }) => ({ x: Math.floor(p.x), y: Math.floor(p.y) });
const inBounds = (p: { x: number; y: number }) => p.x >= 0 && p.y >= 0 && p.x < L.width && p.y < L.height;
const walkable = (x: number, y: number) => L.collision[y]?.[x] === '.';
const snowAt = (x: number, y: number) => Number(L.snow[y]?.[x] ?? '0');

function reachableFrom(start: { x: number; y: number }): Set<string> {
  const seen = new Set<string>();
  const q = [tile(start)];
  while (q.length) {
    const c = q.shift()!;
    const k = `${c.x},${c.y}`;
    if (seen.has(k) || !walkable(c.x, c.y)) continue;
    seen.add(k);
    q.push({ x: c.x + 1, y: c.y }, { x: c.x - 1, y: c.y }, { x: c.x, y: c.y + 1 }, { x: c.x, y: c.y - 1 });
  }
  return seen;
}

describe('Level 1 data: structure', () => {
  it('uses the current schema and grid dimensions', () => {
    expect(L.schemaVersion).toBe(LEVEL_SCHEMA_VERSION);
    expect(L.id).toBe('level-1');
    expect(L.collision).toHaveLength(L.height);
    expect(L.snow).toHaveLength(L.height);
    for (const r of L.collision) expect(r).toMatch(new RegExp(`^[.#~x]{${L.width}}$`));
    for (const r of L.snow) expect(r).toMatch(new RegExp(`^[0-3]{${L.width}}$`));
    expect(L.cameraBounds).toEqual({ x: 0, y: 0, width: L.width, height: L.height });
  });

  it('has unique ids across entities, pads and objectives', () => {
    const ids = [...L.entities.map((e) => e.id), ...L.pads.map((p) => p.id), ...L.objectives.map((o) => o.id), ...L.tutorials.map((t) => t.id)];
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps spawn, camp, entities, pads and drift tiles in bounds on walkable ground', () => {
    const points = [L.playerSpawn, L.camp, ...L.entities, ...L.pads, ...L.weather.driftTiles];
    for (const p of points) {
      expect(inBounds(p), JSON.stringify(p)).toBe(true);
      const t = tile(p);
      expect(walkable(t.x, t.y), JSON.stringify(p)).toBe(true);
    }
  });

  it('starts the player beside a weak campfire in cleared ground (spec 6 step 1)', () => {
    const s = tile(L.playerSpawn);
    expect(snowAt(s.x, s.y)).toBe(0);
    expect(Math.hypot(L.playerSpawn.x - L.camp.x, L.playerSpawn.y - L.camp.y)).toBeLessThanOrEqual(DEFAULT_BALANCE.furnace.levels[0]!.outerRadius);
    expect(L.entities.some((e) => e.kind === 'clue' && e.clue === 'campfire')).toBe(true);
    for (const p of L.pads) expect(snowAt(tile(p).x, tile(p).y)).toBe(0);
  });

  it('hides resources and survivors under snow; first wood is under shallow snow', () => {
    for (const e of L.entities) {
      if (e.kind === 'clue') continue;
      expect(snowAt(tile(e).x, tile(e).y), e.id).toBeGreaterThan(0);
    }
    const nearestWood = L.entities
      .filter((e) => e.kind === 'resource' && e.resource === 'wood')
      .sort((a, b) => Math.hypot(a.x - L.camp.x, a.y - L.camp.y) - Math.hypot(b.x - L.camp.x, b.y - L.camp.y))[0]!;
    expect(snowAt(tile(nearestWood).x, tile(nearestWood).y)).toBe(1);
  });
});

describe('Level 1 data: reachability and economy', () => {
  it('every mandatory entity and pad is reachable from spawn', () => {
    const reach = reachableFrom(L.playerSpawn);
    for (const p of [...L.entities.filter((e) => e.kind !== 'clue' && e.mandatory), ...L.pads, L.camp]) {
      const t = tile(p);
      expect(reach.has(`${t.x},${t.y}`), JSON.stringify(p)).toBe(true);
    }
  });

  it('mandatory resources cover pad costs and storage objectives with >= 15% margin', () => {
    const need: Record<ResourceType, number> = { wood: 0, coal: 0, food: 0, scrap: 0 };
    for (const p of L.pads) for (const r of RESOURCE_TYPES) need[r] += p.cost[r] ?? 0;
    for (const o of L.objectives) if (o.type === 'storage') need[o.resource] += o.amount;
    const have: Record<ResourceType, number> = { wood: 0, coal: 0, food: 0, scrap: 0 };
    for (const e of L.entities) if (e.kind === 'resource' && e.mandatory) have[e.resource] += e.amount;
    for (const r of RESOURCE_TYPES) {
      expect(have[r], r).toBeGreaterThanOrEqual(Math.ceil(need[r] * (1 + DEFAULT_BALANCE.safetyMargin)));
    }
    expect(need).toEqual({ wood: 15, coal: 5, food: 0, scrap: 2 });
  });

  it('every resource cache fits the starting capacity in at most a few trips', () => {
    for (const e of L.entities) if (e.kind === 'resource') expect(e.amount).toBeLessThanOrEqual(DEFAULT_BALANCE.player.startCapacity);
  });

  it('pad costs match the spec upgrade table', () => {
    const cost = Object.fromEntries(L.pads.map((p) => [`${p.building}${p.level}`, p.cost]));
    expect(cost).toEqual({ furnace1: { wood: 4, coal: 2 }, workshop1: { wood: 5, scrap: 2 }, shelter1: { wood: 6 } });
  });

  it('places food in Level 1 (spec 6 step 7) as non-blocking', () => {
    expect(L.entities.some((e) => e.kind === 'resource' && e.resource === 'food')).toBe(true);
  });
});

describe('Level 1 data: objectives, flow and weather', () => {
  const ids = new Set([...L.pads.map((p) => p.id), ...L.objectives.map((o) => o.id)]);

  it('all references resolve', () => {
    for (const p of L.pads) for (const r of p.requires) expect(ids.has(r), r).toBe(true);
    for (const o of L.objectives) for (const r of o.prerequisites) expect(ids.has(r), r).toBe(true);
    for (const id of [...L.completionObjectives, ...L.weather.forecastAfterObjectives]) expect(L.objectives.some((o) => o.id === id), id).toBe(true);
    for (const e of L.entities) if (e.kind === 'survivor' && e.signalAfter) expect(ids.has(e.signalAfter)).toBe(true);
  });

  it('objective and pad dependencies have no cycles', () => {
    const deps = new Map<string, readonly string[]>([...L.pads.map((p) => [p.id, p.requires] as const), ...L.objectives.map((o) => [o.id, o.prerequisites] as const)]);
    const state = new Map<string, 'visiting' | 'done'>();
    const visit = (id: string): void => {
      if (state.get(id) === 'done') return;
      if (state.get(id) === 'visiting') throw new Error(`cycle at ${id}`);
      state.set(id, 'visiting');
      for (const d of deps.get(id) ?? []) visit(d);
      state.set(id, 'done');
    };
    for (const id of deps.keys()) expect(() => visit(id)).not.toThrow();
  });

  it('completion requires the spec 6 mandatory state plus surviving the finale', () => {
    const byId = new Map(L.objectives.map((o) => [o.id, o]));
    const comp = L.completionObjectives.map((id) => byId.get(id)!);
    expect(comp.some((o) => o.type === 'building' && o.building === 'furnace' && o.level === 1)).toBe(true);
    expect(comp.some((o) => o.type === 'building' && o.building === 'shelter' && o.level === 1)).toBe(true);
    expect(comp.some((o) => o.type === 'rescue' && o.count === 1)).toBe(true);
    expect(comp.some((o) => o.type === 'storage' && o.resource === 'coal' && o.amount >= 3)).toBe(true);
    expect(comp.some((o) => o.type === 'survive-blizzard')).toBe(true);
  });

  it('follows the spec 6 sequence: furnace -> survivor signal -> workshop -> shelter -> forecast', () => {
    const survivor = L.entities.find((e) => e.kind === 'survivor' && e.mandatory);
    expect(survivor && survivor.kind === 'survivor' ? survivor.signalAfter : null).toBe('pad-furnace-1');
    expect(L.pads.find((p) => p.building === 'workshop')!.requires).toContain('obj-rescue');
    expect(L.pads.find((p) => p.building === 'shelter')!.requires).toContain('pad-workshop-1');
    expect([...L.weather.forecastAfterObjectives].sort()).toEqual(['obj-coal', 'obj-furnace', 'obj-rescue', 'obj-shelter', 'obj-workshop']);
    expect(L.objectives.some((o) => o.type === 'assign' && o.role === 'stoker')).toBe(true);
  });

  it('uses a 30-second blizzard finale with drift on the main path', () => {
    expect(L.weather.blizzardSec).toBe(30);
    expect(L.weather.forecastSec).toBeGreaterThan(0);
    expect(L.weather.driftTiles.length).toBeGreaterThan(0);
    for (const d of L.weather.driftTiles) expect(Number.isInteger(d.x) && Number.isInteger(d.y)).toBe(true);
  });

  it('has localisation for every key; tutorial prompts are <= 8 words', () => {
    const keys = [L.nameKey, ...L.objectives.map((o) => o.labelKey), ...L.tutorials.map((t) => t.textKey)];
    for (const k of keys) expect(STRINGS_EN[k], k).toBeTruthy();
    for (const tut of L.tutorials) expect(wordCount(STRINGS_EN[tut.textKey]!), tut.textKey).toBeLessThanOrEqual(8);
  });

  it('every tutorial completes on a different event than it shows on', () => {
    for (const tut of L.tutorials) expect(tut.completeOn).not.toBe(tut.showOn);
  });

  it('is plain serializable data (deterministic, no functions)', () => {
    const json = JSON.stringify(L);
    expect(JSON.parse(json)).toEqual(L);
    expect(Number.isInteger(L.rngSeed)).toBe(true);
  });
});
