// OWNER: cosmetics (P2-7). Inventory, equip rules and the test purchase flow. UI and renderer talk
// to this service; it never reads or writes simulation state.
import { cosmeticByProduct, getCosmetic, type CosmeticItem, type CosmeticSlot } from './catalogue';
import type { PurchaseProvider } from './provider';
import { DEFAULT_COSMETICS, createCosmeticsStore, isOwned, type CosmeticsState, type CosmeticsStore } from './store';
import type { KeyValueStorage } from '../persist/storage';

export type EquipResult = { readonly ok: true } | { readonly ok: false; readonly reason: 'unknown' | 'not-owned' };

export type PurchaseOutcome =
  | { readonly status: 'success'; readonly itemId: string; readonly saved: boolean }
  | { readonly status: 'cancelled' }
  | { readonly status: 'already-owned' }
  | { readonly status: 'failed'; readonly reason: string }
  | { readonly status: 'unknown-item' };

/** Texture keys the renderer should draw instead of the default art (null = default). */
export interface RenderCosmetics {
  readonly outfit: string | null;
  readonly sled: string | null;
  readonly camp: string | null;
}

export const NO_RENDER_COSMETICS: RenderCosmetics = { outfit: null, sled: null, camp: null };

export interface CosmeticsService {
  readonly provider: PurchaseProvider;
  readonly state: CosmeticsState;
  /** Stable object identity until the loadout changes (cheap to pass to the renderer every frame). */
  readonly render: RenderCosmetics;
  load(): Promise<void>;
  owns(id: string): boolean;
  equip(id: string): Promise<EquipResult>;
  unequip(slot: CosmeticSlot): Promise<void>;
  purchase(id: string): Promise<PurchaseOutcome>;
  subscribe(fn: () => void): () => void;
}

export interface CosmeticsServiceDeps {
  readonly store?: CosmeticsStore;
  readonly storage?: KeyValueStorage;
  readonly provider: PurchaseProvider;
}

export function createCosmeticsService(deps: CosmeticsServiceDeps): CosmeticsService {
  const store = deps.store ?? (deps.storage ? createCosmeticsStore(deps.storage) : { load: async () => DEFAULT_COSMETICS, save: async () => true });
  let state: CosmeticsState = DEFAULT_COSMETICS;
  let render: RenderCosmetics = NO_RENDER_COSMETICS;
  let busy = false;
  const listeners = new Set<() => void>();

  const texture = (id: string | null): string | null => (id === null ? null : (getCosmetic(id)?.texture ?? null));
  const commit = (next: CosmeticsState): void => {
    state = next;
    render = {
      outfit: texture(next.equipped.outfit),
      sled: texture(next.equipped.sled),
      camp: texture(next.equipped.camp),
    };
    for (const fn of [...listeners]) fn();
  };

  const svc: CosmeticsService = {
    provider: deps.provider,
    get state() {
      return state;
    },
    get render() {
      return render;
    },
    async load() {
      commit(await store.load());
    },
    owns: (id) => isOwned(state, id),
    async equip(id) {
      const it = getCosmetic(id);
      if (!it) return { ok: false, reason: 'unknown' };
      if (!isOwned(state, id)) return { ok: false, reason: 'not-owned' };
      commit({ ...state, equipped: { ...state.equipped, [it.slot]: id } });
      await store.save(state);
      return { ok: true };
    },
    async unequip(slot) {
      if (state.equipped[slot] === null) return;
      commit({ ...state, equipped: { ...state.equipped, [slot]: null } });
      await store.save(state);
    },
    async purchase(id) {
      const it: CosmeticItem | undefined = getCosmetic(id);
      if (!it || it.productId === null) return { status: 'unknown-item' };
      if (isOwned(state, id)) return { status: 'already-owned' };
      if (busy) return { status: 'failed', reason: 'busy' };
      busy = true;
      try {
        let result;
        try {
          result = await deps.provider.purchase({ productId: it.productId });
        } catch {
          return { status: 'failed', reason: 'provider-error' };
        }
        if (result.status === 'cancelled') return { status: 'cancelled' };
        if (result.status === 'failed') return { status: 'failed', reason: result.reason };
        // Never grant anything the provider did not confirm for exactly this product.
        if (result.status !== 'success' || result.productId !== it.productId || cosmeticByProduct(result.productId)?.id !== id) {
          return { status: 'failed', reason: 'product-mismatch' };
        }
        commit({ ...state, owned: [...state.owned, id] });
        const saved = await store.save(state);
        return { status: 'success', itemId: id, saved };
      } finally {
        busy = false;
      }
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
  return svc;
}
