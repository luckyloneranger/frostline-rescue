// Save-data schema, versioning, forward migration and validation (spec 11.5, 11.9).
// Pure: no storage access, never throws on bad input (returns null instead).
import { STATE_SCHEMA_VERSION, type Checkpoint } from '../contracts';
import { deserializeState, hashString } from '../sim';

/** Version of the save envelope and its payloads (independent of the sim state schema). */
export const SAVE_SCHEMA_VERSION = 1;

export type SaveKind = 'profile' | 'settings' | 'run';

export type TextScale = 1 | 1.25 | 1.5;
export const TEXT_SCALES: readonly TextScale[] = [1, 1.25, 1.5];

export interface SettingsData {
  readonly muted: boolean;
  readonly reducedMotion: boolean;
  readonly highContrast: boolean;
  readonly textScale: TextScale;
  /** Contextual tutorials; may be disabled only on replay (spec 7.3), enforced by the shell. */
  readonly tutorials: boolean;
  // --- P1 additive keys (FR-15, spec 5.2, 11.10). Missing keys in older saves get defaults. ---
  /** Reduce particles independently of motion. A v1 save without this key inherits reducedMotion. */
  readonly reducedParticles: boolean;
  /** Music bus volume 0..1 (owner: audio). */
  readonly musicVolume: number;
  /** Effects bus volume 0..1 (owner: audio). */
  readonly effectsVolume: number;
  /** Vibration feedback on supported devices. */
  readonly haptics: boolean;
  /** UI locale id, e.g. 'en' or 'de-DE'. Unknown locales fall back to 'en' in the i18n layer. */
  readonly locale: string;
  /** Privacy-safe analytics opt-in; off by default until a privacy decision is made (spec 11.10). */
  readonly analyticsOptIn: boolean;
}

/** P1 additive: completion summary stats (spec 7.5) shown on completion and level select. */
export interface LevelSummaryStats {
  readonly ticks: number;
  readonly survivorsRescued: number;
  readonly survivorsTotal: number;
  readonly cachesFound: number;
  readonly cachesTotal: number;
  /** Camp fuel at the end as a fraction 0..1. */
  readonly endFuelFraction: number;
  /** Player and survivor collapses during the run. */
  readonly collapses: number;
  /** P1 additive (owner: product): the optional sled was attached. Absent means not used or no sled. */
  readonly sledUsed?: boolean;
  /** Additive (star goals): bit per goal reached in this run, see `src/ui/stars.ts`. Absent on levels without stars. */
  readonly stars?: number;
}

export interface LevelRecord {
  readonly completions: number;
  /** Fastest completion in sim ticks. */
  readonly bestTicks: number | null;
  readonly checkpointRetries: number;
  /** P1 additive (owner: product): most recent completion summary. Absent in v1 saves. */
  readonly lastSummary?: LevelSummaryStats;
  /** P1 additive (owner: product): best completion summary by fewest ticks. Absent in v1 saves. */
  readonly bestSummary?: LevelSummaryStats;
  /** Additive (star goals): every goal ever reached, over all runs. */
  readonly stars?: number;
}

export interface ProfileData {
  /** Level ids completed at least once, in first-completion order. */
  readonly completedLevels: readonly string[];
  readonly lastPlayedLevelId: string | null;
  readonly levels: Readonly<Record<string, LevelRecord>>;
}

/** In-progress level: latest progress save plus the pre-blizzard retry checkpoint. */
export interface RunData {
  readonly levelId: string;
  readonly current: Checkpoint;
  readonly retry: Checkpoint | null;
  /** Additive: which version of the level's map it was made on (see level-fit.ts). Absent in older saves. */
  readonly map?: string;
}

export interface SavePayloads {
  readonly profile: ProfileData;
  readonly settings: SettingsData;
  readonly run: RunData;
}

/** On-disk envelope. `sum` detects truncated or hand-edited payloads. */
export interface SaveEnvelope {
  readonly v: number;
  readonly kind: SaveKind;
  readonly payload: unknown;
  readonly sum: string;
}

