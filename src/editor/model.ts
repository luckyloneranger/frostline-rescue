// OWNER: level-editor (P2 stage B, P2-1)
// Level editor model: pure, immutable, command-based editing of the existing LevelData schema with
// bounded undo/redo and live validation through the shipped validator. No randomness, no clock,
// no DOM. Every command result is re-checked by the strict structural parser in ./io.
import {
  BUILDING_TYPES,
  LEVEL_SCHEMA_VERSION,
  type BuildingType,
  type CollisionChar,
  type LevelData,
  type LevelEntityDef,
  type ObjectiveDef,
  type ResourceBag,
  type ResourceType,
  type SnowDepth,
  type TileCoord,
  type WeatherTimelineDef,
} from '../contracts';
import { BIOMES } from '../content/biomes';
import { validateLevel, type LevelIssueCode } from '../content/validate-level';
import { STRINGS_EN } from '../ui/strings';
import { checkLevel } from './io';
import { EDITOR_LIMITS } from './limits';

/** Reserved ids for the two singleton points. */
export const PLAYER_SPAWN_ID = 'playerSpawn';
export const CAMP_ID = 'camp';
/** Localisation keys starting with this prefix are user-authored text the UI shows literally. */
export const CUSTOM_KEY_PREFIX = 'custom.';

export type EditorObjectKind =
  | 'playerSpawn' | 'camp' | 'resource' | 'survivor' | 'clue' | 'pad' | 'heater' | 'portableHeater' | 'sled' | 'fragileIce' | 'avalancheZone' | 'objective';

type DistOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
/** Objective fields without the id; labelKey and prerequisites default when omitted. */
export type ObjectiveInput = DistOmit<ObjectiveDef, 'id' | 'labelKey' | 'prerequisites'> & { readonly labelKey?: string; readonly prerequisites?: readonly string[] };

export type EditorCommand =
  | { readonly type: 'resize'; readonly width: number; readonly height: number }
  | { readonly type: 'paintCollision'; readonly tiles: readonly TileCoord[]; readonly char: CollisionChar }
  | { readonly type: 'paintSnow'; readonly tiles: readonly TileCoord[]; readonly depth: SnowDepth }
  | { readonly type: 'fillSnow'; readonly depth: SnowDepth }
  | { readonly type: 'setBiome'; readonly biome: string | undefined }
  | { readonly type: 'setMeta'; readonly id?: string; readonly nameKey?: string; readonly rngSeed?: number }
  | { readonly type: 'setPlayerSpawn'; readonly tile: TileCoord }
  | { readonly type: 'setCamp'; readonly tile: TileCoord }
  | { readonly type: 'addResource'; readonly tile: TileCoord; readonly resource: ResourceType; readonly amount: number; readonly mandatory?: boolean }
  | { readonly type: 'addSurvivor'; readonly tile: TileCoord; readonly condition?: number; readonly mandatory?: boolean; readonly signalAfter?: string }
  | { readonly type: 'addClue'; readonly tile: TileCoord; readonly clue: Extract<LevelEntityDef, { kind: 'clue' }>['clue'] }
  | { readonly type: 'addPad'; readonly tile: TileCoord; readonly building: BuildingType; readonly level?: number; readonly cost?: ResourceBag; readonly requires?: readonly string[]; readonly opensTiles?: readonly TileCoord[] }
  | { readonly type: 'addHeater'; readonly tile: TileCoord; readonly requires?: readonly string[] }
  | { readonly type: 'addPortableHeater'; readonly tile: TileCoord; readonly requires?: readonly string[]; readonly fuel?: number }
  | { readonly type: 'setSled'; readonly tile: TileCoord; readonly requires?: readonly string[] }
  | { readonly type: 'addFragileIce'; readonly tile: TileCoord }
  | { readonly type: 'addAvalancheZone'; readonly tile: TileCoord; readonly width: number; readonly height: number }
  | { readonly type: 'addObjective'; readonly objective: ObjectiveInput }
  | { readonly type: 'setCompletionObjectives'; readonly ids: readonly string[] }
  | { readonly type: 'setWeather'; readonly patch: Partial<Omit<WeatherTimelineDef, 'driftTiles'>> }
  | { readonly type: 'paintDrift'; readonly tiles: readonly TileCoord[]; readonly on: boolean }
  /** Moves any placed object (or playerSpawn / camp) to a tile; zones and ice use the tile corner, others the centre. */
  | { readonly type: 'move'; readonly id: string; readonly tile: TileCoord }
  /** Removes an object and strips its id from every requires / prerequisites / completion / forecast list. */
  | { readonly type: 'remove'; readonly id: string }
  /** Shallow field update of one object. `id`, `kind` and `type` cannot change. Checked by the strict schema. */
  | { readonly type: 'update'; readonly id: string; readonly patch: Readonly<Record<string, unknown>> };

