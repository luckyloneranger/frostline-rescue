// OWNER: level-editor (P2 stage B, P2-1)
// Editor drafts persistence: list / save / load / delete over an injectable string backend.
// The browser backend is a dedicated IndexedDB database (separate from the save game).
// Records are stored as JSON strings and re-checked with the strict level parser on load, so
// corrupt or tampered records are reported, never thrown. Quota failures are typed.
import type { LevelData } from '../contracts';
import { checkLevel, utf8ByteLength } from './io';
import { EDITOR_LIMITS, ID_PATTERN } from './limits';

/** String key-value backend. Implementations may throw or reject; the store catches everything. */
export interface DraftBackend {
  keys(): Promise<string[]>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export const DRAFT_RECORD_FORMAT = 'frostline-rescue-draft';
export const DRAFT_RECORD_VERSION = 1;
const KEY_PREFIX = 'draft:';

export interface DraftSummary {
  readonly id: string;
  readonly name: string;
  readonly updatedAt: number;
  readonly width: number;
  readonly height: number;
}

export interface Draft extends DraftSummary {
  readonly level: LevelData;
}

export type DraftErrorCode = 'quota' | 'unavailable' | 'corrupt' | 'not-found' | 'invalid' | 'too-large' | 'too-many';

export interface DraftError {
  readonly code: DraftErrorCode;
  /** i18n key: `editor.drafts.<code>`. */
  readonly key: string;
  readonly detail: string;
}

export type DraftResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: DraftError };

export interface DraftListing {
  readonly drafts: readonly DraftSummary[];
  /** Ids of records that failed to parse (kept in storage; the UI may offer delete). */
  readonly corruptIds: readonly string[];
}

export interface SaveDraftInput {
  /** Existing draft id to overwrite; omitted assigns `draft-<n>` deterministically. */
  readonly id?: string;
  readonly name: string;
  readonly level: LevelData;
}

export interface DraftStore {
  list(): Promise<DraftResult<DraftListing>>;
  save(input: SaveDraftInput): Promise<DraftResult<DraftSummary>>;
  load(id: string): Promise<DraftResult<Draft>>;
  delete(id: string): Promise<DraftResult<void>>;
}

export interface DraftStoreOptions {
  /** Clock for `updatedAt` (ms). Injected so tests are deterministic. Default Date.now. */
  readonly now?: () => number;
  readonly maxDrafts?: number;
}

const fail = <T>(code: DraftErrorCode, detail: string): DraftResult<T> => ({ ok: false, error: { code, key: `editor.drafts.${code}`, detail } });

const isQuota = (e: unknown): boolean => {
  const name = (e as { name?: unknown } | null)?.name;
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED' || (e as { code?: unknown } | null)?.code === 22;
};

interface DecodedRecord {
  readonly summary: DraftSummary;
  readonly level: LevelData;
}

function decode(id: string, raw: string): DecodedRecord | null {
  if (utf8ByteLength(raw) > EDITOR_LIMITS.maxImportBytes + 4096) return null;
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return null;
  }
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const allowed = new Set(['format', 'version', 'id', 'name', 'updatedAt', 'level']);
  if (Object.keys(o).some((k) => !allowed.has(k))) return null;
  if (o.format !== DRAFT_RECORD_FORMAT || o.version !== DRAFT_RECORD_VERSION || o.id !== id) return null;
  if (typeof o.name !== 'string' || o.name.length > EDITOR_LIMITS.maxDraftNameLength) return null;
  if (typeof o.updatedAt !== 'number' || !Number.isFinite(o.updatedAt)) return null;
  const checked = checkLevel(o.level);
  if (!checked.ok) return null;
  return { summary: { id, name: o.name, updatedAt: o.updatedAt, width: checked.level.width, height: checked.level.height }, level: checked.level };
}

