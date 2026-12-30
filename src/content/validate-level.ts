// OWNER: level2-content
// Level data validator (spec 11.8). Pure function over LevelData; no side effects.
// Rejects: duplicate ids, out-of-bounds objects, unreachable mandatory survivors/resources/pads,
// missing build-pad and objective dependencies, dependency cycles, insufficient mandatory
// resources plus the safety margin, and unknown localisation or asset keys.
import { LEVEL_SCHEMA_VERSION, RESOURCE_TYPES, type LevelData, type ResourceBag, type ResourceType } from '../contracts';
import { STRINGS_EN } from '../ui/strings';
import { DEFAULT_BALANCE } from './balance';
import { BIOMES } from './biomes';

export type LevelIssueCode =
  | 'schema'
  | 'dimensions'
  | 'duplicate-id'
  | 'out-of-bounds'
  | 'blocked-tile'
  | 'unreachable'
  | 'missing-dependency'
  | 'cycle'
  | 'resource-margin'
  | 'unknown-key'
  | 'invalid-weather';

export interface LevelIssue {
  readonly code: LevelIssueCode;
  readonly message: string;
}

export interface ValidateOptions {
  /** Safety margin on mandatory resources (spec: 15%). */
  readonly safetyMargin?: number;
  /** Localisation table; defaults to the English strings. */
  readonly strings?: Readonly<Record<string, string>>;
}

const CLUES = new Set(['signpost', 'smoke', 'footprints', 'structure-edge', 'campfire']);
const EVENT_TYPES = new Set([
  'SnowDepthReduced', 'SnowRoped', 'TileRevealed', 'ResourceCollected', 'InventoryFull', 'ResourcesDeposited', 'SurvivorFound',
  'SurvivorWarmingStarted', 'SurvivorRescued', 'SurvivorSeparated', 'SurvivorCollapsed', 'SurvivorRecovered',
  'PlayerCollapsed', 'PlayerChilled', 'PlayerCarriedHome', 'SurvivorFroze', 'CoalDugUp', 'UpgradeOffered', 'UpgradeChosen', 'WolfStalks', 'WolfBit', 'WolfDizzy', 'WolfCaught', 'GustHit', 'FinaleStarted', 'FinaleWon', 'WolfPackArrived', 'FireRaided', 'BuildStarted', 'BuildingCompleted', 'ShovelUpgraded', 'WorkerAssigned', 'FuelAdded', 'FuelLow',
  'FurnaceOut', 'ForecastStarted', 'BlizzardStarted', 'BlizzardEnded', 'SnowDrifted', 'CheckpointCreated',
  'CheckpointRestored', 'LevelRestarted', 'ObjectiveCompleted', 'TutorialPromptShown', 'TutorialPromptCompleted',
  'LevelFailed', 'LevelCompleted', 'Paused', 'Resumed', 'ActionRejected', 'SledAttached', 'PortableHeaterPicked',
  'PortableHeaterPlaced', 'PortableHeaterExpired', 'IceStageChanged', 'AvalancheWarning', 'AvalancheFell',
]);

interface P { readonly x: number; readonly y: number }
const tileOf = (p: P): P => ({ x: Math.floor(p.x), y: Math.floor(p.y) });

/** Tiles reachable from `start` on foot, with pad-opened 'x' tiles added once a pad is reachable. */
export function reachableTiles(level: LevelData, start: P): Set<string> {
  const opened = new Set<string>();
  const seen = new Set<string>();
  const ground = (x: number, y: number): boolean => {
    const ch = level.collision[y]?.[x];
    return ch === '.' || (ch === 'x' && opened.has(`${x},${y}`));
  };
  const flood = (): void => {
    seen.clear();
    const q: P[] = [tileOf(start)];
    while (q.length > 0) {
      const c = q.pop()!;
      const k = `${c.x},${c.y}`;
      if (seen.has(k) || !ground(c.x, c.y)) continue;
      seen.add(k);
      q.push({ x: c.x + 1, y: c.y }, { x: c.x - 1, y: c.y }, { x: c.x, y: c.y + 1 }, { x: c.x, y: c.y - 1 });
    }
  };
  flood();
  for (let changed = true; changed;) {
    changed = false;
    for (const pad of level.pads) {
      const t = tileOf(pad);
      if (!pad.opensTiles || !seen.has(`${t.x},${t.y}`)) continue;
      for (const o of pad.opensTiles) {
        const k = `${Math.trunc(o.x)},${Math.trunc(o.y)}`;
        if (!opened.has(k) && level.collision[Math.trunc(o.y)]?.[Math.trunc(o.x)] === 'x') {
          opened.add(k);
          changed = true;
        }
      }
    }
    if (changed) flood();
  }
  return seen;
}