export type EditorErrorCode = 'invalid-command' | 'unknown-id' | 'cannot-remove' | 'out-of-bounds' | 'limit' | 'unknown-biome';

export interface EditorError {
  readonly code: EditorErrorCode;
  /** i18n key: `editor.error.<code>`. */
  readonly key: string;
  readonly detail: string;
}

export type CommandResult =
  | { readonly ok: true; readonly changed: boolean; readonly createdId?: string }
  | { readonly ok: false; readonly error: EditorError };

export interface EditorState {
  readonly level: LevelData;
  readonly past: readonly LevelData[];
  readonly future: readonly LevelData[];
  readonly historyLimit: number;
}

export interface EditorIssue {
  readonly code: LevelIssueCode;
  /** i18n key: `editor.issue.<code>`. */
  readonly key: string;
  /** Object id the issue points at, when the validator names one (for selection / highlighting). */
  readonly target?: string;
  readonly params: { readonly detail: string; readonly target?: string };
}

export interface BlankLevelOptions {
  readonly width?: number;
  readonly height?: number;
  readonly id?: string;
  readonly nameKey?: string;
  readonly rngSeed?: number;
}

const err = (code: EditorErrorCode, detail: string): CommandResult => ({ ok: false, error: { code, key: `editor.error.${code}`, detail } });
const centre = (t: TileCoord): { x: number; y: number } => ({ x: Math.floor(t.x) + 0.5, y: Math.floor(t.y) + 0.5 });
const corner = (t: TileCoord): { x: number; y: number } => ({ x: Math.floor(t.x), y: Math.floor(t.y) });
const inGrid = (l: LevelData, t: TileCoord): boolean => Number.isInteger(t.x) && Number.isInteger(t.y) && t.x >= 0 && t.y >= 0 && t.x < l.width && t.y < l.height;

/** A minimal valid level: open ground, shallow snow, spawn beside the camp, a mild 30 s blizzard. */
export function createBlankLevel(opts: BlankLevelOptions = {}): LevelData {
  const width = clampInt(opts.width ?? 12, EDITOR_LIMITS.minWidth, EDITOR_LIMITS.maxWidth);
  const height = clampInt(opts.height ?? 16, EDITOR_LIMITS.minHeight, Math.min(EDITOR_LIMITS.maxHeight, Math.floor(EDITOR_LIMITS.maxCells / width)));
  const cx = Math.floor(width / 2);
  const cy = height - 3;
  return {
    schemaVersion: LEVEL_SCHEMA_VERSION,
    id: opts.id ?? 'custom-level',
    nameKey: opts.nameKey ?? `${CUSTOM_KEY_PREFIX}level.name`,
    width,
    height,
    collision: Array.from({ length: height }, () => '.'.repeat(width)),
    snow: Array.from({ length: height }, () => '1'.repeat(width)),
    playerSpawn: { x: cx + 0.5, y: cy + 1.5 },
    camp: { x: cx + 0.5, y: cy + 0.5 },
    entities: [],
    pads: [],
    objectives: [],
    completionObjectives: [],
    weather: { forecastAfterObjectives: [], forecastSec: 60, blizzardSec: 30, severity: 'mild', driftTiles: [] },
    tutorials: [],
    cameraBounds: { x: 0, y: 0, width, height },
    rngSeed: opts.rngSeed ?? 1,
  };
}

function clampInt(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.floor(Number.isFinite(n) ? n : min)));
}

export function createEditor(level: LevelData = createBlankLevel(), historyLimit: number = EDITOR_LIMITS.defaultHistoryLimit): EditorState {
  return { level, past: [], future: [], historyLimit: Math.max(1, Math.floor(historyLimit)) };
}

