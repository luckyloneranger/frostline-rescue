// OWNER: level-editor (P2 stage B, P2-1)
// Versioned JSON import/export for editor levels. Strict structural schema check over the existing
// LevelData contract: unknown keys, prototype-pollution keys, wrong versions, oversized input and
// cell/object count overruns are rejected with typed errors. No function here throws.
import {
  BUILDING_TYPES,
  LEVEL_SCHEMA_VERSION,
  RESOURCE_TYPES,
  WORKER_ROLES,
  type LevelData,
  type ResourceBag,
  type Vec2,
} from '../contracts';
import { EDITOR_LIMITS, ID_PATTERN } from './limits';

export const LEVEL_FILE_FORMAT = 'frostline-rescue-level';
export const LEVEL_FILE_VERSION = 1;

export interface LevelFile {
  readonly format: typeof LEVEL_FILE_FORMAT;
  readonly formatVersion: typeof LEVEL_FILE_VERSION;
  readonly level: LevelData;
}

export type ImportErrorCode =
  | 'too-large'
  | 'bad-json'
  | 'too-deep'
  | 'polluted-key'
  | 'wrong-format'
  | 'wrong-version'
  | 'unknown-key'
  | 'missing-key'
  | 'bad-value'
  | 'bad-grid'
  | 'too-many-cells'
  | 'too-many-objects';

export interface ImportError {
  readonly code: ImportErrorCode;
  /** i18n key: `editor.import.<code>`. */
  readonly key: string;
  /** JSON path of the offending value, e.g. `level.pads[2].cost.wood`. */
  readonly path: string;
  /** English developer detail; not for display. */
  readonly detail: string;
}

export type ImportResult = { readonly ok: true; readonly level: LevelData } | { readonly ok: false; readonly error: ImportError };

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const CLUES = ['signpost', 'smoke', 'footprints', 'structure-edge', 'campfire'] as const;
const EVENT_TYPE_PATTERN = /^[A-Za-z]{1,40}$/;

class Fail {
  constructor(readonly code: ImportErrorCode, readonly path: string, readonly detail: string) {}
}
const fail = (code: ImportErrorCode, path: string, detail: string): never => {
  throw new Fail(code, path, detail);
};
const toError = (f: Fail): ImportError => ({ code: f.code, key: `editor.import.${f.code}`, path: f.path, detail: f.detail });

type Obj = Record<string, unknown>;

/** UTF-8 byte length without allocating when the string is plainly too big. */
export function utf8ByteLength(text: string): number {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

/** Rejects forbidden keys anywhere and nesting deeper than the cap. */
function scan(value: unknown, path: string, depth: number): void {
  if (depth > EDITOR_LIMITS.maxDepth) fail('too-deep', path, `nesting deeper than ${EDITOR_LIMITS.maxDepth}`);
  if (Array.isArray(value)) {
    value.forEach((v, i) => scan(v, `${path}[${i}]`, depth + 1));
    return;
  }
  if (value !== null && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) fail('polluted-key', path, 'non-plain object');
    for (const k of Object.keys(value)) {
      if (FORBIDDEN_KEYS.has(k)) fail('polluted-key', `${path}.${k}`, `forbidden key ${k}`);
      scan((value as Obj)[k], `${path}.${k}`, depth + 1);
    }
  }
}

function obj(v: unknown, path: string, required: readonly string[], optional: readonly string[] = []): Obj {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return fail('bad-value', path, 'expected an object');
  const o = v as Obj;
  const allowed = new Set([...required, ...optional]);
  for (const k of Object.keys(o)) if (!allowed.has(k)) fail('unknown-key', `${path}.${k}`, `unknown key ${k}`);
  for (const k of required) if (!Object.prototype.hasOwnProperty.call(o, k)) fail('missing-key', `${path}.${k}`, `missing key ${k}`);
  return o;
}
const has = (o: Obj, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k) && o[k] !== undefined;

