// OWNER: cloud (P2-8). Local-first sync engine. The device copy is always the working copy; the cloud
// is only read or written when sync is ON, a provider is configured and the player is signed in.
// Nothing is ever overwritten silently: when both sides changed since the last agreed copy, sync stops
// with a conflict and the player picks keep device / keep cloud / keep newest.
import { createEnvelope, decodeCloudEnvelope, encodeCloudEnvelope, isPristine, payloadChecksum, type CloudEnvelope, type CloudPayload, type DecodeFailure } from './envelope';
import type { LocalData } from './local-data';
import type { AuthProvider, AuthSession, StorageProvider } from './providers';
import type { CloudState, CloudStateStore } from './state';

export type ConflictChoice = 'device' | 'cloud' | 'newest';

export interface CopySummary {
  readonly updatedAt: number;
  readonly levelsCompleted: number;
  readonly cosmeticsOwned: number;
}

export type SyncErrorReason = 'unauthorized' | 'unavailable' | 'too-large' | 'local-write';

export type SyncOutcome =
  | { readonly status: 'off' }
  /** No provider is configured: sync is disabled and no request was made. */
  | { readonly status: 'unavailable' }
  | { readonly status: 'signed-out' }
  | { readonly status: 'in-sync' }
  | { readonly status: 'uploaded' }
  | { readonly status: 'downloaded' }
  | { readonly status: 'conflict'; readonly device: CopySummary; readonly cloud: CopySummary }
  | { readonly status: 'remote-invalid'; readonly reason: DecodeFailure }
  | { readonly status: 'error'; readonly reason: SyncErrorReason };

export interface ResolveOutcome {
  readonly outcome: SyncOutcome;
  /** Which side was kept when the player chose "newest". */
  readonly kept?: 'device' | 'cloud';
}

export interface SyncEngineDeps {
  readonly auth: AuthProvider;
  readonly storage: StorageProvider;
  readonly local: LocalData;
  readonly state: CloudStateStore;
  readonly now?: () => number;
  readonly newId?: () => string;
}

export interface SyncEngine {
  sync(): Promise<SyncOutcome>;
  /** Record when the device data last changed. Local only: never makes a request, and does nothing while sync is off. */
  observeLocal(): Promise<void>;
  /** Apply the player's choice for the conflict last reported by `sync`. */
  resolve(choice: ConflictChoice): Promise<ResolveOutcome>;
}

const summarize = (p: CloudPayload, updatedAt: number): CopySummary => ({
  updatedAt,
  levelsCompleted: p.profile.completedLevels.length,
  cosmeticsOwned: p.cosmetics.owned.length,
});

function defaultId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `dev-${Math.floor(Math.random() * 1e12).toString(36)}-${Date.now().toString(36)}`;
}