/** Every id the level uses, including the reserved singleton ids. */
export function allIds(level: LevelData): Set<string> {
  return new Set([
    PLAYER_SPAWN_ID, CAMP_ID,
    ...level.entities.map((e) => e.id), ...level.pads.map((p) => p.id), ...level.objectives.map((o) => o.id), ...level.tutorials.map((t) => t.id),
    ...(level.heaters ?? []).map((h) => h.id), ...(level.sled ? [level.sled.id] : []), ...(level.portableHeaters ?? []).map((h) => h.id),
    ...(level.fragileIce ?? []).map((h) => h.id), ...(level.avalancheZones ?? []).map((h) => h.id),
  ]);
}

/** Deterministic id: `<prefix>-<n>` with the lowest n >= 1 not already used. */
export function nextId(level: LevelData, prefix: string): string {
  const used = allIds(level);
  for (let n = 1; ; n++) if (!used.has(`${prefix}-${n}`)) return `${prefix}-${n}`;
}

/** Kind of the object with this id, or null. */
export function kindOf(level: LevelData, id: string): EditorObjectKind | null {
  if (id === PLAYER_SPAWN_ID) return 'playerSpawn';
  if (id === CAMP_ID) return 'camp';
  const e = level.entities.find((x) => x.id === id);
  if (e) return e.kind;
  if (level.pads.some((x) => x.id === id)) return 'pad';
  if (level.objectives.some((x) => x.id === id)) return 'objective';
  if ((level.heaters ?? []).some((x) => x.id === id)) return 'heater';
  if ((level.portableHeaters ?? []).some((x) => x.id === id)) return 'portableHeater';
  if (level.sled?.id === id) return 'sled';
  if ((level.fragileIce ?? []).some((x) => x.id === id)) return 'fragileIce';
  if ((level.avalancheZones ?? []).some((x) => x.id === id)) return 'avalancheZone';
  return null;
}

/** Ids of objects whose tile is `tile` (zones match any covered tile). Order: spawn, camp, then schema order. */
export function objectsAt(level: LevelData, tile: TileCoord): string[] {
  const on = (p: { x: number; y: number }): boolean => Math.floor(p.x) === tile.x && Math.floor(p.y) === tile.y;
  const out: string[] = [];
  if (on(level.playerSpawn)) out.push(PLAYER_SPAWN_ID);
  if (on(level.camp)) out.push(CAMP_ID);
  for (const list of [level.entities, level.pads, level.heaters ?? [], level.portableHeaters ?? [], level.sled ? [level.sled] : [], level.fragileIce ?? []]) {
    for (const o of list) if (on(o)) out.push(o.id);
  }
  for (const z of level.avalancheZones ?? []) if (tile.x >= z.x && tile.x < z.x + z.width && tile.y >= z.y && tile.y < z.y + z.height) out.push(z.id);
  return out;
}

const DEFAULT_LABEL: Partial<Record<ObjectiveDef['type'], string>> = { 'survive-blizzard': 'obj.survive' };

function paintRows(rows: readonly string[], tiles: readonly TileCoord[], ch: string, level: LevelData): readonly string[] {
  const grid = rows.map((r) => r.split(''));
  let changed = false;
  for (const t of tiles) {
    if (!inGrid(level, t)) continue;
    const row = grid[t.y]!;
    if (row[t.x] !== ch) {
      row[t.x] = ch;
      changed = true;
    }
  }
  return changed ? grid.map((r) => r.join('')) : rows;
}

function stripRef(list: readonly string[], id: string): readonly string[] {
  return list.includes(id) ? list.filter((x) => x !== id) : list;
}