function num(v: unknown, path: string, min: number, max: number, integer = false): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fail('bad-value', path, 'expected a finite number');
  if (v < min || v > max) fail('bad-value', path, `expected ${min}..${max}`);
  if (integer && !Number.isInteger(v)) fail('bad-value', path, 'expected an integer');
  return v;
}
function str(v: unknown, path: string, max: number = EDITOR_LIMITS.maxStringLength): string {
  if (typeof v !== 'string') return fail('bad-value', path, 'expected a string');
  if (v.length === 0 || v.length > max) fail('bad-value', path, `expected 1..${max} chars`);
  return v;
}
function id(v: unknown, path: string): string {
  const s = str(v, path, EDITOR_LIMITS.maxIdLength);
  if (!ID_PATTERN.test(s)) fail('bad-value', path, 'id must match [A-Za-z0-9_.-]');
  return s;
}
function bool(v: unknown, path: string): boolean {
  if (typeof v !== 'boolean') return fail('bad-value', path, 'expected a boolean');
  return v;
}
function oneOf<T extends string>(v: unknown, path: string, options: readonly T[]): T {
  if (typeof v !== 'string' || !(options as readonly string[]).includes(v)) return fail('bad-value', path, `expected one of ${options.join(', ')}`);
  return v as T;
}
function arr(v: unknown, path: string, max: number = EDITOR_LIMITS.maxListLength): unknown[] {
  if (!Array.isArray(v)) return fail('bad-value', path, 'expected an array');
  if (v.length > max) fail('too-many-objects', path, `more than ${max} items`);
  return v;
}
const ids = (v: unknown, path: string): string[] => arr(v, path).map((x, i) => id(x, `${path}[${i}]`));

const COORD_MAX = EDITOR_LIMITS.maxWidth + 1;
function point(v: unknown, path: string): Vec2 {
  const o = obj(v, path, ['x', 'y']);
  return { x: num(o.x, `${path}.x`, -COORD_MAX, COORD_MAX), y: num(o.y, `${path}.y`, -COORD_MAX, COORD_MAX) };
}
const xy = (o: Obj, path: string): Vec2 => ({ x: num(o.x, `${path}.x`, -COORD_MAX, COORD_MAX), y: num(o.y, `${path}.y`, -COORD_MAX, COORD_MAX) });
function bag(v: unknown, path: string): ResourceBag {
  const o = obj(v, path, [], RESOURCE_TYPES);
  const out: { -readonly [K in keyof ResourceBag]: number } = {};
  for (const r of RESOURCE_TYPES) if (has(o, r)) out[r] = num(o[r], `${path}.${r}`, 0, EDITOR_LIMITS.maxAmount, true);
  return out;
}

function parseEntity(v: unknown, path: string): LevelData['entities'][number] {
  const kind = oneOf((v as Obj | null)?.kind, `${path}.kind`, ['resource', 'survivor', 'clue'] as const);
  if (kind === 'resource') {
    const o = obj(v, path, ['kind', 'id', 'x', 'y', 'resource', 'amount', 'mandatory']);
    return { kind, id: id(o.id, `${path}.id`), ...xy(o, path), resource: oneOf(o.resource, `${path}.resource`, RESOURCE_TYPES), amount: num(o.amount, `${path}.amount`, 1, EDITOR_LIMITS.maxAmount, true), mandatory: bool(o.mandatory, `${path}.mandatory`) };
  }
  if (kind === 'survivor') {
    const o = obj(v, path, ['kind', 'id', 'x', 'y', 'condition', 'mandatory'], ['signalAfter']);
    return {
      kind, id: id(o.id, `${path}.id`), ...xy(o, path), condition: num(o.condition, `${path}.condition`, 1, 100), mandatory: bool(o.mandatory, `${path}.mandatory`),
      ...(has(o, 'signalAfter') ? { signalAfter: id(o.signalAfter, `${path}.signalAfter`) } : {}),
    };
  }
  const o = obj(v, path, ['kind', 'id', 'x', 'y', 'clue']);
  return { kind, id: id(o.id, `${path}.id`), ...xy(o, path), clue: oneOf(o.clue, `${path}.clue`, CLUES) };
}