/** Mandatory supply, required amounts and the margin check inputs. */
export function resourceBudget(level: LevelData, reachable: Set<string>): { needed: Record<ResourceType, number>; supply: Record<ResourceType, number> } {
  const needed = { wood: 0, coal: 0, food: 0, scrap: 0 } as Record<ResourceType, number>;
  const supply = { wood: 0, coal: 0, food: 0, scrap: 0 } as Record<ResourceType, number>;
  const add = (bag: ResourceBag): void => {
    for (const r of RESOURCE_TYPES) needed[r] += bag[r] ?? 0;
  };
  for (const p of level.pads) add(p.cost);
  for (const o of level.objectives) {
    if (o.type === 'storage') needed[o.resource] += o.amount;
    if (o.type === 'meals') needed.food += o.count;
  }
  for (const e of level.entities) {
    if (e.kind !== 'resource' || !e.mandatory) continue;
    const t = tileOf(e);
    if (reachable.has(`${t.x},${t.y}`)) supply[e.resource] += e.amount;
  }
  return { needed, supply };
}

/** Wolves need a rope to catch them with, and a den on ground the player can reach. */
function validateWolves(level: LevelData, fail: (code: LevelIssueCode, message: string) => void, reachable: Set<string>): void {
  if (!level.wolves || level.wolves.length === 0) return;
  if (!level.rope) fail('schema', 'wolves need a rope to catch them with');
  const known = new Set([...level.pads.map((p) => p.id), ...level.objectives.map((o) => o.id)]);
  for (const w of level.wolves) {
    const t = tileOf(w);
    if (!reachable.has(`${t.x},${t.y}`)) fail('unreachable', `wolf ${w.id} is out of reach`);
    for (const r of w.requires) if (!known.has(r)) fail('schema', `wolf ${w.id} requires unknown ${r}`);
  }
}

/** Finales start on ground the player can always reach, even with all the thin ice gone. */
function validateFinale(level: LevelData, fail: (code: LevelIssueCode, message: string) => void): void {
  const f = level.finale;
  if (!f) return;
  if (!DEFAULT_BALANCE.finale) return void fail('schema', 'finale needs BalanceConfig.finale');
  const rows = level.collision.map((r) => r.split(''));
  for (const d of level.fragileIce ?? []) if (rows[Math.floor(d.y)]) rows[Math.floor(d.y)]![Math.floor(d.x)] = '~';
  const reach = reachableTiles({ ...level, collision: rows.map((r) => r.join('')) }, level.playerSpawn);
  const need = (name: string, p: P): void => {
    if (!reach.has(`${Math.floor(p.x)},${Math.floor(p.y)}`)) fail('unreachable', `finale ${name} (${p.x}, ${p.y}) is out of reach`);
  };
  if (f.kind === 'wolves') {
    if (!level.rope) fail('schema', 'the wolf finale needs a rope');
    if (f.packs.length === 0 || f.from.length === 0 || f.packs.some((n) => !Number.isInteger(n) || n < 1 || n > 6)) fail('schema', 'the wolf finale needs packs of 1 to 6 and a place to come from');
    f.from.forEach((p) => need('wolves', p));
  } else {
    if (!(f.seconds >= 10 && f.seconds <= 180)) fail('invalid-weather', `finale seconds ${f.seconds} outside 10-180`);
    if (f.kind === 'rescue' && f.people.length === 0) fail('schema', 'the rescue finale needs people');
    f.people.forEach((p) => need('person', p));
    if (f.kind === 'sled') {
      if (!level.sled) fail('schema', 'the sled finale needs a sled');
      if (f.exit.y > level.camp.y - 8) fail('schema', 'the gate must be well above the camp');
      need('gate', f.exit);
    }
  }
}

