// OWNER: cloud (P2-8). Small local record of the sync settings and bookkeeping. Own storage key and
// schema, so no existing save format changes. Cloud sync defaults to OFF.
import type { KeyValueStorage } from '../persist/storage';
import type { CloudEnvelope } from './envelope';

export const CLOUD_STATE_KEY = 'cloud-sync';
export const CLOUD_BACKUP_KEY = 'cloud-backup';
export const CLOUD_STATE_VERSION = 1;

export interface CloudState {
  readonly version: number;
  readonly enabled: boolean;
  readonly deviceId: string | null;
  /** Checksum of the payload both sides agreed on at the last successful sync. */
  readonly baseChecksum: string | null;
  /** Checksum last seen on this device, and when it first differed from the one before. */
  readonly lastSeenChecksum: string | null;
  readonly localChangedAt: number | null;
  readonly lastSyncAt: number | null;
}

export const DEFAULT_CLOUD_STATE: CloudState = {
  version: CLOUD_STATE_VERSION,
  enabled: false,
  deviceId: null,
  baseChecksum: null,
  lastSeenChecksum: null,
  localChangedAt: null,
  lastSyncAt: null,
};

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 && v.length < 100 ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

export function parseCloudState(text: string | null): CloudState {
  if (text === null || text.length > 4096) return DEFAULT_CLOUD_STATE;
  try {
    const d: unknown = JSON.parse(text);
    if (!d || typeof d !== 'object' || Array.isArray(d)) return DEFAULT_CLOUD_STATE;
    const o = d as Record<string, unknown>;
    if (o.version !== CLOUD_STATE_VERSION) return DEFAULT_CLOUD_STATE;
    return {
      version: CLOUD_STATE_VERSION,
      enabled: o.enabled === true,
      deviceId: str(o.deviceId),
      baseChecksum: str(o.baseChecksum),
      lastSeenChecksum: str(o.lastSeenChecksum),
      localChangedAt: num(o.localChangedAt),
      lastSyncAt: num(o.lastSyncAt),
    };
  } catch {
    return DEFAULT_CLOUD_STATE;
  }
}

export interface CloudStateStore {
  load(): Promise<CloudState>;
  save(state: CloudState): Promise<boolean>;
  /** Keep a copy of this device's data before the cloud copy replaces it. */
  backup(env: CloudEnvelope): Promise<void>;
}

export function createCloudStateStore(storage: KeyValueStorage): CloudStateStore {
  return {
    async load() {
      try {
        return parseCloudState(await storage.get(CLOUD_STATE_KEY));
      } catch {
        return DEFAULT_CLOUD_STATE;
      }
    },
    async save(state) {
      try {
        await storage.set(CLOUD_STATE_KEY, JSON.stringify(state));
        return true;
      } catch {
        return false;
      }
    },
    async backup(env) {
      try {
        await storage.set(CLOUD_BACKUP_KEY, JSON.stringify(env));
      } catch {
        /* a full device must not block the choice the player made */
      }
    },
  };
}
