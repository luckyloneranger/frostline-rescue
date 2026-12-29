// P2-8 cloud saves: envelope versioning and rejection, fail-closed auth, off by default.
import { describe, expect, it } from 'vitest';
import {
  CLOUD_SCHEMA_VERSION,
  canonicalJson,
  createCloudController,
  createCloudStateStore,
  createEnvelope,
  createLocalData,
  createSyncEngine,
  createUnconfiguredAuth,
  decodeCloudEnvelope,
  encodeCloudEnvelope,
  loopbackBase,
  payloadChecksum,
  resolveCloudProviders,
  unconfiguredProviders,
  type StorageProvider,
} from '../../../src/cloud';
import { createMemoryStorage, createSaveStore } from '../../../src/persist';
import { device, memoryCloud, payloadOf, profileWith } from './helpers';

describe('cloud envelope', () => {
  const payload = payloadOf(profileWith('level-1'), ['outfit-aurora']);
  const env = createEnvelope(payload, 'dev-a', 1000);

  it('round-trips with schema version, device id, timestamp, payload and checksum', () => {
    const res = decodeCloudEnvelope(encodeCloudEnvelope(env));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.envelope.schemaVersion).toBe(CLOUD_SCHEMA_VERSION);
    expect(res.envelope.deviceId).toBe('dev-a');
    expect(res.envelope.updatedAt).toBe(1000);
    expect(res.envelope.payload.profile.completedLevels).toEqual(['level-1']);
    expect(res.envelope.payload.cosmetics.owned).toEqual(['outfit-aurora']);
    expect(res.envelope.checksum).toBe(payloadChecksum(payload));
  });

  it('checksum does not depend on key order', () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe(canonicalJson({ a: [2, { c: 2, d: 1 }], b: 1 }));
  });

  it('rejects unknown versions', () => {
    for (const v of [2, 99]) expect(decodeCloudEnvelope(JSON.stringify({ ...env, schemaVersion: v }))).toEqual({ ok: false, reason: 'unknown-version' });
  });

  it('rejects malformed envelopes without throwing', () => {
    const bad: (string | null)[] = [
      null, '', 'not json', '[]', '"x"', 'null', '{}',
      JSON.stringify({ ...env, schemaVersion: '1' }),
      JSON.stringify({ ...env, schemaVersion: 1.5 }),
      JSON.stringify({ ...env, deviceId: '' }),
      JSON.stringify({ ...env, deviceId: 7 }),
      JSON.stringify({ ...env, updatedAt: -1 }),
      JSON.stringify({ ...env, updatedAt: 'now' }),
      JSON.stringify({ ...env, checksum: 5 }),
      JSON.stringify({ ...env, payload: null }),
      JSON.stringify({ ...env, payload: { profile: { completedLevels: 'x' }, cosmetics: {} } }),
      JSON.stringify({ ...env, payload: { profile: env.payload.profile } }),
    ];
    for (const text of bad) expect(decodeCloudEnvelope(text).ok, String(text)).toBe(false);
    expect(decodeCloudEnvelope('x'.repeat(600 * 1024))).toEqual({ ok: false, reason: 'too-large' });
  });

  it('rejects a payload that was changed after the checksum was made', () => {
    const tampered = { ...env, payload: payloadOf(profileWith('level-1', 'level-2')) };
    expect(decodeCloudEnvelope(JSON.stringify(tampered))).toEqual({ ok: false, reason: 'checksum-mismatch' });
  });
});

describe('auth stub fails closed', () => {
  it('has no provider, cannot sign in and never has a session', async () => {
    const auth = createUnconfiguredAuth();
    expect(auth.configured).toBe(false);
    expect(await auth.signIn()).toEqual({ ok: false, reason: 'not-configured' });
    expect(auth.current()).toBeNull();
  });

  it('with nothing configured, a sync reports unavailable and makes no request', async () => {
    const p = unconfiguredProviders();
    const kv = createMemoryStorage();
    const state = createCloudStateStore(kv);
    await state.save({ ...(await state.load()), enabled: true });
    let touched = 0;
    const storage: StorageProvider = {
      get: async () => (touched++, { ok: false, reason: 'unavailable' }),
      put: async () => (touched++, { ok: false, reason: 'unavailable' }),
    };
    const local = createLocalData(createSaveStore({ primary: createMemoryStorage() }), kv);
    const engine = createSyncEngine({ auth: p.auth, storage, local, state });
    expect(await engine.sync()).toEqual({ status: 'unavailable' });
    expect(touched).toBe(0);
  });

  it('only a page on 127.0.0.1 with a valid port gets the loopback test provider', () => {
    const f = (): never => {
      throw new Error('no request expected');
    };
    const configured = (hostname: string, search: string): boolean => resolveCloudProviders({ hostname, search }, f as never).auth.configured;
    expect(configured('127.0.0.1', '?cloudMock=4555')).toBe(true);
    expect(configured('127.0.0.1', '')).toBe(false);
    expect(configured('127.0.0.1', '?cloudMock=80')).toBe(false);
    expect(configured('127.0.0.1', '?cloudMock=http://evil.example')).toBe(false);
    expect(configured('example.com', '?cloudMock=4555')).toBe(false);
    expect(configured('localhost', '?cloudMock=4555')).toBe(false);
    expect(loopbackBase('4555')).toBe('http://127.0.0.1:4555');
  });
});

describe('sync is off by default and makes zero requests', () => {
  it('a fresh device is off; sync() does nothing', async () => {
    const cloud = memoryCloud();
    const d = await device(cloud, { t: 1 }, 'dev-a', false);
    expect((await d.state.load()).enabled).toBe(false);
    expect(await d.engine.sync()).toEqual({ status: 'off' });
    expect(cloud.calls).toEqual({ signIn: 0, get: 0, put: 0 });
  });

  it('the default state of a brand new store is off', async () => {
    expect((await createCloudStateStore(createMemoryStorage()).load()).enabled).toBe(false);
  });

  it('the controller does not sign in or sync while off', async () => {
    const cloud = memoryCloud();
    const d = await device(cloud, { t: 1 }, 'dev-a', false);
    const ctl = createCloudController({ auth: cloud.auth, engine: d.engine, state: d.state, onApplied: () => undefined });
    await ctl.load();
    expect(ctl.view().phase).toBe('off');
    await ctl.signIn();
    await ctl.syncNow();
    expect(cloud.calls).toEqual({ signIn: 0, get: 0, put: 0 });
    expect(cloud.auth.current()).toBeNull();
  });

  it('turning sync off again stops requests', async () => {
    const cloud = memoryCloud();
    const d = await device(cloud, { t: 1 }, 'dev-a', false);
    const ctl = createCloudController({ auth: cloud.auth, engine: d.engine, state: d.state, onApplied: () => undefined });
    await ctl.load();
    await ctl.setEnabled(true);
    await ctl.signIn();
    expect(cloud.calls.get).toBe(1);
    expect(cloud.calls.put).toBe(1);
    await ctl.setEnabled(false);
    await ctl.syncNow();
    expect(cloud.calls).toEqual({ signIn: 1, get: 1, put: 1 });
  });
});
