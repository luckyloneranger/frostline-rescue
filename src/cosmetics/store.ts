// OWNER: cosmetics (P2-7). Local persistence for the cosmetics inventory and loadout.
// Modular on purpose (a later cloud-saves step can sync it without touching the campaign save):
// its own storage key, its own schema version, and its own parse/serialize pair. It does not change
// any existing save format. Bad or oversized data falls back to defaults and never throws.
import type { KeyValueStorage } from '../persist/storage';
import { COSMETIC_CATALOGUE, COSMETIC_SLOTS, getCosmetic, isFree, type CosmeticSlot } from './catalogue';

export const COSMETICS_STORAGE_KEY = 'cosmetics';
export const COSMETICS_SCHEMA_VERSION = 1;
const MAX_TEXT = 8 * 1024;

export type Loadout = { readonly [S in CosmeticSlot]: string | null };

export interface CosmeticsState {
  /** Purchased item ids (free items are always owned and are not stored). */
  readonly owned: readonly string[];
  readonly equipped: Loadout;
}

export const EMPTY_LOADOUT: Loadout = { outfit: null, sled: null, camp: null };
export const DEFAULT_COSMETICS: CosmeticsState = { owned: [], equipped: EMPTY_LOADOUT };

export function isOwned(state: CosmeticsState, id: string): boolean {
  const i = getCosmetic(id);
  return i !== undefined && (isFree(i) || state.owned.includes(id));
}

/** Make a state valid: known ids only, no duplicates, equipped items owned and in the right slot. */
export function normalize(raw: { owned?: unknown; equipped?: unknown }): CosmeticsState {
  const owned: string[] = [];
  if (Array.isArray(raw.owned)) {
    for (const v of raw.owned) {
      if (typeof v !== 'string' || owned.includes(v)) continue;
      const i = getCosmetic(v);
      if (i && !isFree(i)) owned.push(v);
    }
  }
  const draft: CosmeticsState = { owned, equipped: EMPTY_LOADOUT };
  const eq: Record<CosmeticSlot, string | null> = { outfit: null, sled: null, camp: null };
  const src = raw.equipped && typeof raw.equipped === 'object' ? (raw.equipped as Record<string, unknown>) : {};
  for (const slot of COSMETIC_SLOTS) {
    const v = src[slot];
    if (typeof v === 'string' && getCosmetic(v)?.slot === slot && isOwned(draft, v)) eq[slot] = v;
  }
  return { owned: COSMETIC_CATALOGUE.filter((i) => owned.includes(i.id)).map((i) => i.id), equipped: eq };
}

export function serializeCosmetics(state: CosmeticsState): string {
  return JSON.stringify({ version: COSMETICS_SCHEMA_VERSION, owned: state.owned, equipped: state.equipped });
}

/** Parse stored text. Corrupt, oversized, unknown-version or non-object data gives the defaults. */
export function parseCosmetics(text: string | null): CosmeticsState {
  if (text === null || text.length > MAX_TEXT) return DEFAULT_COSMETICS;
  try {
    const data: unknown = JSON.parse(text);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return DEFAULT_COSMETICS;
    const d = data as { version?: unknown; owned?: unknown; equipped?: unknown };
    if (d.version !== COSMETICS_SCHEMA_VERSION) return DEFAULT_COSMETICS;
    return normalize(d);
  } catch {
    return DEFAULT_COSMETICS;
  }
}

export interface CosmeticsStore {
  load(): Promise<CosmeticsState>;
  /** Returns false when the write failed (quota, storage unavailable). */
  save(state: CosmeticsState): Promise<boolean>;
}

export function createCosmeticsStore(storage: KeyValueStorage): CosmeticsStore {
  return {
    async load() {
      try {
        return parseCosmetics(await storage.get(COSMETICS_STORAGE_KEY));
      } catch {
        return DEFAULT_COSMETICS;
      }
    },
    async save(state) {
      try {
        await storage.set(COSMETICS_STORAGE_KEY, serializeCosmetics(state));
        return true;
      } catch {
        return false;
      }
    },
  };
}