function parseObjective(v: unknown, path: string): LevelData['objectives'][number] {
  const type = oneOf((v as Obj | null)?.type, `${path}.type`, ['building', 'rescue', 'storage', 'assign', 'meals', 'survive-blizzard'] as const);
  const base = ['id', 'type', 'prerequisites', 'labelKey'];
  const common = (o: Obj) => ({ id: id(o.id, `${path}.id`), prerequisites: ids(o.prerequisites, `${path}.prerequisites`), labelKey: str(o.labelKey, `${path}.labelKey`) });
  switch (type) {
    case 'building': {
      const o = obj(v, path, [...base, 'building', 'level']);
      return { ...common(o), type, building: oneOf(o.building, `${path}.building`, BUILDING_TYPES), level: num(o.level, `${path}.level`, 1, 9, true) };
    }
    case 'rescue':
    case 'meals': {
      const o = obj(v, path, [...base, 'count']);
      return { ...common(o), type, count: num(o.count, `${path}.count`, 1, EDITOR_LIMITS.maxAmount, true) };
    }
    case 'storage': {
      const o = obj(v, path, [...base, 'resource', 'amount']);
      return { ...common(o), type, resource: oneOf(o.resource, `${path}.resource`, RESOURCE_TYPES), amount: num(o.amount, `${path}.amount`, 1, EDITOR_LIMITS.maxAmount, true) };
    }
    case 'assign': {
      const o = obj(v, path, [...base, 'role']);
      return { ...common(o), type, role: oneOf(o.role, `${path}.role`, WORKER_ROLES) };
    }
    default: {
      const o = obj(v, path, base);
      return { ...common(o), type };
    }
  }
}

function parseGrid(v: unknown, path: string, width: number, height: number, pattern: RegExp): string[] {
  const rows = arr(v, path, EDITOR_LIMITS.maxHeight);
  if (rows.length !== height) fail('bad-grid', path, `expected ${height} rows`);
  return rows.map((r, i) => {
    if (typeof r !== 'string' || r.length !== width || !pattern.test(r)) fail('bad-grid', `${path}[${i}]`, `row must be ${width} legal chars`);
    return r as string;
  });
}

const LEVEL_REQUIRED = [
  'schemaVersion', 'id', 'nameKey', 'width', 'height', 'collision', 'snow', 'playerSpawn', 'camp', 'entities', 'pads',
  'objectives', 'completionObjectives', 'weather', 'tutorials', 'cameraBounds', 'rngSeed',
] as const;
const LEVEL_OPTIONAL = ['heaters', 'sled', 'portableHeaters', 'fragileIce', 'avalancheZones', 'biome', 'rope', 'exposure', 'upgrades', 'wolves', 'gusts', 'parSec', 'finale'] as const;

function parseFinale(v: unknown, path: string): NonNullable<LevelData['finale']> {
  const kind = oneOf((v as Obj | null)?.kind, `${path}.kind`, ['wolves', 'rescue', 'sled'] as const);
  const points = (x: unknown, p: string): Vec2[] => arr(x, p, EDITOR_LIMITS.maxObjects).map((q, i) => point(q, `${p}[${i}]`));
  if (kind === 'wolves') {
    const o = obj(v, path, ['kind', 'packs', 'from']);
    return { kind, packs: arr(o.packs, `${path}.packs`, 9).map((n, i) => num(n, `${path}.packs[${i}]`, 1, 9, true)), from: points(o.from, `${path}.from`) };
  }
  const o = obj(v, path, kind === 'sled' ? ['kind', 'exit', 'people', 'seconds'] : ['kind', 'people', 'seconds']);
  const people = points(o.people, `${path}.people`);
  const seconds = num(o.seconds, `${path}.seconds`, 1, 3600);
  return kind === 'sled' ? { kind, exit: point(o.exit, `${path}.exit`), people, seconds } : { kind, people, seconds };
}