function validateHazards(level: LevelData, fail: (code: LevelIssueCode, message: string) => void, inBounds: (p: P) => boolean): void {
  const ice = level.fragileIce ?? [];
  const zones = level.avalancheZones ?? [];
  if (ice.length === 0 && zones.length === 0) return;
  const tuning = DEFAULT_BALANCE.hazards;
  if (!tuning) return void fail('schema', 'hazards need BalanceConfig.hazards');
  if (!(tuning.iceCrossingsToBreak >= 2)) fail('schema', 'iceCrossingsToBreak must be at least 2 so ice shows a warning stage');
  if (!(tuning.avalancheWarningSec >= 3)) fail('invalid-weather', 'avalancheWarningSec must be at least 3 s');
  const spawn = tileOf(level.playerSpawn);
  for (const d of ice) {
    if (inBounds(d) && tileOf(d).x === spawn.x && tileOf(d).y === spawn.y) fail('blocked-tile', `ice ${d.id} is on the player spawn tile`);
  }
  // Every mandatory route must exist with all ice broken.
  if (ice.length > 0) {
    const rows = level.collision.map((r) => r.split(''));
    for (const d of ice) if (inBounds(d) && rows[Math.floor(d.y)]?.[Math.floor(d.x)] === '.') rows[Math.floor(d.y)]![Math.floor(d.x)] = '~';
    const broken: LevelData = { ...level, collision: rows.map((r) => r.join('')) };
    const reach = reachableTiles(broken, level.playerSpawn);
    const ok = (p: P): boolean => reach.has(`${Math.floor(p.x)},${Math.floor(p.y)}`);
    if (!ok(level.camp)) fail('unreachable', 'camp is only reachable over fragile ice');
    for (const e of level.entities) if (e.kind !== 'clue' && e.mandatory && !ok(e)) fail('unreachable', `mandatory ${e.kind} ${e.id} is only reachable over fragile ice`);
    for (const pad of level.pads) if (!ok(pad)) fail('unreachable', `pad ${pad.id} is only reachable over fragile ice`);
  }
  const slowSpeed = DEFAULT_BALANCE.player.moveSpeed * DEFAULT_BALANCE.player.deepSnowSpeedFactor;
  for (const z of zones) {
    const rectOk = [z.x, z.y, z.width, z.height].every((n) => Number.isInteger(n)) && z.width > 0 && z.height > 0 && z.x >= 0 && z.y >= 0 && z.x + z.width <= level.width && z.y + z.height <= level.height;
    if (!rectOk) {
      fail('out-of-bounds', `avalanche zone ${z.id} must be a whole-tile rectangle inside the map`);
      continue;
    }
    const inside = (p: P): boolean => p.x >= z.x && p.x < z.x + z.width && p.y >= z.y && p.y < z.y + z.height;
    const placed: [string, P][] = [
      ['playerSpawn', level.playerSpawn],
      ['camp', level.camp],
      ...level.entities.filter((e) => e.kind !== 'clue').map((e): [string, P] => [e.id, e]),
      ...level.pads.map((e): [string, P] => [e.id, e]),
      ...(level.heaters ?? []).map((e): [string, P] => [e.id, e]),
      ...(level.portableHeaters ?? []).map((e): [string, P] => [e.id, e]),
    ];
    for (const [name, p] of placed) if (inside(p)) fail('blocked-tile', `${name} is inside avalanche zone ${z.id}`);
    // Avoidance: from the worst tile (the centre) the player must be able to walk out, even through deep snow, before it falls.
    const escapeSec = Math.min(z.width, z.height) / 2 / slowSpeed;
    if (escapeSec > tuning.avalancheWarningSec - 1) fail('invalid-weather', `avalanche zone ${z.id} is too wide to leave during the ${tuning.avalancheWarningSec} s warning`);
  }
}