export const DEFAULT_SETTINGS: SettingsData = {
  muted: false,
  reducedMotion: false,
  highContrast: false,
  textScale: 1,
  tutorials: true,
  reducedParticles: false,
  musicVolume: 1,
  effectsVolume: 1,
  haptics: true,
  locale: 'en',
  analyticsOptIn: false,
};

const LOCALE_RE = /^[a-z]{2,3}(-[A-Z]{2})?$/;

export const DEFAULT_PROFILE: ProfileData = { completedLevels: [], lastPlayedLevelId: null, levels: {} };

// ---------------------------------------------------------------------------
// Migration hook. Each entry upgrades a payload from version N to N + 1.
// MVP has only v1; add `1: (kind, p) => ...` when v2 ships (forward-only, spec 11.5).
export type Migration = (kind: SaveKind, payload: unknown) => unknown;
export const MIGRATIONS: Readonly<Record<number, Migration>> = {};

export function migratePayload(
  kind: SaveKind,
  version: number,
  payload: unknown,
  migrations: Readonly<Record<number, Migration>> = MIGRATIONS,
  target: number = SAVE_SCHEMA_VERSION,
): unknown | null {
  if (!Number.isInteger(version) || version < 1 || version > target) return null;
  let p = payload;
  for (let v = version; v < target; v++) {
    const step = migrations[v];
    if (!step) return null;
    try {
      p = step(kind, p);
    } catch {
      return null;
    }
  }
  return p;
}

// ---------------------------------------------------------------------------
// Validation. Each returns a normalized value or null; unknown keys are dropped.

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

/** Settings tolerate missing or invalid keys by defaulting each one. */
export function validateSettings(raw: unknown): SettingsData | null {
  if (!isObj(raw)) return null;
  const bool = (k: keyof SettingsData): boolean =>
    typeof raw[k] === 'boolean' ? (raw[k] as boolean) : (DEFAULT_SETTINGS[k] as boolean);
  const scale = TEXT_SCALES.includes(raw.textScale as TextScale) ? (raw.textScale as TextScale) : DEFAULT_SETTINGS.textScale;
  const vol = (k: 'musicVolume' | 'effectsVolume'): number => {
    const v = raw[k];
    return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : DEFAULT_SETTINGS[k];
  };
  const reducedMotion = bool('reducedMotion');
  return {
    muted: bool('muted'),
    reducedMotion,
    highContrast: bool('highContrast'),
    textScale: scale,
    tutorials: bool('tutorials'),
    // Before P1, reduced motion also reduced particles; keep that for saves without the key.
    reducedParticles: typeof raw.reducedParticles === 'boolean' ? raw.reducedParticles : reducedMotion,
    musicVolume: vol('musicVolume'),
    effectsVolume: vol('effectsVolume'),
    haptics: bool('haptics'),
    locale: typeof raw.locale === 'string' && LOCALE_RE.test(raw.locale) ? raw.locale : DEFAULT_SETTINGS.locale,
    analyticsOptIn: bool('analyticsOptIn'),
  };
}

const isStars = (v: unknown): v is number => isCount(v) && (v as number) <= 7;

/** Summary stats are optional; returns null when absent or invalid. */
export function validateSummary(raw: unknown): LevelSummaryStats | null {
  if (!isObj(raw)) return null;
  const counts = ['ticks', 'survivorsRescued', 'survivorsTotal', 'cachesFound', 'cachesTotal', 'collapses'] as const;
  if (!counts.every((k) => isCount(raw[k]))) return null;
  const fuel = raw.endFuelFraction;
  if (typeof fuel !== 'number' || !Number.isFinite(fuel) || fuel < 0 || fuel > 1) return null;
  return {
    ticks: raw.ticks as number,
    survivorsRescued: raw.survivorsRescued as number,
    survivorsTotal: raw.survivorsTotal as number,
    cachesFound: raw.cachesFound as number,
    cachesTotal: raw.cachesTotal as number,
    endFuelFraction: fuel,
    collapses: raw.collapses as number,
    // Optional; anything other than `true` is treated as absent.
    ...(raw.sledUsed === true ? { sledUsed: true } : {}),
    ...(isStars(raw.stars) ? { stars: raw.stars } : {}),
  };
}

