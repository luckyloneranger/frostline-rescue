// P2-8 cloud saves: the loopback-only mock server, source hygiene and the English/Spanish strings.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createHttpAuth, createHttpStorage } from '../../../src/cloud';
import { CLOUD_KEYS, CLOUD_STRINGS_EN, CLOUD_STRINGS_ES, statusKey } from '../../../src/cloud/ui';
import { validateCatalog } from '../../../src/i18n/catalog';
import { startMockCloud, type MockCloud } from '../../mock-cloud/server';

describe('mock cloud server (tests only)', () => {
  let mock: MockCloud | null = null;
  afterEach(async () => {
    await mock?.close();
    mock = null;
  });

  it('binds to 127.0.0.1 on a free port, with a fake generated token', async () => {
    mock = await startMockCloud();
    expect(mock.host).toBe('127.0.0.1');
    expect(mock.url).toBe(`http://127.0.0.1:${mock.port}`);
    expect(mock.port).toBeGreaterThan(1023);
    expect(mock.token).toMatch(/^FAKE-TEST-TOKEN-[0-9a-f]{16}$/);
    const other = await startMockCloud();
    expect(other.port).not.toBe(mock.port);
    expect(other.token).not.toBe(mock.token);
    await other.close();
  });

  it('serves the http providers: auth, empty get, guarded put, revision conflict, bad token', async () => {
    mock = await startMockCloud();
    const auth = createHttpAuth(mock.url, fetch);
    const storage = createHttpStorage(mock.url, fetch);
    const session = await auth.signIn();
    expect(session.ok && session.session.token).toBe(mock.token);
    if (!session.ok) return;
    expect(await storage.get(session.session)).toEqual({ ok: true, save: null });
    expect(await storage.get({ token: 'FAKE-TEST-TOKEN-wrong' })).toEqual({ ok: false, reason: 'unauthorized' });
    expect((await storage.put(session.session, 'one', null)).ok).toBe(true);
    expect(await storage.put(session.session, 'two', null)).toEqual({ ok: false, reason: 'conflict' });
    expect(await storage.get(session.session)).toMatchObject({ ok: true, save: { text: 'one' } });
  });

  it('the test source fixes the host to loopback and never binds a wildcard', () => {
    const src = readFileSync(join(__dirname, '../../mock-cloud/server.ts'), 'utf8');
    expect(src).toContain("const HOST = '127.0.0.1'");
    expect(src).not.toMatch(/0\.0\.0\.0|'::'|"::"/);
  });
});

describe('cloud code has no provider SDK, no secrets and no third-party URL', () => {
  const files: string[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name));
      else if (e.name.endsWith('.ts')) files.push(join(d, e.name));
    }
  };
  walk(join(__dirname, '../../../src/cloud'));
  it('scans clean', () => {
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) {
      const s = readFileSync(f, 'utf8');
      expect(s, f).not.toMatch(/https?:\/\/(?!127\.0\.0\.1)/);
      expect(s, f).not.toMatch(/firebase|aws-sdk|amazonaws|googleapis|supabase|apikey|client_secret/i);
      expect(s, f).not.toMatch(/0\.0\.0\.0/);
    }
  });
});

describe('cloud strings', () => {
  it('every key exists in English and Spanish and the catalogue validates', () => {
    expect(CLOUD_KEYS.length).toBeGreaterThan(20);
    expect(Object.keys(CLOUD_STRINGS_ES).sort()).toEqual(Object.keys(CLOUD_STRINGS_EN).sort());
    expect(validateCatalog()).toEqual([]);
  });
  it('the status line names a message for every phase', () => {
    const base = { enabled: true, configured: true, signedIn: false, last: { status: 'idle' as const }, conflict: null, keptSide: null };
    for (const phase of ['off', 'unavailable', 'signed-out', 'ready', 'busy', 'conflict'] as const) {
      expect(statusKey({ ...base, phase })).toMatch(/^cloud\./);
    }
  });
});