export function createDraftStore(backend: DraftBackend, opts: DraftStoreOptions = {}): DraftStore {
  const now = opts.now ?? (() => Date.now());
  const maxDrafts = opts.maxDrafts ?? EDITOR_LIMITS.maxDrafts;
  const draftKeys = async (): Promise<string[]> => (await backend.keys()).filter((k) => k.startsWith(KEY_PREFIX)).map((k) => k.slice(KEY_PREFIX.length)).sort();

  return {
    async list() {
      try {
        const ids = await draftKeys();
        const drafts: DraftSummary[] = [];
        const corruptIds: string[] = [];
        for (const id of ids) {
          const raw = await backend.get(KEY_PREFIX + id);
          const rec = raw === null ? null : decode(id, raw);
          if (rec) drafts.push(rec.summary);
          else corruptIds.push(id);
        }
        drafts.sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1));
        return { ok: true, value: { drafts, corruptIds } };
      } catch (e) {
        return fail('unavailable', String((e as Error)?.message ?? e));
      }
    },

    async save(input) {
      try {
        const name = typeof input.name === 'string' ? input.name.trim() : '';
        if (name.length === 0 || name.length > EDITOR_LIMITS.maxDraftNameLength) return fail('invalid', `name must be 1..${EDITOR_LIMITS.maxDraftNameLength} chars`);
        const checked = checkLevel(input.level);
        if (!checked.ok) return fail('invalid', `${checked.error.path}: ${checked.error.detail}`);
        const ids = await draftKeys();
        let id = input.id;
        if (id !== undefined) {
          if (!ID_PATTERN.test(id)) return fail('invalid', 'bad draft id');
        } else {
          const used = new Set(ids);
          for (let n = 1; ; n++) if (!used.has(`draft-${n}`)) { id = `draft-${n}`; break; }
        }
        if (!ids.includes(id!) && ids.length >= maxDrafts) return fail('too-many', `at most ${maxDrafts} drafts`);
        const updatedAt = now();
        const raw = JSON.stringify({ format: DRAFT_RECORD_FORMAT, version: DRAFT_RECORD_VERSION, id, name, updatedAt, level: checked.level });
        if (utf8ByteLength(raw) > EDITOR_LIMITS.maxImportBytes) return fail('too-large', `draft exceeds ${EDITOR_LIMITS.maxImportBytes} bytes`);
        await backend.set(KEY_PREFIX + id, raw);
        return { ok: true, value: { id: id!, name, updatedAt, width: checked.level.width, height: checked.level.height } };
      } catch (e) {
        return isQuota(e) ? fail('quota', 'storage quota exceeded') : fail('unavailable', String((e as Error)?.message ?? e));
      }
    },

    async load(id) {
      try {
        if (typeof id !== 'string' || !ID_PATTERN.test(id)) return fail('not-found', 'bad draft id');
        const raw = await backend.get(KEY_PREFIX + id);
        if (raw === null) return fail('not-found', `no draft ${id}`);
        const rec = decode(id, raw);
        if (!rec) return fail('corrupt', `draft ${id} is unreadable`);
        return { ok: true, value: { ...rec.summary, level: rec.level } };
      } catch (e) {
        return fail('unavailable', String((e as Error)?.message ?? e));
      }
    },

    async delete(id) {
      try {
        if (typeof id !== 'string' || !ID_PATTERN.test(id)) return fail('not-found', 'bad draft id');
        if ((await backend.get(KEY_PREFIX + id)) === null) return fail('not-found', `no draft ${id}`);
        await backend.remove(KEY_PREFIX + id);
        return { ok: true, value: undefined };
      } catch (e) {
        return fail('unavailable', String((e as Error)?.message ?? e));
      }
    },
  };
}

/** In-memory backend for tests. `quotaBytes` makes `set` throw a QuotaExceededError past the cap. */
export function createMemoryDraftBackend(opts: { readonly quotaBytes?: number } = {}): DraftBackend & { readonly entries: Map<string, string> } {
  const entries = new Map<string, string>();
  return {
    entries,
    async keys() {
      return [...entries.keys()];
    },
    async get(key) {
      return entries.get(key) ?? null;
    },
    async set(key, value) {
      if (opts.quotaBytes !== undefined) {
        let used = 0;
        for (const [k, v] of entries) if (k !== key) used += utf8ByteLength(k) + utf8ByteLength(v);
        if (used + utf8ByteLength(key) + utf8ByteLength(value) > opts.quotaBytes) {
          const e = new Error('quota');
          e.name = 'QuotaExceededError';
          throw e;
        }
      }
      entries.set(key, value);
    },
    async remove(key) {
      entries.delete(key);
    },
  };
}

const IDB_STORE = 'drafts';

/** IndexedDB backend in its own database, so editor drafts never touch the save game. */
export function createIndexedDbDraftBackend(factory: IDBFactory, dbName = 'frostline-rescue-editor'): DraftBackend {
  let dbPromise: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    if (!dbPromise) {
      dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const req = factory.open(dbName, 1);
        req.onupgradeneeded = () => {
          if (!req.result.objectStoreNames.contains(IDB_STORE)) req.result.createObjectStore(IDB_STORE);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'));
        req.onblocked = () => reject(new Error('IndexedDB open blocked'));
      });
      dbPromise.catch(() => {
        dbPromise = null;
      });
    }
    return dbPromise;
  };
  const tx = async (mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest): Promise<unknown> => {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(IDB_STORE, mode);
      let result: unknown;
      const req = fn(t.objectStore(IDB_STORE));
      req.onsuccess = () => {
        result = req.result;
      };
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error ?? new Error('IndexedDB transaction failed'));
      t.onabort = () => reject(t.error ?? new Error('IndexedDB transaction aborted'));
    });
  };
  return {
    async keys() {
      const v = await tx('readonly', (s) => s.getAllKeys());
      return Array.isArray(v) ? v.filter((k): k is string => typeof k === 'string') : [];
    },
    async get(key) {
      const v = await tx('readonly', (s) => s.get(key));
      return typeof v === 'string' ? v : null;
    },
    async set(key, value) {
      await tx('readwrite', (s) => s.put(value, key));
    },
    async remove(key) {
      await tx('readwrite', (s) => s.delete(key));
    },
  };
}
