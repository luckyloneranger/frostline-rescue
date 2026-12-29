// OWNER: cloud (P2-8). Versioned cloud-save envelope. Pure: no storage, no network, never throws on
// bad input (decode returns a reason). The payload reuses the local save validators and the
// cosmetics normaliser, so it adds no new save format on the device; only the cloud copy is wrapped.
import { hashString } from '../sim';
import { parseCosmetics, serializeCosmetics, type CosmeticsState } from '../cosmetics/store';
import { DEFAULT_PROFILE, validateProfile, type ProfileData } from '../persist/schema';

export const CLOUD_SCHEMA_VERSION = 1;
/** Largest envelope text accepted from the cloud, in UTF-16 code units. */
export const MAX_ENVELOPE_CHARS = 512 * 1024;

/** What is synced: campaign progress and the cosmetics inventory. Settings and the in-progress run stay on the device. */
export interface CloudPayload {
  readonly profile: ProfileData;
  readonly cosmetics: CosmeticsState;
}

export interface CloudEnvelope {
  readonly schemaVersion: number;
  readonly deviceId: string;
  /** Milliseconds since the epoch of the last change to the payload on the device that wrote it. */
  readonly updatedAt: number;
  readonly payload: CloudPayload;
  readonly checksum: string;
}

export type DecodeFailure = 'malformed' | 'unknown-version' | 'checksum-mismatch' | 'too-large';
export type DecodeResult = { readonly ok: true; readonly envelope: CloudEnvelope } | { readonly ok: false; readonly reason: DecodeFailure };

/** JSON with sorted object keys, so equal data always gives equal text. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    const keys = Object.keys(o).filter((k) => o[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function payloadChecksum(payload: CloudPayload): string {
  const text = canonicalJson(payload);
  return `${hashString(text)}-${text.length.toString(16)}`;
}

/** Make a payload valid: profile through the save validator, cosmetics through the cosmetics parser. */
export function normalizePayload(raw: unknown): CloudPayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as { profile?: unknown; cosmetics?: unknown };
  const profile = validateProfile(r.profile);
  if (profile === null) return null;
  if (!r.cosmetics || typeof r.cosmetics !== 'object' || Array.isArray(r.cosmetics)) return null;
  const c = r.cosmetics as { owned?: unknown; equipped?: unknown };
  // Round trip through the cosmetics format so unknown ids and unowned equips are dropped.
  const cosmetics = parseCosmetics(JSON.stringify({ version: 1, owned: c.owned, equipped: c.equipped }));
  return { profile, cosmetics };
}

export function isPristine(p: CloudPayload): boolean {
  return (
    p.profile.completedLevels.length === 0 &&
    Object.keys(p.profile.levels).length === 0 &&
    p.cosmetics.owned.length === 0 &&
    Object.values(p.cosmetics.equipped).every((v) => v === null)
  );
}

export function emptyPayload(): CloudPayload {
  return { profile: DEFAULT_PROFILE, cosmetics: parseCosmetics(null) };
}

export function createEnvelope(payload: CloudPayload, deviceId: string, updatedAt: number): CloudEnvelope {
  return { schemaVersion: CLOUD_SCHEMA_VERSION, deviceId, updatedAt, payload, checksum: payloadChecksum(payload) };
}

export function encodeCloudEnvelope(env: CloudEnvelope): string {
  return JSON.stringify(env);
}

/** Parse and validate cloud text. Rejects malformed data, unknown versions and checksum mismatches. */
export function decodeCloudEnvelope(text: string | null): DecodeResult {
  if (typeof text !== 'string') return { ok: false, reason: 'malformed' };
  if (text.length > MAX_ENVELOPE_CHARS) return { ok: false, reason: 'too-large' };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { ok: false, reason: 'malformed' };
  const d = data as Record<string, unknown>;
  if (typeof d.schemaVersion !== 'number' || !Number.isInteger(d.schemaVersion) || d.schemaVersion < 1) return { ok: false, reason: 'malformed' };
  if (d.schemaVersion !== CLOUD_SCHEMA_VERSION) return { ok: false, reason: 'unknown-version' };
  if (typeof d.deviceId !== 'string' || d.deviceId.length < 1 || d.deviceId.length > 64) return { ok: false, reason: 'malformed' };
  if (typeof d.updatedAt !== 'number' || !Number.isFinite(d.updatedAt) || d.updatedAt < 0) return { ok: false, reason: 'malformed' };
  if (typeof d.checksum !== 'string') return { ok: false, reason: 'malformed' };
  const payload = normalizePayload(d.payload);
  if (payload === null) return { ok: false, reason: 'malformed' };
  // The checksum covers the payload as sent; a changed value means damage in transit or storage.
  if (d.checksum !== payloadChecksum(payload)) return { ok: false, reason: 'checksum-mismatch' };
  return { ok: true, envelope: { schemaVersion: CLOUD_SCHEMA_VERSION, deviceId: d.deviceId, updatedAt: d.updatedAt, payload, checksum: d.checksum } };
}

export { serializeCosmetics };
