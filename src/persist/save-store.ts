// Local save store (spec 11.9): profile, settings and the in-progress run.
// - Two slots per kind: `<kind>` (latest) and `<kind>.prev` (last valid). A write first copies the
//   still-valid latest into `.prev`, then replaces latest with one atomic `set`. If latest is ever
//   unreadable, load falls back to `.prev` and reports a plain notice.
// - Never throws. Bad data falls back to the previous slot, then to defaults.
// - Storage is injected; settings may also mirror to a small localStorage fallback.
import type { Checkpoint } from '../contracts';
import {
  DEFAULT_PROFILE,
  DEFAULT_SETTINGS,
  MIGRATIONS,
  decodeEnvelope,
  encodeEnvelope,
  type Migration,
  type ProfileData,
  type RunData,
  type SaveKind,
  type SavePayloads,
  type SettingsData,
} from './schema';
import type { KeyValueStorage } from './storage';

export type SaveFailure = 'quota' | 'unavailable' | 'invalid';
export type SaveResult = { readonly ok: true } | { readonly ok: false; readonly reason: SaveFailure };

/** Which slot a load came from. */
export type LoadSource = 'latest' | 'previous' | 'fallback' | 'default' | 'none';

export interface LoadResult<T> {
  readonly value: T;
  readonly source: LoadSource;
  /** Plain-language explanation to show the player, set only when data was damaged. */
  readonly notice: string | null;
}

export const NOTICES = {
  runRecovered: 'Your latest save was damaged, so the game restored your last good save.',
  runLost: 'Your saved level could not be read, so it will start fresh.',
  profileRecovered: 'Your progress save was damaged, so the game restored your last good copy.',
  profileLost: 'Your progress could not be read, so it was reset.',
  settingsLost: 'Your settings could not be read, so the defaults are back.',
} as const;

export interface SaveStoreOptions {
  readonly primary: KeyValueStorage;
  /** Optional localStorage-backed store used only for settings (spec 11.9). */
  readonly settingsFallback?: KeyValueStorage;
  readonly migrations?: Readonly<Record<number, Migration>>;
}

export interface SaveStore {
  loadProfile(): Promise<LoadResult<ProfileData>>;
  saveProfile(profile: ProfileData): Promise<SaveResult>;
  loadSettings(): Promise<LoadResult<SettingsData>>;
  saveSettings(settings: SettingsData): Promise<SaveResult>;
  /** Value null means no run in progress. */
  loadRun(): Promise<LoadResult<RunData | null>>;
  /** Save progress (deposit, build, rescue, checkpoint, pause). Keeps the stored retry checkpoint unless one is given. */
  saveRun(levelId: string, current: Checkpoint, retry?: Checkpoint | null, map?: string): Promise<SaveResult>;
  /** Clear the in-progress run (level completed, restarted or abandoned). */
  clearRun(): Promise<SaveResult>;
  /** Reset progress: profile and run. Settings are kept. Requires explicit confirmation (spec 11.9). */
  resetProgress(confirmation: { readonly confirmed: boolean }): Promise<SaveResult>;
}

const PREV = '.prev';

function classify(err: unknown): SaveFailure {
  const name = (err as { name?: unknown } | null)?.name;
  const code = (err as { code?: unknown } | null)?.code;
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || code === 22 || code === 1014) return 'quota';
  return 'unavailable';
}

async function safeGet(storage: KeyValueStorage, key: string): Promise<{ ok: boolean; text: string | null }> {
  try {
    return { ok: true, text: await storage.get(key) };
  } catch {
    return { ok: false, text: null };
  }
}

