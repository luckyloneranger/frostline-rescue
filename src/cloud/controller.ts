// OWNER: cloud (P2-8). Presentation-neutral controller the settings panel binds to. It holds the
// visible status, runs sync only when the player asks (or turns sync on / signs in), and never starts
// a request while sync is OFF.
import type { ConflictChoice, CopySummary, SyncEngine, SyncOutcome } from './sync';
import type { AuthProvider } from './providers';
import type { CloudStateStore } from './state';

export type CloudPhase = 'off' | 'unavailable' | 'signed-out' | 'ready' | 'busy' | 'conflict';

export interface CloudView {
  readonly phase: CloudPhase;
  readonly enabled: boolean;
  readonly configured: boolean;
  readonly signedIn: boolean;
  /** Result of the last action, for the status line. */
  readonly last: SyncOutcome | { readonly status: 'auth-denied' } | { readonly status: 'auth-unavailable' } | { readonly status: 'idle' };
  readonly conflict: { readonly device: CopySummary; readonly cloud: CopySummary } | null;
  readonly keptSide: 'device' | 'cloud' | null;
}

export interface CloudController {
  view(): CloudView;
  subscribe(fn: () => void): () => void;
  load(): Promise<void>;
  setEnabled(on: boolean): Promise<void>;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
  syncNow(): Promise<void>;
  resolve(choice: ConflictChoice): Promise<void>;
}

export interface CloudControllerDeps {
  readonly auth: AuthProvider;
  readonly engine: SyncEngine;
  readonly state: CloudStateStore;
  /** Called after the cloud copy replaced local data, so the app reloads what it holds in memory. */
  readonly onApplied: () => void;
}

export function createCloudController(deps: CloudControllerDeps): CloudController {
  let enabled = false;
  let busy = false;
  let last: CloudView['last'] = { status: 'idle' };
  let conflict: CloudView['conflict'] = null;
  let keptSide: CloudView['keptSide'] = null;
  const subs = new Set<() => void>();
  const emit = (): void => subs.forEach((f) => f());

  const view = (): CloudView => {
    const signedIn = deps.auth.current() !== null;
    let phase: CloudPhase = 'ready';
    if (busy) phase = 'busy';
    else if (!enabled) phase = 'off';
    else if (!deps.auth.configured) phase = 'unavailable';
    else if (conflict) phase = 'conflict';
    else if (!signedIn) phase = 'signed-out';
    return { phase, enabled, configured: deps.auth.configured, signedIn, last, conflict, keptSide };
  };

  const apply = (o: SyncOutcome, kept: 'device' | 'cloud' | null = null): void => {
    last = o;
    keptSide = kept;
    conflict = o.status === 'conflict' ? { device: o.device, cloud: o.cloud } : null;
  };

  const guarded = async (fn: () => Promise<void>): Promise<void> => {
    if (busy) return;
    busy = true;
    emit();
    try {
      await fn();
    } finally {
      busy = false;
      emit();
    }
  };

  return {
    view,
    subscribe(fn) {
      subs.add(fn);
      return () => void subs.delete(fn);
    },
    async load() {
      enabled = (await deps.state.load()).enabled;
      emit();
    },
    async setEnabled(on) {
      const s = await deps.state.load();
      await deps.state.save({ ...s, enabled: on });
      enabled = on;
      conflict = null;
      keptSide = null;
      last = { status: 'idle' };
      emit();
      // Turning sync on only syncs when a provider exists and the player is already signed in.
      if (on && deps.auth.configured && deps.auth.current() !== null) await this.syncNow();
    },
    async signIn() {
      if (!enabled) return;
      await guarded(async () => {
        const r = await deps.auth.signIn();
        if (!r.ok) {
          last = r.reason === 'denied' ? { status: 'auth-denied' } : r.reason === 'unavailable' ? { status: 'auth-unavailable' } : { status: 'unavailable' };
          return;
        }
        const o = await deps.engine.sync();
        apply(o);
        if (o.status === 'downloaded') deps.onApplied();
      });
    },
    async signOut() {
      await deps.auth.signOut();
      conflict = null;
      last = { status: 'idle' };
      emit();
    },
    async syncNow() {
      await guarded(async () => {
        const o = await deps.engine.sync();
        apply(o);
        if (o.status === 'downloaded') deps.onApplied();
      });
    },
    async resolve(choice) {
      await guarded(async () => {
        const r = await deps.engine.resolve(choice);
        apply(r.outcome, r.kept ?? null);
        if (r.outcome.status === 'downloaded') deps.onApplied();
      });
    },
  };
}
