// Local mock cloud server for TESTS ONLY. It is started by a test, binds to 127.0.0.1 and nothing
// else (the host is not a parameter), picks a free port, and is closed by the test. Tokens are fake,
// random per start and never written anywhere. It is not a real provider and holds no credentials.
import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

const HOST = '127.0.0.1';
const MAX_BODY = 1024 * 1024;

export interface MockRequestLog {
  readonly method: string;
  readonly path: string;
  readonly authorized: boolean;
}

export interface MockCloud {
  readonly host: typeof HOST;
  readonly port: number;
  readonly url: string;
  /** The fake token this server accepts. Obviously fake, generated at start. */
  readonly token: string;
  readonly requests: MockRequestLog[];
  /** The stored envelope text, or null when empty. */
  stored(): string | null;
  revision(): string | null;
  /** Put text in the store directly (simulates another device or a damaged copy). */
  seed(text: string | null): void;
  close(): Promise<void>;
}

export async function startMockCloud(): Promise<MockCloud> {
  const token = `FAKE-TEST-TOKEN-${randomBytes(8).toString('hex')}`;
  const requests: MockRequestLog[] = [];
  let text: string | null = null;
  let rev = 0;

  const send = (res: ServerResponse, status: number, body: unknown, origin: string | null): void => {
    const cors: Record<string, string> = origin
      ? { 'access-control-allow-origin': origin, vary: 'origin', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, PUT, POST, OPTIONS' }
      : {};
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors });
    res.end(JSON.stringify(body));
  };
  const readBody = (req: IncomingMessage): Promise<string | null> =>
    new Promise((resolve) => {
      let size = 0;
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => {
        size += c.length;
        if (size > MAX_BODY) {
          resolve(null);
          req.destroy();
          return;
        }
        chunks.push(c);
      });
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      req.on('error', () => resolve(null));
    });

  const server: Server = createServer((req, res) => {
    void (async () => {
      const path = (req.url ?? '/').split('?')[0] ?? '/';
      const method = req.method ?? 'GET';
      // Only pages served from loopback may call this server.
      const originHeader = req.headers.origin;
      const origin = typeof originHeader === 'string' && /^http:\/\/127\.0\.0\.1(:\d+)?$/.test(originHeader) ? originHeader : null;
      const authorized = req.headers.authorization === `Bearer ${token}`;
      requests.push({ method, path, authorized });
      if (method === 'OPTIONS') return send(res, 204, {}, origin);
      if (method === 'POST' && path === '/auth/test-token') return send(res, 200, { token }, origin);
      if (path !== '/save') return send(res, 404, { error: 'not found' }, origin);
      if (!authorized) return send(res, 401, { error: 'unauthorized' }, origin);
      if (method === 'GET') return text === null ? send(res, 404, { error: 'empty' }, origin) : send(res, 200, { text, revision: String(rev) }, origin);
      if (method === 'PUT') {
        const raw = await readBody(req);
        if (raw === null) return send(res, 413, { error: 'too large' }, origin);
        let body: { text?: unknown; expectedRevision?: unknown };
        try {
          body = JSON.parse(raw) as typeof body;
        } catch {
          return send(res, 400, { error: 'bad json' }, origin);
        }
        if (typeof body.text !== 'string') return send(res, 400, { error: 'bad body' }, origin);
        const expected = body.expectedRevision === null ? null : String(body.expectedRevision);
        const current = text === null ? null : String(rev);
        if (expected !== current) return send(res, 409, { error: 'revision mismatch' }, origin);
        text = body.text;
        rev += 1;
        return send(res, 200, { revision: String(rev) }, origin);
      }
      return send(res, 405, { error: 'method' }, origin);
    })();
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    // Port 0 asks the OS for a free port. The host is always the loopback address.
    server.listen({ host: HOST, port: 0 }, () => resolve());
  });
  const addr = server.address() as AddressInfo;
  if (addr.address !== HOST) {
    server.close();
    throw new Error(`mock cloud bound to ${addr.address}, expected ${HOST}`);
  }

  return {
    host: HOST,
    port: addr.port,
    url: `http://${HOST}:${addr.port}`,
    token,
    requests,
    stored: () => text,
    revision: () => (text === null ? null : String(rev)),
    seed(next) {
      text = next;
      if (next !== null) rev += 1;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}