export function createSyncEngine(deps: SyncEngineDeps): SyncEngine {
  const now = deps.now ?? Date.now;
  const newId = deps.newId ?? defaultId;
  /** The conflict last shown to the player: what was seen on both sides. */
  let pending: { local: CloudEnvelope; remote: CloudEnvelope; revision: string } | null = null;

  /** Check the gates that must hold before any request: ON, configured, signed in. */
  async function gate(): Promise<{ state: CloudState; session: AuthSession } | SyncOutcome> {
    const state = await deps.state.load();
    if (!state.enabled) return { status: 'off' };
    if (!deps.auth.configured) return { status: 'unavailable' };
    const session = deps.auth.current();
    if (session === null) return { status: 'signed-out' };
    return { state, session };
  }

  /** Read the device data and track when it last changed. */
  async function readLocal(state: CloudState): Promise<{ state: CloudState; env: CloudEnvelope }> {
    const payload = await deps.local.read();
    const ck = payloadChecksum(payload);
    let next = state;
    if (next.deviceId === null) next = { ...next, deviceId: newId() };
    if (next.lastSeenChecksum !== ck || next.localChangedAt === null) next = { ...next, lastSeenChecksum: ck, localChangedAt: now() };
    if (next !== state) await deps.state.save(next);
    return { state: next, env: createEnvelope(payload, next.deviceId ?? 'unknown', next.localChangedAt ?? now()) };
  }

  async function markAgreed(state: CloudState, env: CloudEnvelope): Promise<void> {
    await deps.state.save({ ...state, baseChecksum: env.checksum, lastSeenChecksum: env.checksum, localChangedAt: env.updatedAt, lastSyncAt: now() });
  }

  async function upload(state: CloudState, session: AuthSession, local: CloudEnvelope, expected: string | null): Promise<SyncOutcome | 'changed'> {
    const res = await deps.storage.put(session, encodeCloudEnvelope(local), expected);
    if (res.ok) {
      await markAgreed(state, local);
      return { status: 'uploaded' };
    }
    if (res.reason === 'conflict') return 'changed';
    return { status: 'error', reason: res.reason };
  }

  async function download(state: CloudState, remote: CloudEnvelope): Promise<SyncOutcome> {
    const ok = await deps.local.write(remote.payload);
    if (!ok) return { status: 'error', reason: 'local-write' };
    await markAgreed(state, remote);
    return { status: 'downloaded' };
  }

  async function run(retry: boolean): Promise<SyncOutcome> {
    pending = null;
    const g = await gate();
    if ('status' in g) return g;
    const { session } = g;
    const read = await readLocal(g.state);
    const state = read.state;
    const local = read.env;

    const got = await deps.storage.get(session);
    if (!got.ok) return { status: 'error', reason: got.reason };
    if (got.save === null) {
      const up = await upload(state, session, local, null);
      if (up === 'changed') return retry ? run(false) : { status: 'error', reason: 'unavailable' };
      return up;
    }

    const decoded = decodeCloudEnvelope(got.save.text);
    // A cloud copy this build cannot read is never replaced and never applied.
    if (!decoded.ok) return { status: 'remote-invalid', reason: decoded.reason };
    const remote = decoded.envelope;

    if (remote.checksum === local.checksum) {
      await markAgreed(state, local);
      return { status: 'in-sync' };
    }
    const base = state.baseChecksum;
    const pristine = isPristine(local.payload);
    const localChanged = !pristine && local.checksum !== base;
    const remoteChanged = remote.checksum !== base;

    if (!localChanged && remoteChanged) return download(state, remote);
    if (localChanged && !remoteChanged) {
      const up = await upload(state, session, local, got.save.revision);
      if (up === 'changed') return retry ? run(false) : { status: 'error', reason: 'unavailable' };
      return up;
    }
    pending = { local, remote, revision: got.save.revision };
    return { status: 'conflict', device: summarize(local.payload, local.updatedAt), cloud: summarize(remote.payload, remote.updatedAt) };
  }

  return {
    sync: () => run(true),

    async observeLocal() {
      const state = await deps.state.load();
      if (state.enabled) await readLocal(state);
    },

    async resolve(choice) {
      const seen = pending;
      if (seen === null) return { outcome: await run(true) };
      const g = await gate();
      if ('status' in g) return { outcome: g };
      // Look again: if the cloud copy changed since the player saw the conflict, ask again.
      const read = await readLocal(g.state);
      const got = await deps.storage.get(g.session);
      if (!got.ok) return { outcome: { status: 'error', reason: got.reason } };
      const decoded = got.save ? decodeCloudEnvelope(got.save.text) : null;
      if (got.save === null || decoded === null || !decoded.ok) return { outcome: await run(true) };
      if (got.save.revision !== seen.revision || read.env.checksum !== seen.local.checksum) return { outcome: await run(true) };

      const local = read.env;
      const remote = decoded.envelope;
      const kept: 'device' | 'cloud' = choice === 'newest' ? (local.updatedAt > remote.updatedAt ? 'device' : 'cloud') : choice;
      pending = null;
      if (kept === 'device') {
        const up = await upload(read.state, g.session, local, got.save.revision);
        if (up === 'changed') return { outcome: await run(true), kept };
        return { outcome: up, kept };
      }
      await deps.state.backup(local);
      return { outcome: await download(read.state, remote), kept };
    },
  };
}
