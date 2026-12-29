// OWNER: cloud (P2-8). A small HTTP provider pair that talks to a LOOPBACK server only. It exists so
// the sync flow can be tested end to end against tests/mock-cloud. It is not a real cloud service,
// holds no credentials, and refuses any base URL that is not http://127.0.0.1:<port>.
import type { AuthProvider, AuthResult, AuthSession, GetResult, PutResult, StorageProvider } from './providers';
import { unconfiguredProviders, type CloudProviders } from './providers';

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export function loopbackBase(port: unknown): string | null {
  const n = typeof port === 'string' && /^\d{4,5}$/.test(port) ? Number(port) : typeof port === 'number' ? port : NaN;
  if (!Number.isInteger(n) || n < 1024 || n > 65535) return null;
  return `http://127.0.0.1:${n}`;
}

export function createHttpAuth(base: string, fetchFn: FetchFn): AuthProvider {
  let session: AuthSession | null = null;
  return {
    id: 'loopback-test',
    configured: true,
    async signIn(): Promise<AuthResult> {
      try {
        const res = await fetchFn(`${base}/auth/test-token`, { method: 'POST' });
        if (res.status === 401 || res.status === 403) return { ok: false, reason: 'denied' };
        if (!res.ok) return { ok: false, reason: 'unavailable' };
        const body = (await res.json()) as { token?: unknown };
        if (typeof body.token !== 'string' || body.token.length === 0) return { ok: false, reason: 'unavailable' };
        session = { token: body.token };
        return { ok: true, session };
      } catch {
        return { ok: false, reason: 'unavailable' };
      }
    },
    async signOut() {
      session = null;
    },
    current: () => session,
  };
}

export function createHttpStorage(base: string, fetchFn: FetchFn): StorageProvider {
  const headers = (s: AuthSession): Record<string, string> => ({ authorization: `Bearer ${s.token}` });
  return {
    async get(session): Promise<GetResult> {
      try {
        const res = await fetchFn(`${base}/save`, { headers: headers(session) });
        if (res.status === 404) return { ok: true, save: null };
        if (res.status === 401) return { ok: false, reason: 'unauthorized' };
        if (!res.ok) return { ok: false, reason: 'unavailable' };
        const body = (await res.json()) as { text?: unknown; revision?: unknown };
        if (typeof body.text !== 'string' || typeof body.revision !== 'string') return { ok: false, reason: 'unavailable' };
        return { ok: true, save: { text: body.text, revision: body.revision } };
      } catch {
        return { ok: false, reason: 'unavailable' };
      }
    },
    async put(session, text, expectedRevision): Promise<PutResult> {
      try {
        const res = await fetchFn(`${base}/save`, {
          method: 'PUT',
          headers: { ...headers(session), 'content-type': 'application/json' },
          body: JSON.stringify({ text, expectedRevision }),
        });
        if (res.status === 409) return { ok: false, reason: 'conflict' };
        if (res.status === 401) return { ok: false, reason: 'unauthorized' };
        if (res.status === 413) return { ok: false, reason: 'too-large' };
        if (!res.ok) return { ok: false, reason: 'unavailable' };
        const body = (await res.json()) as { revision?: unknown };
        if (typeof body.revision !== 'string') return { ok: false, reason: 'unavailable' };
        return { ok: true, revision: body.revision };
      } catch {
        return { ok: false, reason: 'unavailable' };
      }
    },
  };
}

/**
 * Pick providers for this page. Only a page served from 127.0.0.1 with `?cloudMock=<port>` gets the
 * loopback test provider (used by the e2e tests). Everything else, including every shipped build,
 * gets the fail-closed default until a real provider is chosen and configured.
 */
export function resolveCloudProviders(loc: { readonly hostname: string; readonly search: string }, fetchFn: FetchFn): CloudProviders {
  if (loc.hostname !== '127.0.0.1') return unconfiguredProviders();
  const base = loopbackBase(new URLSearchParams(loc.search).get('cloudMock'));
  if (base === null) return unconfiguredProviders();
  return { auth: createHttpAuth(base, fetchFn), storage: createHttpStorage(base, fetchFn) };
}