function removeId(level: LevelData, id: string): LevelData {
  const s = (l: readonly string[]): readonly string[] => stripRef(l, id);
  const opt = <T>(list: readonly T[] | undefined, f: (x: T) => T | null): readonly T[] | undefined => {
    if (!list) return undefined;
    const next = list.map(f).filter((x): x is T => x !== null);
    return next;
  };
  const out: { -readonly [K in keyof LevelData]: LevelData[K] } = {
    ...level,
    entities: level.entities.filter((e) => e.id !== id).map((e) => (e.kind === 'survivor' && e.signalAfter === id ? (({ signalAfter: _drop, ...rest }) => rest)(e) : e)),
    pads: level.pads.filter((p) => p.id !== id).map((p) => ({ ...p, requires: s(p.requires) })),
    objectives: level.objectives.filter((o) => o.id !== id).map((o) => ({ ...o, prerequisites: s(o.prerequisites) })),
    completionObjectives: s(level.completionObjectives),
    weather: { ...level.weather, forecastAfterObjectives: s(level.weather.forecastAfterObjectives) },
    tutorials: level.tutorials.filter((t) => t.id !== id),
  };
  const heaters = opt(level.heaters, (h) => (h.id === id ? null : { ...h, requires: s(h.requires) }));
  if (heaters) out.heaters = heaters;
  const ph = opt(level.portableHeaters, (h) => (h.id === id ? null : h.requires ? { ...h, requires: s(h.requires) } : h));
  if (ph) out.portableHeaters = ph;
  const ice = opt(level.fragileIce, (h) => (h.id === id ? null : h));
  if (ice) out.fragileIce = ice;
  const zones = opt(level.avalancheZones, (h) => (h.id === id ? null : h));
  if (zones) out.avalancheZones = zones;
  if (level.sled) {
    if (level.sled.id === id) delete out.sled;
    else if (level.sled.requires) out.sled = { ...level.sled, requires: s(level.sled.requires) };
  }
  return out;
}

const LOCKED_PATCH_KEYS = new Set(['id', 'kind', 'type', '__proto__', 'constructor', 'prototype']);

function patchList<T extends { readonly id: string }>(list: readonly T[] | undefined, id: string, patch: Readonly<Record<string, unknown>>): readonly T[] | undefined {
  if (!list) return undefined;
  return list.map((o) => {
    if (o.id !== id) return o;
    const next: Record<string, unknown> = { ...o };
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) delete next[k];
      else next[k] = v;
    }
    return next as unknown as T;
  });
}

