// Level data validator (spec 11.8) used by the Level 3 content tests. Pure function over LevelData:
// returns a list of human-readable problems (empty = valid). Checks duplicate ids, bounds,
// walkability, reachability, reference integrity, dependency cycles, resource margin and keys.
import { RESOURCE_TYPES, type LevelData, type ResourceType } from '../../src/contracts';

export interface ValidateOptions {
  /** Safety margin on mandatory resources (default 0.15). */
  readonly margin?: number;
  /** Known localisation keys; when given, every *Key / textKey must exist. */
  readonly knownKeys?: ReadonlySet<string>;
}

interface Extras {
  heaters?: readonly { id: string; x: number; y: number; requires: readonly string[] }[];
  weather: { whiteout?: boolean };
}

export function validateLevel(level: LevelData, opts: ValidateOptions = {}): string[] {
  const errs: string[] = [];
  const margin = opts.margin ?? 0.15;
  const extra = level as unknown as Extras;
  const heaters = extra.heaters ?? [];
  const W = level.width;
  const H = level.height;

  // Grid shape.
  if (level.collision.length !== H) errs.push(`collision has ${level.collision.length} rows, expected ${H}`);
  if (level.snow.length !== H) errs.push(`snow has ${level.snow.length} rows, expected ${H}`);
  for (const [y, r] of level.collision.entries()) if (!new RegExp(`^[.#~x]{${W}}$`).test(r)) errs.push(`bad collision row ${y}`);
  for (const [y, r] of level.snow.entries()) if (!new RegExp(`^[0-3]{${W}}$`).test(r)) errs.push(`bad snow row ${y}`);
  if (errs.length > 0) return errs;

  const walkable = (x: number, y: number): boolean => level.collision[y]?.[x] === '.';
  const tile = (p: { x: number; y: number }) => ({ x: Math.floor(p.x), y: Math.floor(p.y) });
  const snowAt = (x: number, y: number): number => Number(level.snow[y]?.[x] ?? '0');

  // Duplicate ids across entities, pads, objectives, tutorials and heaters.
  const all = [...level.entities.map((e) => e.id), ...level.pads.map((p) => p.id), ...level.objectives.map((o) => o.id), ...level.tutorials.map((t) => t.id), ...heaters.map((h) => h.id)];
  const seen = new Set<string>();
  for (const id of all) {
    if (seen.has(id)) errs.push(`duplicate id ${id}`);
    seen.add(id);
  }

  // Bounds and walkability of every placed point.
  const points: { id: string; x: number; y: number }[] = [
    { id: 'playerSpawn', ...level.playerSpawn },
    { id: 'camp', ...level.camp },
    ...level.entities.map((e) => ({ id: e.id, x: e.x, y: e.y })),
    ...level.pads.map((p) => ({ id: p.id, x: p.x, y: p.y })),
    ...heaters.map((h) => ({ id: h.id, x: h.x, y: h.y })),
    ...level.weather.driftTiles.map((t, i) => ({ id: `drift-${i}`, x: t.x, y: t.y })),
  ];
  for (const p of points) {
    const t = tile(p);
    if (p.x < 0 || p.y < 0 || p.x >= W || p.y >= H) errs.push(`${p.id} out of bounds`);
    else if (!walkable(t.x, t.y)) errs.push(`${p.id} not on walkable ground`);
  }
  const cb = level.cameraBounds;
  if (cb.x < 0 || cb.y < 0 || cb.x + cb.width > W || cb.y + cb.height > H) errs.push('cameraBounds outside map');

  // Pads and heaters sit on cleared ground; hidden entities sit under snow.
  for (const p of [...level.pads, ...heaters]) if (snowAt(tile(p).x, tile(p).y) !== 0) errs.push(`${p.id} not on cleared ground`);
  for (const e of level.entities) if (e.kind !== 'clue' && snowAt(tile(e).x, tile(e).y) === 0) errs.push(`${e.id} is not hidden under snow`);

  // Reachability from spawn (4-neighbour flood fill).
  const reach = new Set<string>();
  const q = [tile(level.playerSpawn)];
  while (q.length) {
    const c = q.shift()!;
    const k = `${c.x},${c.y}`;
    if (reach.has(k) || !walkable(c.x, c.y)) continue;
    reach.add(k);
    q.push({ x: c.x + 1, y: c.y }, { x: c.x - 1, y: c.y }, { x: c.x, y: c.y + 1 }, { x: c.x, y: c.y - 1 });
  }
  const mustReach = [level.camp, ...level.pads, ...heaters, ...level.entities.filter((e) => e.kind !== 'clue' && (e.kind === 'survivor' || e.mandatory))];
  for (const p of mustReach) {
    const t = tile(p);
    if (!reach.has(`${t.x},${t.y}`)) errs.push(`unreachable from spawn: ${'id' in p ? p.id : 'camp'}`);
  }

  // Reference integrity and cycles over pads, objectives and heaters.
  const refIds = new Set([...level.pads.map((p) => p.id), ...level.objectives.map((o) => o.id)]);
  const deps = new Map<string, readonly string[]>();
  for (const p of level.pads) deps.set(p.id, p.requires);
  for (const o of level.objectives) deps.set(o.id, o.prerequisites);
  for (const h of heaters) deps.set(h.id, h.requires);
  for (const [id, ds] of deps) for (const d of ds) if (!refIds.has(d)) errs.push(`${id} requires unknown id ${d}`);
  for (const id of [...level.completionObjectives, ...level.weather.forecastAfterObjectives]) {
    if (!level.objectives.some((o) => o.id === id)) errs.push(`unknown objective ${id}`);
  }
  for (const e of level.entities) if (e.kind === 'survivor' && e.signalAfter && !refIds.has(e.signalAfter)) errs.push(`${e.id} signalAfter unknown ${e.signalAfter}`);
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (id: string): void => {
    if (state.get(id) === 'done') return;
    if (state.get(id) === 'visiting') {
      errs.push(`dependency cycle at ${id}`);
      return;
    }
    state.set(id, 'visiting');
    for (const d of deps.get(id) ?? []) visit(d);
    state.set(id, 'done');
  };
  for (const id of deps.keys()) visit(id);

  // Resource margin: mandatory supply >= (pad costs + storage objectives) * (1 + margin).
  const need: Record<ResourceType, number> = { wood: 0, coal: 0, food: 0, scrap: 0 };
  const have: Record<ResourceType, number> = { wood: 0, coal: 0, food: 0, scrap: 0 };
  for (const p of level.pads) for (const r of RESOURCE_TYPES) need[r] += p.cost[r] ?? 0;
  for (const o of level.objectives) if (o.type === 'storage') need[o.resource] += o.amount;
  for (const e of level.entities) if (e.kind === 'resource' && e.mandatory) have[e.resource] += e.amount;
  for (const r of RESOURCE_TYPES) {
    if (have[r] < Math.ceil(need[r] * (1 + margin))) errs.push(`${r} margin: have ${have[r]}, need ${need[r]} +${margin * 100}%`);
  }

  // Weather and survivors.
  if (level.weather.blizzardSec < 30 || level.weather.blizzardSec > 60) errs.push('blizzardSec outside 30-60');
  if (level.weather.forecastAfterObjectives.length === 0) errs.push('forecast never starts');
  for (const o of level.objectives) if (o.type === 'rescue' && o.count > level.entities.filter((e) => e.kind === 'survivor').length) errs.push(`${o.id} needs more survivors than exist`);

  // Localisation keys.
  if (opts.knownKeys) {
    const keys = [level.nameKey, ...level.objectives.map((o) => o.labelKey), ...level.tutorials.map((t) => t.textKey)];
    for (const k of keys) if (!opts.knownKeys.has(k)) errs.push(`missing localisation key ${k}`);
  }
  return errs;
}