export function createSaveStore(opts: SaveStoreOptions): SaveStore {
  const { primary, settingsFallback } = opts;
  const migrations = opts.migrations ?? MIGRATIONS;

  const readSlots = async <K extends SaveKind>(storage: KeyValueStorage, kind: K) => {
    const latest = await safeGet(storage, kind);
    const latestValue = decodeEnvelope(kind, latest.text, migrations);
    const prev = latestValue === null ? await safeGet(storage, kind + PREV) : { ok: true, text: null };
    const prevValue = latestValue === null ? decodeEnvelope(kind, prev.text, migrations) : null;
    return {
      reachable: latest.ok,
      latestPresent: latest.text !== null,
      prevPresent: prev.text !== null,
      latestValue,
      prevValue,
    };
  };

  /** Atomic two-slot write. Writes latest only after `.prev` holds a valid copy (or nothing valid exists). */
  const writeSlots = async <K extends SaveKind>(storage: KeyValueStorage, kind: K, payload: SavePayloads[K]): Promise<SaveResult> => {
    let encoded: string;
    try {
      encoded = encodeEnvelope(kind, payload);
    } catch {
      return { ok: false, reason: 'invalid' };
    }
    try {
      const current = await storage.get(kind);
      if (current !== null && current !== encoded && decodeEnvelope(kind, current, migrations) !== null) {
        await storage.set(kind + PREV, current);
      }
      await storage.set(kind, encoded);
      return { ok: true };
    } catch (err) {
      return { ok: false, reason: classify(err) };
    }
  };

  const removeSlots = async (storage: KeyValueStorage, kind: SaveKind): Promise<SaveResult> => {
    try {
      // Both at once, so a save made right after this one can never land between them.
      await Promise.all([storage.remove(kind), storage.remove(kind + PREV)]);
      return { ok: true };
    } catch (err) {
      return { ok: false, reason: classify(err) };
    }
  };

  const load = async <K extends SaveKind, D>(
    kind: K,
    fallbackValue: D,
    recovered: string,
    lost: string,
  ): Promise<LoadResult<SavePayloads[K] | D>> => {
    const s = await readSlots(primary, kind);
    if (s.latestValue !== null) return { value: s.latestValue, source: 'latest', notice: null };
    if (s.prevValue !== null) return { value: s.prevValue, source: 'previous', notice: recovered };
    const damaged = s.latestPresent || s.prevPresent;
    return { value: fallbackValue, source: damaged ? 'default' : 'none', notice: damaged ? lost : null };
  };

  return {
    loadProfile: () => load('profile', DEFAULT_PROFILE, NOTICES.profileRecovered, NOTICES.profileLost),
    saveProfile: (profile) => writeSlots(primary, 'profile', profile),

    async loadSettings() {
      const s = await readSlots(primary, 'settings');
      if (s.latestValue !== null) return { value: s.latestValue, source: 'latest', notice: null };
      if (s.prevValue !== null) return { value: s.prevValue, source: 'previous', notice: null };
      if (settingsFallback) {
        const f = await readSlots(settingsFallback, 'settings');
        const v = f.latestValue ?? f.prevValue;
        if (v !== null) return { value: v, source: 'fallback', notice: null };
      }
      const damaged = s.latestPresent || s.prevPresent;
      return { value: DEFAULT_SETTINGS, source: damaged ? 'default' : 'none', notice: damaged ? NOTICES.settingsLost : null };
    },
    async saveSettings(settings) {
      const main = await writeSlots(primary, 'settings', settings);
      const fb = settingsFallback ? await writeSlots(settingsFallback, 'settings', settings) : null;
      // Settings are saved if either store accepted them.
      return main.ok || fb?.ok ? { ok: true } : main;
    },

    loadRun: () => load('run', null, NOTICES.runRecovered, NOTICES.runLost),
    async saveRun(levelId, current, retry, map) {
      let keepRetry: Checkpoint | null = retry ?? null;
      if (retry === undefined) {
        const s = await readSlots(primary, 'run');
        const existing = s.latestValue ?? s.prevValue;
        keepRetry = existing && existing.levelId === levelId ? existing.retry : null;
      }
      const run: RunData = { levelId, current, retry: keepRetry, ...(map !== undefined ? { map } : {}) };
      // Refuse to persist something that would not load back.
      const roundTrip = decodeEnvelope('run', encodeEnvelope('run', run), migrations);
      if (roundTrip === null || (keepRetry !== null && roundTrip.retry === null)) return { ok: false, reason: 'invalid' };
      return writeSlots(primary, 'run', run);
    },
    clearRun: () => removeSlots(primary, 'run'),

    async resetProgress(confirmation) {
      if (confirmation?.confirmed !== true) return { ok: false, reason: 'invalid' };
      const a = await removeSlots(primary, 'run');
      const b = await removeSlots(primary, 'profile');
      return a.ok ? b : a;
    },
  };
}