/** Applies one command to a level. Pure. Returns the new level (same reference when nothing changed). */
export function applyToLevel(level: LevelData, cmd: EditorCommand): { level: LevelData; result: CommandResult } {
  const unchanged = { level, result: { ok: true, changed: false } as CommandResult };
  const fresh = (l: LevelData, createdId?: string): { level: LevelData; result: CommandResult } => {
    const checked = checkLevel(l);
    if (!checked.ok) return { level, result: err(checked.error.code === 'too-many-objects' || checked.error.code === 'too-many-cells' ? 'limit' : 'invalid-command', `${checked.error.path}: ${checked.error.detail}`) };
    return { level: l, result: createdId === undefined ? { ok: true, changed: true } : { ok: true, changed: true, createdId } };
  };
  const placeCheck = (t: TileCoord): CommandResult | null => (inGrid(level, t) ? null : err('out-of-bounds', `tile (${t.x}, ${t.y}) is outside the map`));
  const reject = (r: CommandResult): { level: LevelData; result: CommandResult } => ({ level, result: r });

  switch (cmd.type) {
    case 'resize': {
      const w = cmd.width, h = cmd.height;
      if (!Number.isInteger(w) || !Number.isInteger(h) || w < EDITOR_LIMITS.minWidth || h < EDITOR_LIMITS.minHeight || w > EDITOR_LIMITS.maxWidth || h > EDITOR_LIMITS.maxHeight || w * h > EDITOR_LIMITS.maxCells) {
        return reject(err('limit', `size ${w}x${h} outside ${EDITOR_LIMITS.minWidth}..${EDITOR_LIMITS.maxWidth} x ${EDITOR_LIMITS.minHeight}..${EDITOR_LIMITS.maxHeight}, max ${EDITOR_LIMITS.maxCells} cells`));
      }
      if (w === level.width && h === level.height) return unchanged;
      const fit = (rows: readonly string[], fill: string): string[] =>
        Array.from({ length: h }, (_, y) => (rows[y] ?? '').slice(0, w).padEnd(w, fill));
      return fresh({ ...level, width: w, height: h, collision: fit(level.collision, '.'), snow: fit(level.snow, '0'), cameraBounds: { x: 0, y: 0, width: w, height: h } });
    }
    case 'paintCollision': {
      if (!['.', '#', '~', 'x'].includes(cmd.char)) return reject(err('invalid-command', `bad collision char ${String(cmd.char)}`));
      const collision = paintRows(level.collision, cmd.tiles, cmd.char, level);
      return collision === level.collision ? unchanged : fresh({ ...level, collision });
    }
    case 'paintSnow': {
      if (![0, 1, 2, 3].includes(cmd.depth)) return reject(err('invalid-command', `bad snow depth ${String(cmd.depth)}`));
      const snow = paintRows(level.snow, cmd.tiles, String(cmd.depth), level);
      return snow === level.snow ? unchanged : fresh({ ...level, snow });
    }
    case 'fillSnow': {
      if (![0, 1, 2, 3].includes(cmd.depth)) return reject(err('invalid-command', `bad snow depth ${String(cmd.depth)}`));
      const snow = level.snow.map(() => String(cmd.depth).repeat(level.width));
      return snow.every((r, i) => r === level.snow[i]) ? unchanged : fresh({ ...level, snow });
    }
    case 'setBiome': {
      if (cmd.biome === level.biome) return unchanged;
      if (cmd.biome === undefined) {
        const { biome: _b, ...rest } = level;
        return fresh(rest);
      }
      if (!BIOMES.some((b) => b.id === cmd.biome)) return reject(err('unknown-biome', `unknown biome ${cmd.biome}`));
      return fresh({ ...level, biome: cmd.biome });
    }
    case 'setMeta': {
      const next = { ...level, ...(cmd.id !== undefined ? { id: cmd.id } : {}), ...(cmd.nameKey !== undefined ? { nameKey: cmd.nameKey } : {}), ...(cmd.rngSeed !== undefined ? { rngSeed: cmd.rngSeed } : {}) };
      return next.id === level.id && next.nameKey === level.nameKey && next.rngSeed === level.rngSeed ? unchanged : fresh(next);
    }
    case 'setPlayerSpawn':
    case 'setCamp': {
      const bad = placeCheck(cmd.tile);
      if (bad) return reject(bad);
      const key = cmd.type === 'setCamp' ? 'camp' : 'playerSpawn';
      const p = centre(cmd.tile);
      if (level[key].x === p.x && level[key].y === p.y) return unchanged;
      return fresh({ ...level, [key]: p });
    }
    case 'addResource': {
      const bad = placeCheck(cmd.tile);
      if (bad) return reject(bad);
      const id = nextId(level, cmd.resource);
      return fresh({ ...level, entities: [...level.entities, { kind: 'resource', id, ...centre(cmd.tile), resource: cmd.resource, amount: cmd.amount, mandatory: cmd.mandatory ?? true }] }, id);
    }
    case 'addSurvivor': {
      const bad = placeCheck(cmd.tile);
      if (bad) return reject(bad);
      const id = nextId(level, 'survivor');
      const s: LevelEntityDef = { kind: 'survivor', id, ...centre(cmd.tile), condition: cmd.condition ?? 40, mandatory: cmd.mandatory ?? true, ...(cmd.signalAfter !== undefined ? { signalAfter: cmd.signalAfter } : {}) };
      return fresh({ ...level, entities: [...level.entities, s] }, id);
    }
    case 'addClue': {
      const bad = placeCheck(cmd.tile);
      if (bad) return reject(bad);
      const id = nextId(level, 'clue');
      return fresh({ ...level, entities: [...level.entities, { kind: 'clue', id, ...centre(cmd.tile), clue: cmd.clue }] }, id);
    }
    case 'addPad': {
      const bad = placeCheck(cmd.tile);
      if (bad) return reject(bad);
      if (!BUILDING_TYPES.includes(cmd.building)) return reject(err('invalid-command', `bad building ${String(cmd.building)}`));
      const lvl = cmd.level ?? 1;
      const id = nextId(level, `pad-${cmd.building}`);
      return fresh({
        ...level,
        pads: [...level.pads, {
          id, building: cmd.building, level: lvl, ...centre(cmd.tile), cost: { ...(cmd.cost ?? {}) }, requires: [...(cmd.requires ?? [])],
          ...(cmd.opensTiles ? { opensTiles: cmd.opensTiles.map(corner) } : {}),
        }],
      }, id);
    }
    case 'addHeater': {
      const bad = placeCheck(cmd.tile);
      if (bad) return reject(bad);
      const id = nextId(level, 'heater');
      return fresh({ ...level, heaters: [...(level.heaters ?? []), { id, ...centre(cmd.tile), requires: [...(cmd.requires ?? [])] }] }, id);
    }
    case 'addPortableHeater': {
      const bad = placeCheck(cmd.tile);
      if (bad) return reject(bad);
      const id = nextId(level, 'portable-heater');
      return fresh({
        ...level,
        portableHeaters: [...(level.portableHeaters ?? []), { id, ...centre(cmd.tile), ...(cmd.requires ? { requires: [...cmd.requires] } : {}), ...(cmd.fuel !== undefined ? { fuel: cmd.fuel } : {}) }],
      }, id);
    }
    case 'setSled': {
      const bad = placeCheck(cmd.tile);
      if (bad) return reject(bad);
      const id = level.sled?.id ?? nextId(level, 'sled');
      return fresh({ ...level, sled: { id, ...centre(cmd.tile), ...(cmd.requires ? { requires: [...cmd.requires] } : {}) } }, id);
    }
    case 'addFragileIce': {
      const bad = placeCheck(cmd.tile);
      if (bad) return reject(bad);
      const c = corner(cmd.tile);
      if ((level.fragileIce ?? []).some((d) => Math.floor(d.x) === c.x && Math.floor(d.y) === c.y)) return unchanged;
      const id = nextId(level, 'ice');
      return fresh({ ...level, fragileIce: [...(level.fragileIce ?? []), { id, ...c }] }, id);
    }
    case 'addAvalancheZone': {
      const bad = placeCheck(cmd.tile);
      if (bad) return reject(bad);
      if (!Number.isInteger(cmd.width) || !Number.isInteger(cmd.height) || cmd.width < 1 || cmd.height < 1) return reject(err('invalid-command', 'zone size must be whole tiles'));
      const id = nextId(level, 'avalanche');
      return fresh({ ...level, avalancheZones: [...(level.avalancheZones ?? []), { id, ...corner(cmd.tile), width: cmd.width, height: cmd.height }] }, id);
    }
    case 'addObjective': {
      const id = nextId(level, 'obj');
      const { labelKey, prerequisites, ...rest } = cmd.objective;
      const o = { ...rest, id, prerequisites: [...(prerequisites ?? [])], labelKey: labelKey ?? DEFAULT_LABEL[rest.type] ?? `${CUSTOM_KEY_PREFIX}${id}` } as ObjectiveDef;
      return fresh({ ...level, objectives: [...level.objectives, o] }, id);
    }
    case 'setCompletionObjectives': {
      const ids = [...new Set(cmd.ids)];
      if (ids.length === level.completionObjectives.length && ids.every((x, i) => x === level.completionObjectives[i])) return unchanged;
      return fresh({ ...level, completionObjectives: ids });
    }
    case 'setWeather': {
      const next: Record<string, unknown> = { ...level.weather };
      for (const [k, v] of Object.entries(cmd.patch)) {
        if (k === 'driftTiles' || LOCKED_PATCH_KEYS.has(k)) return reject(err('invalid-command', `cannot set weather.${k}`));
        if (v === undefined) delete next[k];
        else next[k] = Array.isArray(v) ? [...v] : v;
      }
      return fresh({ ...level, weather: next as unknown as WeatherTimelineDef });
    }
    case 'paintDrift': {
      const key = (t: { x: number; y: number }): string => `${Math.floor(t.x)},${Math.floor(t.y)}`;
      const cur = new Map(level.weather.driftTiles.map((t) => [key(t), t]));
      let changed = false;
      for (const t of cmd.tiles) {
        if (!inGrid(level, t)) continue;
        const k = key(t);
        if (cmd.on && !cur.has(k)) {
          cur.set(k, corner(t));
          changed = true;
        } else if (!cmd.on && cur.delete(k)) changed = true;
      }
      return changed ? fresh({ ...level, weather: { ...level.weather, driftTiles: [...cur.values()] } }) : unchanged;
    }
    case 'move': {
      const bad = placeCheck(cmd.tile);
      if (bad) return reject(bad);
      const kind = kindOf(level, cmd.id);
      if (kind === null) return reject(err('unknown-id', `no object ${cmd.id}`));
      if (kind === 'objective') return reject(err('invalid-command', `objective ${cmd.id} has no position`));
      if (kind === 'playerSpawn') return applyToLevel(level, { type: 'setPlayerSpawn', tile: cmd.tile });
      if (kind === 'camp') return applyToLevel(level, { type: 'setCamp', tile: cmd.tile });
      const p = kind === 'fragileIce' || kind === 'avalancheZone' ? corner(cmd.tile) : centre(cmd.tile);
      const moved = applyToLevel(level, { type: 'update', id: cmd.id, patch: p });
      return moved;
    }
    case 'remove': {
      const kind = kindOf(level, cmd.id);
      if (kind === null) return reject(err('unknown-id', `no object ${cmd.id}`));
      if (kind === 'playerSpawn' || kind === 'camp') return reject(err('cannot-remove', `${cmd.id} is required`));
      return fresh(removeId(level, cmd.id));
    }
    case 'update': {
      const kind = kindOf(level, cmd.id);
      if (kind === null || kind === 'playerSpawn' || kind === 'camp') return reject(err('unknown-id', `no editable object ${cmd.id}`));
      for (const k of Object.keys(cmd.patch)) if (LOCKED_PATCH_KEYS.has(k)) return reject(err('invalid-command', `cannot change ${k}`));
      const out: { -readonly [K in keyof LevelData]: LevelData[K] } = { ...level };
      switch (kind) {
        case 'resource': case 'survivor': case 'clue': out.entities = patchList(level.entities, cmd.id, cmd.patch)!; break;
        case 'pad': out.pads = patchList(level.pads, cmd.id, cmd.patch)!; break;
        case 'objective': out.objectives = patchList(level.objectives, cmd.id, cmd.patch)!; break;
        case 'heater': out.heaters = patchList(level.heaters, cmd.id, cmd.patch)!; break;
        case 'portableHeater': out.portableHeaters = patchList(level.portableHeaters, cmd.id, cmd.patch)!; break;
        case 'fragileIce': out.fragileIce = patchList(level.fragileIce, cmd.id, cmd.patch)!; break;
        case 'avalancheZone': out.avalancheZones = patchList(level.avalancheZones, cmd.id, cmd.patch)!; break;
        case 'sled': out.sled = patchList([level.sled!], cmd.id, cmd.patch)![0]!; break;
      }
      return fresh(out);
    }
    default: {
      const t: unknown = (cmd as { type?: unknown }).type;
      return reject(err('invalid-command', `unknown command ${String(t)}`));
    }
  }
}

