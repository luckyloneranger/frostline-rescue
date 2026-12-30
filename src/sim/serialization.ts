// Canonical serializer shared by checkpoints, saves and replay fixtures (spec 11.5).
// Output is byte-stable: object keys are sorted, Uint8Array snow becomes a digit string.
import { STATE_SCHEMA_VERSION, UPGRADE_IDS, WOLF_MODES } from '../contracts';
import type { GameState } from './state';

function canonical(value: unknown): unknown {
  if (value instanceof Uint8Array) return { __u8: Array.from(value).join('') };
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) out[key] = canonical(v);
    }
    return out;
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    throw new Error('Cannot serialize non-finite number');
  }
  return value;
}

export function serializeState(state: GameState): string {
  return JSON.stringify(canonical(state));
}

function revive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(revive);
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    if (typeof obj.__u8 === 'string' && Object.keys(obj).length === 1) {
      const s = obj.__u8;
      const arr = new Uint8Array(s.length);
      for (let i = 0; i < s.length; i++) arr[i] = s.charCodeAt(i) - 48;
      return arr;
    }
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(obj)) out[key] = revive(obj[key]);
    return out;
  }
  return value;
}

/** Forward-migration entry point. MVP: only schema v1 exists. */
export function migrateState(raw: Record<string, unknown>): Record<string, unknown> {
  const version = raw.version;
  if (version === STATE_SCHEMA_VERSION) return raw;
  throw new Error(`Unsupported state schema version: ${String(version)}`);
}

export function deserializeState(data: string): GameState {
  const parsed: unknown = JSON.parse(data);
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Corrupt state: not an object');
  }
  const migrated = migrateState(revive(parsed) as Record<string, unknown>);
  if (!(migrated.snow instanceof Uint8Array) || typeof migrated.tick !== 'number' || typeof migrated.levelId !== 'string') {
    throw new Error('Corrupt state: missing required fields');
  }
  validateP2Fields(migrated);
  return migrated as unknown as GameState;
}

const isRec = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isIdx = (v: unknown): v is number => isNum(v) && Number.isInteger(v) && v >= 0;

/** Reject malformed P2 optional fields (portable heaters, hazards) so a damaged save is dropped, not simulated. */
function validateP2Fields(s: Record<string, unknown>): void {
  const bad = (what: string): never => {
    throw new Error(`Corrupt state: ${what}`);
  };
  const rope = isRec(s.player) ? s.player.rope : undefined;
  if (rope !== undefined) {
    if (!isRec(rope) || !Array.isArray(rope.trail) || rope.trail.length % 2 !== 0 || rope.trail.length > 1000 || !rope.trail.every(isNum)) bad('rope');
  }
  if (s.upgrades !== undefined) {
    const u = s.upgrades;
    if (!isRec(u) || !isIdx(u.pending) || ![u.owned, u.offer].every((l) => Array.isArray(l) && new Set(l).size === l.length && l.every((id) => UPGRADE_IDS.includes(id as never)))) bad('upgrades');
  }
  const p = s.player;
  if (isRec(p) && p.blackoutTicks !== undefined && !isIdx(p.blackoutTicks)) bad('blackoutTicks');
  if (s.wolves !== undefined) {
    const vec = (v: unknown): boolean => isRec(v) && isNum(v.x) && isNum(v.y);
    const ok = (w: unknown): boolean =>
      isRec(w) && typeof w.id === 'string' && isNum(w.x) && isNum(w.y) && vec(w.face) && isIdx(w.ticks) && WOLF_MODES.includes(w.mode as never) && (w.dir === undefined || vec(w.dir));
    if (!Array.isArray(s.wolves) || !s.wolves.every(ok)) bad('wolves');
  }
  if (s.finale !== undefined) {
    const f = s.finale;
    if (!isRec(f) || ![f.ticks, f.packs, f.since, f.early].every(isIdx)) bad('finale');
  }
  if (s.portableHeaters !== undefined) {
    if (!Array.isArray(s.portableHeaters)) bad('portableHeaters');
    for (const h of s.portableHeaters as unknown[]) {
      if (!isRec(h) || typeof h.id !== 'string' || !['carried', 'placed', 'expired'].includes(h.status as string)) bad('portableHeaters entry');
      const e = h as Record<string, unknown>;
      if (!isIdx(e.ticksLeft) || (e.x !== undefined && !isNum(e.x)) || (e.y !== undefined && !isNum(e.y))) bad('portableHeaters numbers');
    }
  }
  if (s.hazards !== undefined) {
    const z = s.hazards;
    if (!isRec(z) || !isRec(z.crossings) || !Array.isArray(z.broken) || !isRec(z.avalanches)) bad('hazards');
    const hz = z as Record<string, unknown>;
    if (hz.onIce !== undefined && !isIdx(hz.onIce)) bad('hazards.onIce');
    if (!Object.values(hz.crossings as Record<string, unknown>).every(isIdx)) bad('hazards.crossings');
    if (!(hz.broken as unknown[]).every(isIdx)) bad('hazards.broken');
    for (const a of Object.values(hz.avalanches as Record<string, unknown>)) {
      if (!isRec(a) || !['warning', 'fallen'].includes(a.phase as string) || !isIdx(a.ticksLeft)) bad('hazards.avalanches');
    }
  }
}

/** 32-bit FNV-1a over UTF-16 code units, hex. */
export function hashString(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
