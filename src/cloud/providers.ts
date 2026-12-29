// OWNER: cloud (P2-8). Provider-neutral interfaces. No provider SDK is bundled. The default auth
// provider FAILS CLOSED: with nothing configured, sync is unavailable and no request is ever made.

export interface AuthSession {
  /** Opaque bearer token. Kept in memory only, never written to storage. */
  readonly token: string;
}

export type AuthFailure = 'not-configured' | 'denied' | 'unavailable';
export type AuthResult = { readonly ok: true; readonly session: AuthSession } | { readonly ok: false; readonly reason: AuthFailure };

export interface AuthProvider {
  readonly id: string;
  /** False means no provider is set up: sync must stay disabled. */
  readonly configured: boolean;
  signIn(): Promise<AuthResult>;
  signOut(): Promise<void>;
  current(): AuthSession | null;
}

export interface RemoteSave {
  readonly text: string;
  /** Opaque version of the stored copy, used to refuse overwriting a copy this device has not seen. */
  readonly revision: string;
}

export type GetResult = { readonly ok: true; readonly save: RemoteSave | null } | { readonly ok: false; readonly reason: 'unauthorized' | 'unavailable' };
export type PutResult =
  | { readonly ok: true; readonly revision: string }
  | { readonly ok: false; readonly reason: 'unauthorized' | 'conflict' | 'too-large' | 'unavailable' };

export interface StorageProvider {
  get(session: AuthSession): Promise<GetResult>;
  /** Writes only if the stored revision still equals `expectedRevision` (null means no copy yet). */
  put(session: AuthSession, text: string, expectedRevision: string | null): Promise<PutResult>;
}

/** Fail-closed default: never signs in, never has a session. */
export function createUnconfiguredAuth(): AuthProvider {
  return {
    id: 'none',
    configured: false,
    async signIn() {
      return { ok: false, reason: 'not-configured' };
    },
    async signOut() {},
    current: () => null,
  };
}

/** Storage that refuses every call. Paired with the unconfigured auth. */
export function createUnconfiguredStorage(): StorageProvider {
  return {
    async get() {
      return { ok: false, reason: 'unavailable' };
    },
    async put() {
      return { ok: false, reason: 'unavailable' };
    },
  };
}

export interface CloudProviders {
  readonly auth: AuthProvider;
  readonly storage: StorageProvider;
}

export function unconfiguredProviders(): CloudProviders {
  return { auth: createUnconfiguredAuth(), storage: createUnconfiguredStorage() };
}