export function validateLevel(level: LevelData, options: ValidateOptions = {}): LevelIssue[] {
  const issues: LevelIssue[] = [];
  const fail = (code: LevelIssueCode, message: string): void => void issues.push({ code, message });
  if (level.biome !== undefined && !BIOMES.some((b) => b.id === level.biome)) fail('unknown-key', `unknown biome ${level.biome}`);
  const margin = options.safetyMargin ?? DEFAULT_BALANCE.safetyMargin;
  const strings = options.strings ?? STRINGS_EN;

  if (level.schemaVersion !== LEVEL_SCHEMA_VERSION) fail('schema', `schemaVersion ${level.schemaVersion} != ${LEVEL_SCHEMA_VERSION}`);

  // Dimensions and characters.
  let gridOk = level.collision.length === level.height && level.snow.length === level.height;
  for (const r of level.collision) if (!new RegExp(`^[.#~x]{${level.width}}$`).test(r)) gridOk = false;
  for (const r of level.snow) if (!new RegExp(`^[0-3]{${level.width}}$`).test(r)) gridOk = false;
  if (!gridOk) {
    fail('dimensions', 'collision/snow rows do not match width x height or use illegal characters');
    return issues; // later checks index the grid
  }
  const cb = level.cameraBounds;
  if (cb.x < 0 || cb.y < 0 || cb.x + cb.width > level.width || cb.y + cb.height > level.height) fail('out-of-bounds', 'cameraBounds outside the map');

  // Duplicate ids across every id namespace.
  const heaters = level.heaters ?? [];
  const idList = [
    ...level.entities.map((e) => e.id),
    ...level.pads.map((p) => p.id),
    ...level.objectives.map((o) => o.id),
    ...level.tutorials.map((t) => t.id),
    ...heaters.map((h) => h.id),
    ...(level.sled ? [level.sled.id] : []),
    ...(level.portableHeaters ?? []).map((h) => h.id),
    ...(level.fragileIce ?? []).map((h) => h.id),
    ...(level.avalancheZones ?? []).map((h) => h.id),
  ];
  const seenIds = new Set<string>();
  for (const id of idList) {
    if (seenIds.has(id)) fail('duplicate-id', `duplicate id ${id}`);
    seenIds.add(id);
  }

  // Bounds.
  const inBounds = (p: P): boolean => Number.isFinite(p.x) && Number.isFinite(p.y) && p.x >= 0 && p.y >= 0 && p.x < level.width && p.y < level.height;
  const points: [string, P][] = [
    ['playerSpawn', level.playerSpawn],
    ['camp', level.camp],
    ...level.entities.map((e): [string, P] => [e.id, e]),
    ...level.pads.map((p): [string, P] => [p.id, p]),
    ...heaters.map((h): [string, P] => [h.id, h]),
    ...(level.sled ? [[level.sled.id, level.sled] as [string, P]] : []),
    ...(level.rope ? [['rope post', level.rope] as [string, P]] : []),
    ...(level.portableHeaters ?? []).map((h): [string, P] => [h.id, h]),
    ...(level.fragileIce ?? []).map((h): [string, P] => [h.id, h]),
    ...level.weather.driftTiles.map((p, i): [string, P] => [`driftTiles[${i}]`, p]),
    ...level.pads.flatMap((p) => (p.opensTiles ?? []).map((o, i): [string, P] => [`${p.id}.opensTiles[${i}]`, o])),
    ...level.tutorials.flatMap((t): [string, P][] => (t.anchor ? [[`${t.id}.anchor`, t.anchor]] : [])),
  ];
  for (const [name, p] of points) if (!inBounds(p)) fail('out-of-bounds', `${name} at (${p.x}, ${p.y}) is outside the map`);

  // Placement on walkable ground (or on an opened tile for opensTiles, which must be 'x').
  const ch = (p: P): string => level.collision[Math.floor(p.y)]?.[Math.floor(p.x)] ?? '#';
  for (const [name, p] of points) {
    if (!inBounds(p) || name.includes('.anchor') || name.startsWith('driftTiles')) continue;
    if (name.includes('.opensTiles')) {
      if (ch(p) !== 'x') fail('blocked-tile', `${name} must target a blocked 'x' tile`);
    } else if (ch(p) !== '.') fail('blocked-tile', `${name} is not on walkable ground`);
  }
  level.weather.driftTiles.forEach((p, i) => {
    const c = ch(p);
    if (inBounds(p) && c !== '.' && c !== 'x') fail('blocked-tile', `driftTiles[${i}] is not on ground`);
  });
  for (const e of level.entities) if (e.kind === 'clue' && !CLUES.has(e.clue)) fail('unknown-key', `${e.id}: unknown clue kind ${e.clue}`);

  // Reachability from spawn (pads that open tiles extend the walkable set).
  const reach = reachableTiles(level, level.playerSpawn);
  const reachable = (p: P): boolean => {
    const t = tileOf(p);
    return reach.has(`${t.x},${t.y}`);
  };
  if (!reachable(level.camp)) fail('unreachable', 'camp is not reachable from spawn');
  for (const e of level.entities) {
    if (e.kind === 'clue' || !e.mandatory) continue;
    if (!reachable(e)) fail('unreachable', `mandatory ${e.kind} ${e.id} is unreachable from spawn`);
  }
  for (const p of level.pads) if (!reachable(p)) fail('unreachable', `pad ${p.id} is unreachable from spawn`);
  for (const h of heaters) if (inBounds(h) && !reachable(h)) fail('unreachable', `heater ${h.id} is unreachable from spawn`);
  // P1 optional sled: must be reachable, but nothing mandatory may depend on it (it has no id in
  // any requires list, which the dependency check below reports as unknown).
  if (level.sled && inBounds(level.sled) && !reachable(level.sled)) fail('unreachable', `sled ${level.sled.id} is unreachable from spawn`);

  // P2 portable heaters (FR-16): optional pickups must be reachable and carry sane fuel.
  for (const h of level.portableHeaters ?? []) {
    if (inBounds(h) && !reachable(h)) fail('unreachable', `portable heater ${h.id} is unreachable from spawn`);
    if (h.fuel !== undefined && !(Number.isFinite(h.fuel) && h.fuel > 0)) fail('out-of-bounds', `portable heater ${h.id} fuel must be positive`);
  }

  // P2 hazards (FR-17): ice sits on ground and is never required for mandatory routes; avalanche zones
  // stay clear of everything the level places, and the warning must leave time to walk out.
  validateHazards(level, fail, inBounds);
  validateWolves(level, fail, reach);
  validateFinale(level, fail);

  // Dependencies: pads, objectives, survivor signals, weather and completion references.
  const padIds = new Set(level.pads.map((p) => p.id));
  const objIds = new Set(level.objectives.map((o) => o.id));
  const known = (id: string): boolean => padIds.has(id) || objIds.has(id);
  const edges = new Map<string, readonly string[]>();
  for (const p of level.pads) {
    edges.set(p.id, p.requires);
    for (const r of p.requires) if (!known(r)) fail('missing-dependency', `pad ${p.id} requires unknown ${r}`);
  }
  for (const o of level.objectives) {
    edges.set(o.id, o.prerequisites);
    for (const r of o.prerequisites) if (!known(r)) fail('missing-dependency', `objective ${o.id} requires unknown ${r}`);
    if (o.type === 'building' && !level.pads.some((p) => p.building === o.building && p.level === o.level)) {
      fail('missing-dependency', `objective ${o.id} needs a ${o.building} level ${o.level} pad that does not exist`);
    }
  }
  for (const h of heaters) {
    edges.set(h.id, h.requires);
    for (const r of h.requires) if (!known(r)) fail('missing-dependency', `heater ${h.id} requires unknown ${r}`);
  }
  if (level.sled) {
    for (const r of level.sled.requires ?? []) if (!known(r)) fail('missing-dependency', `sled ${level.sled.id} requires unknown ${r}`);
  }
  for (const h of level.portableHeaters ?? []) {
    for (const r of h.requires ?? []) if (!known(r)) fail('missing-dependency', `portable heater ${h.id} requires unknown ${r}`);
  }
  for (const e of level.entities) {
    if (e.kind === 'survivor' && e.signalAfter !== undefined && !known(e.signalAfter)) fail('missing-dependency', `survivor ${e.id} signalAfter unknown ${e.signalAfter}`);
  }
  for (const id of [...level.completionObjectives, ...level.weather.forecastAfterObjectives]) {
    if (!objIds.has(id)) fail('missing-dependency', `weather/completion references unknown objective ${id}`);
  }
  // A pad's building level n needs level n-1 to exist as a pad (no skipped levels).
  for (const p of level.pads) {
    if (p.level > 1 && !level.pads.some((q) => q.building === p.building && q.level === p.level - 1)) {
      fail('missing-dependency', `pad ${p.id} has no level ${p.level - 1} predecessor pad`);
    }
  }
  // Cycles (DFS with colouring).
  const colour = new Map<string, 1 | 2>();
  const visit = (id: string, path: string[]): void => {
    if (colour.get(id) === 2) return;
    if (colour.get(id) === 1) {
      fail('cycle', `dependency cycle: ${[...path.slice(path.indexOf(id)), id].join(' -> ')}`);
      return;
    }
    colour.set(id, 1);
    for (const n of edges.get(id) ?? []) if (known(n)) visit(n, [...path, id]);
    colour.set(id, 2);
  };
  for (const id of edges.keys()) visit(id, []);

  // Counts that objectives rely on.
  const mandatorySurvivors = level.entities.filter((e) => e.kind === 'survivor' && e.mandatory).length;
  for (const o of level.objectives) {
    if (o.type === 'rescue' && o.count > mandatorySurvivors) fail('resource-margin', `objective ${o.id} needs ${o.count} rescues but only ${mandatorySurvivors} mandatory survivors exist`);
  }

  // Mandatory resources with the safety margin.
  const { needed, supply } = resourceBudget(level, reach);
  for (const r of RESOURCE_TYPES) {
    if (supply[r] < needed[r] * (1 + margin) - 1e-9) {
      fail('resource-margin', `${r}: mandatory supply ${supply[r]} < needed ${needed[r]} + ${Math.round(margin * 100)}% margin`);
    }
  }

  // Weather timeline.
  const w = level.weather;
  if (!(w.forecastSec > 0)) fail('invalid-weather', 'forecastSec must be positive');
  if (w.blizzardSec < 30 || w.blizzardSec > 60) fail('invalid-weather', `blizzardSec ${w.blizzardSec} outside 30-60`);

  // Localisation and tutorial keys.
  const keyed: [string, string][] = [
    [`${level.id}.nameKey`, level.nameKey],
    ...level.objectives.map((o): [string, string] => [`${o.id}.labelKey`, o.labelKey]),
    ...level.tutorials.map((t): [string, string] => [`${t.id}.textKey`, t.textKey]),
  ];
  for (const [where, key] of keyed) if (!(key in strings)) fail('unknown-key', `${where}: unknown localisation key ${key}`);
  for (const t of level.tutorials) {
    if (t.showOn !== undefined && !EVENT_TYPES.has(t.showOn)) fail('unknown-key', `${t.id}: unknown event ${t.showOn}`);
    for (const r of t.requires ?? []) if (![...level.pads, ...level.objectives].some((q) => q.id === r)) fail('missing-dependency', `${t.id}: unknown requirement ${r}`);
    if (!EVENT_TYPES.has(t.completeOn)) fail('unknown-key', `${t.id}: unknown event ${t.completeOn}`);
  }
  return issues;
}