export function validateProfile(raw: unknown): ProfileData | null {
  if (!isObj(raw)) return null;
  const completedRaw = raw.completedLevels ?? [];
  if (!Array.isArray(completedRaw) || !completedRaw.every((x) => typeof x === 'string' && x.length > 0)) return null;
  const completedLevels = [...new Set(completedRaw as string[])];
  const last = raw.lastPlayedLevelId ?? null;
  if (last !== null && typeof last !== 'string') return null;
  const levelsRaw = raw.levels ?? {};
  if (!isObj(levelsRaw)) return null;
  const levels: Record<string, LevelRecord> = {};
  for (const id of Object.keys(levelsRaw).sort()) {
    const r = levelsRaw[id];
    if (!isObj(r)) return null;
    const best = r.bestTicks ?? null;
    if (!isCount(r.completions ?? 0) || !isCount(r.checkpointRetries ?? 0) || (best !== null && !isCount(best))) return null;
    const lastSummary = validateSummary(r.lastSummary);
    const bestSummary = validateSummary(r.bestSummary);
    levels[id] = {
      completions: (r.completions ?? 0) as number,
      bestTicks: best as number | null,
      checkpointRetries: (r.checkpointRetries ?? 0) as number,
      // A damaged summary is dropped without invalidating the profile.
      ...(lastSummary ? { lastSummary } : {}),
      ...(bestSummary ? { bestSummary } : {}),
      ...(isStars(r.stars) ? { stars: r.stars } : {}),
    };
  }
  return { completedLevels, lastPlayedLevelId: last as string | null, levels };
}

/** A checkpoint is valid only if its hash matches and the sim deserializer accepts it. */
export function validateCheckpoint(raw: unknown, levelId?: string): Checkpoint | null {
  if (!isObj(raw)) return null;
  const { schemaVersion, levelId: lid, tick, data, hash } = raw;
  if (schemaVersion !== STATE_SCHEMA_VERSION) return null;
  if (typeof lid !== 'string' || (levelId !== undefined && lid !== levelId)) return null;
  if (!isCount(tick) || typeof data !== 'string' || typeof hash !== 'string') return null;
  if (hashString(data) !== hash) return null;
  try {
    const state = deserializeState(data);
    if (state.levelId !== lid || state.tick !== tick) return null;
  } catch {
    return null;
  }
  return { schemaVersion, levelId: lid, tick, data, hash };
}

export function validateRun(raw: unknown): RunData | null {
  if (!isObj(raw) || typeof raw.levelId !== 'string') return null;
  const current = validateCheckpoint(raw.current, raw.levelId);
  if (!current) return null;
  // A damaged retry checkpoint does not invalidate the progress save; it is dropped.
  const retry = raw.retry == null ? null : validateCheckpoint(raw.retry, raw.levelId);
  return { levelId: raw.levelId, current, retry, ...(typeof raw.map === 'string' ? { map: raw.map } : {}) };
}

const VALIDATORS: { readonly [K in SaveKind]: (raw: unknown) => SavePayloads[K] | null } = {
  profile: validateProfile,
  settings: validateSettings,
  run: validateRun,
};

// ---------------------------------------------------------------------------
// Envelope encode/decode.

function stable(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) =>
    isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v,
  );
}

export function encodeEnvelope<K extends SaveKind>(kind: K, payload: SavePayloads[K]): string {
  const env: SaveEnvelope = { v: SAVE_SCHEMA_VERSION, kind, payload, sum: hashString(stable(payload)) };
  return stable(env);
}

/** Decode, verify, migrate and validate. Returns null on any problem; never throws. */
export function decodeEnvelope<K extends SaveKind>(
  kind: K,
  text: string | null,
  migrations: Readonly<Record<number, Migration>> = MIGRATIONS,
): SavePayloads[K] | null {
  if (typeof text !== 'string' || text.length === 0) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObj(parsed) || parsed.kind !== kind || typeof parsed.v !== 'number' || typeof parsed.sum !== 'string') return null;
  if (!('payload' in parsed) || hashString(stable(parsed.payload)) !== parsed.sum) return null;
  const migrated = migratePayload(kind, parsed.v, parsed.payload, migrations);
  if (migrated === null) return null;
  return VALIDATORS[kind](migrated) as SavePayloads[K] | null;
}