/** Applies a command, recording one undo step when the level changed. Never throws. */
export function dispatch(state: EditorState, cmd: EditorCommand): { state: EditorState; result: CommandResult } {
  let out: { level: LevelData; result: CommandResult };
  try {
    out = applyToLevel(state.level, cmd);
  } catch {
    return { state, result: err('invalid-command', 'malformed command') };
  }
  if (!out.result.ok || !out.result.changed) return { state, result: out.result };
  const past = [...state.past, state.level];
  if (past.length > state.historyLimit) past.splice(0, past.length - state.historyLimit);
  return { state: { ...state, level: out.level, past, future: [] }, result: out.result };
}

/** Applies several commands as ONE undo step (e.g. a drag stroke). Stops at the first error and keeps nothing. */
export function dispatchBatch(state: EditorState, cmds: readonly EditorCommand[]): { state: EditorState; result: CommandResult } {
  let level = state.level;
  let createdId: string | undefined;
  for (const c of cmds) {
    let r: { level: LevelData; result: CommandResult };
    try {
      r = applyToLevel(level, c);
    } catch {
      return { state, result: err('invalid-command', 'malformed command') };
    }
    if (!r.result.ok) return { state, result: r.result };
    if (r.result.createdId !== undefined) createdId = r.result.createdId;
    level = r.level;
  }
  if (level === state.level) return { state, result: { ok: true, changed: false } };
  const past = [...state.past, state.level];
  if (past.length > state.historyLimit) past.splice(0, past.length - state.historyLimit);
  return { state: { ...state, level, past, future: [] }, result: createdId === undefined ? { ok: true, changed: true } : { ok: true, changed: true, createdId } };
}

