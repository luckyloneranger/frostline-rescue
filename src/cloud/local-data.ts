// OWNER: cloud (P2-8). Reads and writes the synced slice of the local data through the existing
// stores: the save store for the profile and the cosmetics format for the inventory.
import { COSMETICS_STORAGE_KEY, parseCosmetics, serializeCosmetics } from '../cosmetics/store';
import type { SaveStore } from '../persist/save-store';
import type { KeyValueStorage } from '../persist/storage';
import type { CloudPayload } from './envelope';

export interface LocalData {
  read(): Promise<CloudPayload>;
  /** Returns false when the device could not store the data. */
  write(payload: CloudPayload): Promise<boolean>;
}

export function createLocalData(store: SaveStore, cosmeticsKv: KeyValueStorage): LocalData {
  return {
    async read() {
      const profile = (await store.loadProfile()).value;
      let text: string | null = null;
      try {
        text = await cosmeticsKv.get(COSMETICS_STORAGE_KEY);
      } catch {
        text = null;
      }
      return { profile, cosmetics: parseCosmetics(text) };
    },
    async write(payload) {
      const saved = await store.saveProfile(payload.profile);
      if (!saved.ok) return false;
      try {
        await cosmeticsKv.set(COSMETICS_STORAGE_KEY, serializeCosmetics(payload.cosmetics));
        return true;
      } catch {
        return false;
      }
    },
  };
}
