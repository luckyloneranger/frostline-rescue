// Key-value storage adapters for local saves (spec 11.9).
// Every adapter stores one string per key; a single `set` is the unit of atomicity.
// Adapters may throw (quota, unavailable); the save store catches everything.

export interface KeyValueStorage {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export class StorageQuotaError extends Error {
  override readonly name = 'QuotaExceededError';
  constructor(message = 'Storage quota exceeded') {
    super(message);
  }
}

export interface MemoryStorageOptions {
  /** Total UTF-16 code units allowed across keys + values; writes beyond throw StorageQuotaError. */
  readonly quotaChars?: number;
}

/** In-memory storage for tests and as a last-resort session store. */
export interface MemoryStorage extends KeyValueStorage {
  readonly entries: Map<string, string>;
}

export function createMemoryStorage(opts: MemoryStorageOptions = {}): MemoryStorage {
  const entries = new Map<string, string>();
  const used = (): number => {
    let n = 0;
    for (const [k, v] of entries) n += k.length + v.length;
    return n;
  };
  return {
    entries,
    async get(key) {
      return entries.has(key) ? (entries.get(key) as string) : null;
    },
    async set(key, value) {
      if (opts.quotaChars !== undefined) {
        const prev = entries.get(key);
        const next = used() - (prev === undefined ? 0 : key.length + prev.length) + key.length + value.length;
        if (next > opts.quotaChars) throw new StorageQuotaError();
      }
      entries.set(key, value);
    },
    async remove(key) {
      entries.delete(key);
    },
  };
}

/** Minimal synchronous Web Storage surface (window.localStorage). */
export interface SyncStringStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Wraps localStorage. Spec 11.9 allows this only as the settings fallback. */
export function createLocalStorageAdapter(ls: SyncStringStorage, prefix = 'frostline:'): KeyValueStorage {
  return {
    async get(key) {
      return ls.getItem(prefix + key);
    },
    async set(key, value) {
      ls.setItem(prefix + key, value);
    },
    async remove(key) {
      ls.removeItem(prefix + key);
    },
  };
}

const IDB_STORE = 'kv';

/** IndexedDB key-value adapter. Each `set` is one readwrite transaction, so it is atomic. */
export function createIndexedDbStorage(factory: IDBFactory, dbName = 'frostline-rescue'): KeyValueStorage {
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
      // Allow a later retry if opening failed.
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