export const canUndo = (s: EditorState): boolean => s.past.length > 0;
export const canRedo = (s: EditorState): boolean => s.future.length > 0;

export function undo(s: EditorState): EditorState {
  if (!canUndo(s)) return s;
  return { ...s, level: s.past[s.past.length - 1]!, past: s.past.slice(0, -1), future: [s.level, ...s.future] };
}

export function redo(s: EditorState): EditorState {
  if (!canRedo(s)) return s;
  return { ...s, level: s.future[0]!, past: [...s.past, s.level], future: s.future.slice(1) };
}

/** Replaces the level (e.g. after import or loading a draft) and clears history. */
export function resetEditor(s: EditorState, level: LevelData): EditorState {
  return { ...s, level, past: [], future: [] };
}

// --- Validation ---------------------------------------------------------------------------------

const TARGET_PATTERNS: readonly RegExp[] = [
  /^duplicate id (\S+)/,
  /^mandatory (?:survivor|resource) (\S+)/,
  /^(?:pad|objective|heater|sled|survivor|portable heater|avalanche zone|ice) (\S+?)[:\s]/,
  /^(\S+?)(?:\.opensTiles\[\d+\])? (?:at|is|must)\b/,
  /^(\S+?): unknown/,
];

function targetOf(message: string, level: LevelData): string | undefined {
  if (message.startsWith('camp ')) return CAMP_ID;
  const ids = allIds(level);
  for (const re of TARGET_PATTERNS) {
    const m = re.exec(message);
    const cand = m?.[1]?.replace(/\.(?:labelKey|textKey|nameKey|anchor)$/, '');
    if (cand && ids.has(cand)) return cand;
  }
  return undefined;
}

