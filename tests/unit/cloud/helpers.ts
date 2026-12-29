// Shared helpers for the P2-8 cloud tests: in-memory providers that count calls, and a fake device.
import {
  createCloudStateStore,
  createLocalData,
  createSyncEngine,
  type AuthProvider,
  type CloudPayload,
  type StorageProvider,
} from '../../../src/cloud';
import { parseCosmetics } from '../../../src/cosmetics';
import { createMemoryStorage, createSaveStore, DEFAULT_PROFILE, type ProfileData } from '../../../src/persist';

export const profileWith = (...ids: string[]): ProfileData => ({
  ...DEFAULT_PROFILE,
  completedLevels: ids,
  lastPlayedLevelId: ids[ids.length - 1] ?? null,
  levels: Object.fromEntries(ids.map((id) => [id, { completions: 1, bestTicks: 900, checkpointRetries: 0 }])),
});

export const payloadOf = (profile: ProfileData, owned: string[] = []): CloudPayload => ({
  profile,
  cosmetics: parseCosmetics(JSON.stringify({ version: 1, owned, equipped: {} })),
});

export function memoryCloud() {
  let text: string | null = null;
  let rev = 0;
  const calls = { signIn: 0, get: 0, put: 0 };
  let session: { token: string } | null = null;
  const auth: AuthProvider = {
    id: 'memory-test',
    configured: true,
    async signIn() {
      calls.signIn++;
      session = { token: 'FAKE-TEST-TOKEN-unit' };
      return { ok: true, session };
    },
    async signOut() {
      session = null;
    },
    current: () => session,
  };
  const storage: StorageProvider = {
    async get() {
      calls.get++;
      return { ok: true, save: text === null ? null : { text, revision: String(rev) } };
    },
    async put(_s, t, expected) {
      calls.put++;
      if (expected !== (text === null ? null : String(rev))) return { ok: false, reason: 'conflict' };
      text = t;
      rev++;
      return { ok: true, revision: String(rev) };
    },
  };
  return {
    auth,
    storage,
    calls,
    getText: (): string | null => text,
    setText(v: string | null): void {
      text = v;
      rev++;
    },
  };
}

export type MemoryCloud = ReturnType<typeof memoryCloud>;

export async function device(cloud: MemoryCloud, clock: { t: number }, id: string, enabled = true) {
  const kv = createMemoryStorage();
  const store = createSaveStore({ primary: createMemoryStorage() });
  const state = createCloudStateStore(kv);
  const local = createLocalData(store, kv);
  const engine = createSyncEngine({ auth: cloud.auth, storage: cloud.storage, local, state, now: () => clock.t, newId: () => id });
  await state.save({ ...(await state.load()), enabled });
  return {
    store,
    kv,
    state,
    engine,
    profile: async () => (await store.loadProfile()).value,
  };
}