/** Strict structural parse of a LevelData value. Throws Fail; use `checkLevel` for a result. */
function parseLevel(v: unknown, path: string): LevelData {
  const o = obj(v, path, LEVEL_REQUIRED, LEVEL_OPTIONAL);
  if (o.schemaVersion !== LEVEL_SCHEMA_VERSION) fail('wrong-version', `${path}.schemaVersion`, `level schemaVersion must be ${LEVEL_SCHEMA_VERSION}`);
  const width = num(o.width, `${path}.width`, EDITOR_LIMITS.minWidth, EDITOR_LIMITS.maxWidth, true);
  const height = num(o.height, `${path}.height`, EDITOR_LIMITS.minHeight, EDITOR_LIMITS.maxHeight, true);
  if (width * height > EDITOR_LIMITS.maxCells) fail('too-many-cells', path, `more than ${EDITOR_LIMITS.maxCells} cells`);
  const collision = parseGrid(o.collision, `${path}.collision`, width, height, /^[.#~x]+$/);
  const snow = parseGrid(o.snow, `${path}.snow`, width, height, /^[0-3]+$/);
  const entities = arr(o.entities, `${path}.entities`, EDITOR_LIMITS.maxObjects).map((e, i) => parseEntity(e, `${path}.entities[${i}]`));
  const pads = arr(o.pads, `${path}.pads`, EDITOR_LIMITS.maxObjects).map((p, i) => {
    const pp = `${path}.pads[${i}]`;
    const po = obj(p, pp, ['id', 'building', 'level', 'x', 'y', 'cost', 'requires'], ['opensTiles']);
    return {
      id: id(po.id, `${pp}.id`), building: oneOf(po.building, `${pp}.building`, BUILDING_TYPES), level: num(po.level, `${pp}.level`, 1, 9, true),
      ...xy(po, pp), cost: bag(po.cost, `${pp}.cost`), requires: ids(po.requires, `${pp}.requires`),
      ...(has(po, 'opensTiles') ? { opensTiles: arr(po.opensTiles, `${pp}.opensTiles`).map((t, j) => point(t, `${pp}.opensTiles[${j}]`)) } : {}),
    };
  });
  const objectives = arr(o.objectives, `${path}.objectives`, EDITOR_LIMITS.maxObjects).map((x, i) => parseObjective(x, `${path}.objectives[${i}]`));
  const wp = `${path}.weather`;
  const w = obj(o.weather, wp, ['forecastAfterObjectives', 'forecastSec', 'blizzardSec', 'severity', 'driftTiles'], ['whiteout']);
  const weather = {
    forecastAfterObjectives: ids(w.forecastAfterObjectives, `${wp}.forecastAfterObjectives`),
    forecastSec: num(w.forecastSec, `${wp}.forecastSec`, 0, 3600),
    blizzardSec: num(w.blizzardSec, `${wp}.blizzardSec`, 0, 3600),
    severity: oneOf(w.severity, `${wp}.severity`, ['mild', 'severe'] as const),
    driftTiles: arr(w.driftTiles, `${wp}.driftTiles`, EDITOR_LIMITS.maxCells).map((t, i) => point(t, `${wp}.driftTiles[${i}]`)),
    ...(has(w, 'whiteout') ? { whiteout: bool(w.whiteout, `${wp}.whiteout`) } : {}),
  };
  const tutorials = arr(o.tutorials, `${path}.tutorials`, EDITOR_LIMITS.maxObjects).map((t, i) => {
    const tp = `${path}.tutorials[${i}]`;
    const to = obj(t, tp, ['id', 'textKey', 'completeOn'], ['showOn', 'anchor', 'requires']);
    const ev = (x: unknown, p: string): never | string => {
      const s = str(x, p, 40);
      if (!EVENT_TYPE_PATTERN.test(s)) fail('bad-value', p, 'bad event type');
      return s;
    };
    return {
      id: id(to.id, `${tp}.id`), textKey: str(to.textKey, `${tp}.textKey`), completeOn: ev(to.completeOn, `${tp}.completeOn`),
      ...(has(to, 'showOn') ? { showOn: ev(to.showOn, `${tp}.showOn`) } : {}),
      ...(has(to, 'requires') ? { requires: ids(to.requires, `${tp}.requires`) } : {}),
      ...(has(to, 'anchor') ? { anchor: point(to.anchor, `${tp}.anchor`) } : {}),
    } as LevelData['tutorials'][number];
  });
  const cp = `${path}.cameraBounds`;
  const c = obj(o.cameraBounds, cp, ['x', 'y', 'width', 'height']);
  const cameraBounds = {
    x: num(c.x, `${cp}.x`, -COORD_MAX, COORD_MAX), y: num(c.y, `${cp}.y`, -COORD_MAX, COORD_MAX),
    width: num(c.width, `${cp}.width`, 0, COORD_MAX), height: num(c.height, `${cp}.height`, 0, COORD_MAX),
  };
  const placedWithRequires = (list: unknown, p: string, requiresRequired: boolean, extra: readonly string[] = []) =>
    arr(list, p, EDITOR_LIMITS.maxObjects).map((h, i) => {
      const hp = `${p}[${i}]`;
      const ho = obj(h, hp, requiresRequired ? ['id', 'x', 'y', 'requires'] : ['id', 'x', 'y'], requiresRequired ? extra : ['requires', ...extra]);
      return { ho, hp, base: { id: id(ho.id, `${hp}.id`), ...xy(ho, hp), ...(has(ho, 'requires') ? { requires: ids(ho.requires, `${hp}.requires`) } : {}) } };
    });
  const level: { -readonly [K in keyof LevelData]: LevelData[K] } = {
    schemaVersion: LEVEL_SCHEMA_VERSION,
    id: id(o.id, `${path}.id`),
    nameKey: str(o.nameKey, `${path}.nameKey`),
    width, height, collision, snow,
    playerSpawn: point(o.playerSpawn, `${path}.playerSpawn`),
    camp: point(o.camp, `${path}.camp`),
    entities, pads, objectives,
    completionObjectives: ids(o.completionObjectives, `${path}.completionObjectives`),
    weather, tutorials, cameraBounds,
    rngSeed: num(o.rngSeed, `${path}.rngSeed`, 0, 0xffffffff, true),
  };
  if (has(o, 'heaters')) level.heaters = placedWithRequires(o.heaters, `${path}.heaters`, true).map(({ base }) => ({ ...base, requires: base.requires ?? [] }));
  if (has(o, 'sled')) {
    const sp = `${path}.sled`;
    const so = obj(o.sled, sp, ['id', 'x', 'y'], ['requires']);
    level.sled = { id: id(so.id, `${sp}.id`), ...xy(so, sp), ...(has(so, 'requires') ? { requires: ids(so.requires, `${sp}.requires`) } : {}) };
  }
  if (has(o, 'portableHeaters')) {
    level.portableHeaters = placedWithRequires(o.portableHeaters, `${path}.portableHeaters`, false, ['fuel']).map(({ ho, hp, base }) => ({
      ...base, ...(has(ho, 'fuel') ? { fuel: num(ho.fuel, `${hp}.fuel`, 0, EDITOR_LIMITS.maxAmount) } : {}),
    }));
  }
  if (has(o, 'fragileIce')) {
    level.fragileIce = arr(o.fragileIce, `${path}.fragileIce`, EDITOR_LIMITS.maxObjects).map((d, i) => {
      const dp = `${path}.fragileIce[${i}]`;
      const dobj = obj(d, dp, ['id', 'x', 'y']);
      return { id: id(dobj.id, `${dp}.id`), ...xy(dobj, dp) };
    });
  }
  if (has(o, 'avalancheZones')) {
    level.avalancheZones = arr(o.avalancheZones, `${path}.avalancheZones`, EDITOR_LIMITS.maxObjects).map((z, i) => {
      const zp = `${path}.avalancheZones[${i}]`;
      const zo = obj(z, zp, ['id', 'x', 'y', 'width', 'height']);
      return { id: id(zo.id, `${zp}.id`), ...xy(zo, zp), width: num(zo.width, `${zp}.width`, 0, COORD_MAX), height: num(zo.height, `${zp}.height`, 0, COORD_MAX) };
    });
  }
  if (has(o, 'biome')) level.biome = id(o.biome, `${path}.biome`);
  if (has(o, 'rope')) level.rope = point(o.rope, `${path}.rope`);
  if (has(o, 'exposure')) level.exposure = num(o.exposure, `${path}.exposure`, 0, 5);
  if (has(o, 'upgrades')) level.upgrades = bool(o.upgrades, `${path}.upgrades`);
  if (has(o, 'wolves')) level.wolves = placedWithRequires(o.wolves, `${path}.wolves`, true).map(({ base }) => ({ ...base, requires: base.requires ?? [] }));
  if (has(o, 'gusts')) level.gusts = bool(o.gusts, `${path}.gusts`);
  if (has(o, 'parSec')) level.parSec = num(o.parSec, `${path}.parSec`, 1, 86400);
  if (has(o, 'finale')) level.finale = parseFinale(o.finale, `${path}.finale`);
  const total = countObjects(level);
  if (total > EDITOR_LIMITS.maxObjects) fail('too-many-objects', path, `more than ${EDITOR_LIMITS.maxObjects} objects`);
  return level;
}

/** Placed and authored objects counted against `EDITOR_LIMITS.maxObjects`. */
export function countObjects(level: LevelData): number {
  return level.entities.length + level.pads.length + level.objectives.length + level.tutorials.length + (level.heaters?.length ?? 0)
    + (level.portableHeaters?.length ?? 0) + (level.fragileIce?.length ?? 0) + (level.avalancheZones?.length ?? 0) + (level.sled ? 1 : 0) + (level.wolves?.length ?? 0)
    + (level.finale ? (level.finale.kind === 'wolves' ? level.finale.from : level.finale.people).length : 0);
}

/** Strict structural check of an in-memory LevelData-shaped value (no envelope). Returns a fresh copy. */
export function checkLevel(value: unknown): ImportResult {
  try {
    scan(value, 'level', 0);
    return { ok: true, level: parseLevel(value, 'level') };
  } catch (e) {
    if (e instanceof Fail) return { ok: false, error: toError(e) };
    return { ok: false, error: { code: 'bad-value', key: 'editor.import.bad-value', path: 'level', detail: 'unexpected value' } };
  }
}

/** Parses an already-decoded file envelope `{format, formatVersion, level}`. */
export function parseLevelFile(value: unknown): ImportResult {
  try {
    scan(value, '$', 0);
    const env = obj(value, '$', ['format', 'formatVersion', 'level']);
    if (env.format !== LEVEL_FILE_FORMAT) fail('wrong-format', '$.format', `format must be ${LEVEL_FILE_FORMAT}`);
    if (env.formatVersion !== LEVEL_FILE_VERSION) fail('wrong-version', '$.formatVersion', `formatVersion must be ${LEVEL_FILE_VERSION}`);
    return { ok: true, level: parseLevel(env.level, 'level') };
  } catch (e) {
    if (e instanceof Fail) return { ok: false, error: toError(e) };
    return { ok: false, error: { code: 'bad-value', key: 'editor.import.bad-value', path: '$', detail: 'unexpected value' } };
  }
}

/** Imports a level file from JSON text. Size is checked before parsing. Never throws. */
export function importLevel(text: unknown): ImportResult {
  if (typeof text !== 'string') return { ok: false, error: toError(new Fail('bad-json', '$', 'input is not text')) };
  // Cheap pre-check: every UTF-16 unit is at least one UTF-8 byte.
  if (text.length > EDITOR_LIMITS.maxImportBytes || utf8ByteLength(text) > EDITOR_LIMITS.maxImportBytes) {
    return { ok: false, error: toError(new Fail('too-large', '$', `file exceeds ${EDITOR_LIMITS.maxImportBytes} bytes`)) };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, error: toError(new Fail('bad-json', '$', 'not valid JSON')) };
  }
  return parseLevelFile(value);
}

/** Exports a level as pretty-printed, versioned JSON. Deterministic for a given level. */
export function exportLevel(level: LevelData): string {
  const file: LevelFile = { format: LEVEL_FILE_FORMAT, formatVersion: LEVEL_FILE_VERSION, level };
  return JSON.stringify(file, null, 2);
}

/** i18n keys for every import error code (the UI owns the strings). */
export const IMPORT_ERROR_KEYS: Readonly<Record<ImportErrorCode, string>> = {
  'too-large': 'editor.import.too-large',
  'bad-json': 'editor.import.bad-json',
  'too-deep': 'editor.import.too-deep',
  'polluted-key': 'editor.import.polluted-key',
  'wrong-format': 'editor.import.wrong-format',
  'wrong-version': 'editor.import.wrong-version',
  'unknown-key': 'editor.import.unknown-key',
  'missing-key': 'editor.import.missing-key',
  'bad-value': 'editor.import.bad-value',
  'bad-grid': 'editor.import.bad-grid',
  'too-many-cells': 'editor.import.too-many-cells',
  'too-many-objects': 'editor.import.too-many-objects',
};