export interface ValidateDraftOptions {
  /** Extra localisation keys considered known (e.g. per-level string tables). */
  readonly strings?: Readonly<Record<string, string>>;
}

/**
 * Live validation through the shipped validator (src/content/validate-level.ts). Keys starting with
 * `custom.` count as known so authored names and labels pass the localisation check.
 */
export function validateDraft(level: LevelData, opts: ValidateDraftOptions = {}): EditorIssue[] {
  const strings: Record<string, string> = { ...STRINGS_EN, ...(opts.strings ?? {}) };
  for (const k of [level.nameKey, ...level.objectives.map((o) => o.labelKey), ...level.tutorials.map((t) => t.textKey)]) {
    if (k.startsWith(CUSTOM_KEY_PREFIX)) strings[k] = k;
  }
  let issues: ReturnType<typeof validateLevel>;
  try {
    issues = validateLevel(level, { strings });
  } catch {
    issues = [{ code: 'schema', message: 'level could not be validated' }];
  }
  return issues.map((i) => {
    const target = targetOf(i.message, level);
    return target === undefined
      ? { code: i.code, key: `editor.issue.${i.code}`, params: { detail: i.message } }
      : { code: i.code, key: `editor.issue.${i.code}`, target, params: { detail: i.message, target } };
  });
}

/** i18n keys for validator issue codes (the UI/i18n owner supplies the strings). */
export const EDITOR_ISSUE_KEYS: Readonly<Record<LevelIssueCode, string>> = {
  schema: 'editor.issue.schema',
  dimensions: 'editor.issue.dimensions',
  'duplicate-id': 'editor.issue.duplicate-id',
  'out-of-bounds': 'editor.issue.out-of-bounds',
  'blocked-tile': 'editor.issue.blocked-tile',
  unreachable: 'editor.issue.unreachable',
  'missing-dependency': 'editor.issue.missing-dependency',
  cycle: 'editor.issue.cycle',
  'resource-margin': 'editor.issue.resource-margin',
  'unknown-key': 'editor.issue.unknown-key',
  'invalid-weather': 'editor.issue.invalid-weather',
};

export const EDITOR_ERROR_KEYS: Readonly<Record<EditorErrorCode, string>> = {
  'invalid-command': 'editor.error.invalid-command',
  'unknown-id': 'editor.error.unknown-id',
  'cannot-remove': 'editor.error.cannot-remove',
  'out-of-bounds': 'editor.error.out-of-bounds',
  limit: 'editor.error.limit',
  'unknown-biome': 'editor.error.unknown-biome',
};
