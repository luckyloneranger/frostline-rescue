// Level 2 "Buried Road" content checks (spec 6).
import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE } from '../../src/content/balance';
import { reachableTiles, validateLevel } from '../../src/content/validate-level';
import { LEVEL_2, LEVEL_2_ID } from '../../src/data/level2';
import { STRINGS_EN, wordCount } from '../../src/ui/strings';

const L = LEVEL_2;
const tile = (p: { x: number; y: number }) => `${Math.floor(p.x)},${Math.floor(p.y)}`;
const survivors = L.entities.filter((e) => e.kind === 'survivor');

/** Shortest walking distance (tiles) from spawn to a target using only the given passable test. */
function distance(to: { x: number; y: number }, passable: (x: number, y: number) => boolean): number {
  const t = { x: Math.floor(to.x), y: Math.floor(to.y) };
  const s = { x: Math.floor(L.playerSpawn.x), y: Math.floor(L.playerSpawn.y) };
  const dist = new Map<string, number>([[`${s.x},${s.y}`, 0]]);
  const q = [s];
  for (let i = 0; i < q.length; i++) {
    const c = q[i]!;
    const d = dist.get(`${c.x},${c.y}`)!;
    if (c.x === t.x && c.y === t.y) return d;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const n = { x: c.x + dx, y: c.y + dy };
      if (!passable(n.x, n.y) || dist.has(`${n.x},${n.y}`)) continue;
      dist.set(`${n.x},${n.y}`, d + 1);
      q.push(n);
    }
  }
  return Infinity;
}

describe('Level 2 data', () => {
  it('validates with no issues', () => expect(validateLevel(L)).toEqual([]));
  it('has the registry id and name', () => {
    expect(L.id).toBe(LEVEL_2_ID);
    expect(STRINGS_EN[L.nameKey]).toBe('Buried Road');
  });

  it('has exactly three mandatory survivors', () => {
    expect(survivors).toHaveLength(3);
    expect(survivors.every((s) => s.kind === 'survivor' && s.mandatory)).toBe(true);
    expect(L.objectives.find((o) => o.id === 'obj-rescue-all')).toMatchObject({ type: 'rescue', count: 3 });
  });

  it('has Workshop 2 granting capacity 12', () => {
    const w2 = L.pads.find((p) => p.building === 'workshop' && p.level === 2)!;
    expect(w2.requires).toContain('pad-workshop-1');
    expect(DEFAULT_BALANCE.player.capacityByWorkshop[2]).toBe(12);
    expect(L.completionObjectives).toContain('obj-workshop2');
  });

  it('repairs the bridge with wood and scrap and opens only blocked tiles', () => {
    const bridge = L.pads.find((p) => p.id === 'pad-bridge')!;
    expect(bridge.cost.wood).toBeGreaterThan(0);
    expect(bridge.cost.scrap).toBeGreaterThan(0);
    expect(Object.keys(bridge.cost).sort()).toEqual(['scrap', 'wood']);
    expect(bridge.opensTiles!.length).toBeGreaterThan(0);
    for (const t of bridge.opensTiles!) expect(L.collision[t.y]![t.x]).toBe('x');
  });

  it('gates the north-east area (and its survivor) behind the bridge', () => {
    const before = new Set(reachableTiles({ ...L, pads: L.pads.map((p) => ({ ...p, opensTiles: undefined })) }, L.playerSpawn));
    const after = reachableTiles(L, L.playerSpawn);
    const bruno = survivors.find((s) => s.id === 'survivor-bruno')!;
    expect(before.has(tile(bruno))).toBe(false);
    expect(after.has(tile(bruno))).toBe(true);
    expect(bruno.kind === 'survivor' && bruno.signalAfter).toBe('pad-bridge');
  });

  it('prepares five meals with a kitchen and a cook', () => {
    expect(L.objectives.find((o) => o.id === 'obj-meals')).toMatchObject({ type: 'meals', count: 5 });
    expect(L.objectives.find((o) => o.id === 'obj-cook')).toMatchObject({ type: 'assign', role: 'cook' });
    expect(L.pads.some((p) => p.building === 'kitchen')).toBe(true);
    expect(L.weather.forecastAfterObjectives).toContain('obj-meals');
  });

  it('has a 45 s blizzard that re-covers cleared road tiles', () => {
    expect(L.weather.blizzardSec).toBe(45);
    expect(L.weather.driftTiles.length).toBeGreaterThanOrEqual(5);
    for (const t of L.weather.driftTiles) expect(L.collision[t.y]![t.x]).toBe('.');
    // The bridge approach starts cleared, so the wind visibly re-covers it.
    const cleared = L.weather.driftTiles.filter((t) => L.snow[t.y]![t.x] === '0');
    expect(cleared.length).toBeGreaterThanOrEqual(4);
  });

  it('offers two routes north: the short one is deeper, the long one is richer', () => {
    const noBridge = (x: number, y: number) => L.collision[y]?.[x] === '.';
    const target = { x: 4.5, y: 4.5 };
    const blockWest = distance(target, (x, y) => noBridge(x, y) && !(x <= 2 && y >= 10 && y <= 11));
    const blockCentre = distance(target, (x, y) => noBridge(x, y) && !(x >= 6 && x <= 7 && y >= 10 && y <= 11));
    expect(blockWest).toBeLessThan(Infinity);
    expect(blockCentre).toBeLessThan(Infinity);
    expect(blockCentre).toBeGreaterThan(blockWest); // the long route is longer
    // Deep snow on the short route, shallow on the long route.
    expect(Number(L.snow[11]![6])).toBe(3);
    expect(Number(L.snow[11]![1])).toBeLessThan(3);
    const optional = L.entities.filter((e) => e.kind === 'resource' && !e.mandatory && e.x < 3);
    expect(optional.length).toBeGreaterThanOrEqual(4);
  });

  it('keeps mandatory supply reachable without the long route', () => {
    const noWest = { ...L, collision: L.collision.map((r, y) => (y >= 10 && y <= 11 ? r.slice(0, 1) + '##' + r.slice(3) : r)) };
    expect(validateLevel(noWest).filter((i) => i.code === 'unreachable' || i.code === 'resource-margin')).toEqual([]);
  });

  it('keeps tutorial prompts to 8 words or fewer', () => {
    for (const t of L.tutorials) expect(wordCount(STRINGS_EN[t.textKey]!), t.id).toBeLessThanOrEqual(8);
  });
});
