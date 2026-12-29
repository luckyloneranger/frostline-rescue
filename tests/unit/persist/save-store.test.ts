import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import type { Checkpoint } from '../../../src/contracts';
import {
  DEFAULT_PROFILE,
  DEFAULT_SETTINGS,
  NOTICES,
  SAVE_SCHEMA_VERSION,
  StorageQuotaError,
  createLocalStorageAdapter,
  createMemoryStorage,
  createSaveStore,
  decodeEnvelope,
  encodeEnvelope,
  migratePayload,
  validateCheckpoint,
  validateProfile,
  validateSettings,
  type KeyValueStorage,
  type ProfileData,
} from '../../../src/persist';
import { createSim } from '../../../src/sim';
import { FIXTURE_LEVEL } from '../../simulation/fixtures';

function checkpointAfter(ticks: number): { cp: Checkpoint; hash: string } {
  const sim = createSim({ level: FIXTURE_LEVEL, balance: DEFAULT_BALANCE });
  for (let i = 0; i < ticks; i++) sim.step(i === 0 ? [{ type: 'MOVE', x: 1, y: 0 }] : undefined);
  return { cp: sim.checkpoint(), hash: sim.stateHash() };
}

const PROFILE: ProfileData = {
  completedLevels: ['level-1'],
  lastPlayedLevelId: 'level-1',
  levels: { 'level-1': { completions: 1, bestTicks: 9000, checkpointRetries: 2 } },
};

function failing(name: string): KeyValueStorage {
  const err = (): never => {
    const e = new Error(name);
    e.name = name;
    throw e;
  };
  return { get: async () => err(), set: async () => err(), remove: async () => err() };
}

describe('schema versioning and migration', () => {
  it('round-trips each kind through the envelope', () => {
    expect(decodeEnvelope('profile', encodeEnvelope('profile', PROFILE))).toEqual(PROFILE);
    expect(decodeEnvelope('settings', encodeEnvelope('settings', DEFAULT_SETTINGS))).toEqual(DEFAULT_SETTINGS);
  });

  it('writes the save schema version into the envelope', () => {
    expect(JSON.parse(encodeEnvelope('settings', DEFAULT_SETTINGS)).v).toBe(SAVE_SCHEMA_VERSION);
  });

  it('rejects future, zero and non-integer versions', () => {
    expect(migratePayload('profile', SAVE_SCHEMA_VERSION + 1, PROFILE)).toBeNull();
    expect(migratePayload('profile', 0, PROFILE)).toBeNull();
    expect(migratePayload('profile', 1.5, PROFILE)).toBeNull();
  });

  it('runs forward migrations through the hook in order', () => {
    const migrations = {
      1: (_k: string, p: unknown) => ({ ...(p as object), step1: true }),
      2: (_k: string, p: unknown) => ({ ...(p as object), step2: true }),
    };
    expect(migratePayload('settings', 1, {}, migrations, 3)).toEqual({ step1: true, step2: true });
    expect(migratePayload('settings', 2, {}, migrations, 3)).toEqual({ step2: true });
  });

  it('returns null when a migration is missing or throws', () => {
    expect(migratePayload('settings', 1, {}, {}, 2)).toBeNull();
    const boom = { 1: () => { throw new Error('x'); } };
    expect(migratePayload('settings', 1, {}, boom, 2)).toBeNull();
  });

  it('rejects an envelope whose checksum does not match the payload', () => {
    const env = JSON.parse(encodeEnvelope('profile', PROFILE));
    env.payload.completedLevels.push('level-3');
    expect(decodeEnvelope('profile', JSON.stringify(env))).toBeNull();
  });

  it('rejects an envelope of the wrong kind', () => {
    expect(decodeEnvelope('profile', encodeEnvelope('settings', DEFAULT_SETTINGS))).toBeNull();
  });
});

describe('validation of missing keys and bad values', () => {
  it('defaults each missing or invalid settings key', () => {
    expect(validateSettings({})).toEqual(DEFAULT_SETTINGS);
    expect(validateSettings({ muted: true, textScale: 7, tutorials: 'no' })).toEqual({ ...DEFAULT_SETTINGS, muted: true });
    expect(validateSettings(null)).toBeNull();
    expect(validateSettings([])).toBeNull();
  });

  it('fills missing profile keys and drops duplicates', () => {
    expect(validateProfile({})).toEqual(DEFAULT_PROFILE);
    expect(validateProfile({ completedLevels: ['level-1', 'level-1'] })?.completedLevels).toEqual(['level-1']);
    expect(validateProfile({ levels: { 'level-1': {} } })?.levels['level-1']).toEqual({ completions: 0, bestTicks: null, checkpointRetries: 0 });
  });

  it('rejects malformed profiles', () => {
    expect(validateProfile({ completedLevels: 'level-1' })).toBeNull();
    expect(validateProfile({ completedLevels: [3] })).toBeNull();
    expect(validateProfile({ lastPlayedLevelId: 5 })).toBeNull();
    expect(validateProfile({ levels: { 'level-1': { completions: -1 } } })).toBeNull();
  });

  it('accepts a real sim checkpoint and rejects tampered ones', () => {
    const { cp } = checkpointAfter(10);
    expect(validateCheckpoint(cp, 'fixture')).toEqual(cp);
    expect(validateCheckpoint(cp, 'level-2')).toBeNull();
    expect(validateCheckpoint({ ...cp, hash: '00000000' })).toBeNull();
    expect(validateCheckpoint({ ...cp, schemaVersion: 99 })).toBeNull();
    expect(validateCheckpoint({ ...cp, tick: cp.tick + 1 })).toBeNull();
    const truncated = cp.data.slice(0, 40);
    expect(validateCheckpoint({ ...cp, data: truncated, hash: hashOf(truncated) })).toBeNull();
    expect(validateCheckpoint({ levelId: 'fixture' })).toBeNull();
  });
});

// Local FNV-1a mirror so the truncated-data case has a matching hash and is rejected by deserialization.
function hashOf(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

describe('save store', () => {
  it('returns defaults with no notice on a fresh install', async () => {
    const store = createSaveStore({ primary: createMemoryStorage() });
    expect(await store.loadProfile()).toEqual({ value: DEFAULT_PROFILE, source: 'none', notice: null });
    expect(await store.loadSettings()).toEqual({ value: DEFAULT_SETTINGS, source: 'none', notice: null });
    expect(await store.loadRun()).toEqual({ value: null, source: 'none', notice: null });
  });

  it('persists profile and settings across store instances', async () => {
    const primary = createMemoryStorage();
    await createSaveStore({ primary }).saveProfile(PROFILE);
    await createSaveStore({ primary }).saveSettings({ ...DEFAULT_SETTINGS, muted: true });
    const reopened = createSaveStore({ primary });
    expect((await reopened.loadProfile()).value).toEqual(PROFILE);
    expect((await reopened.loadSettings()).value.muted).toBe(true);
  });

  it('restores a byte-identical sim state after a simulated refresh', async () => {
    const primary = createMemoryStorage();
    const { cp, hash } = checkpointAfter(40);
    expect((await createSaveStore({ primary }).saveRun('fixture', cp, cp)).ok).toBe(true);

    const loaded = await createSaveStore({ primary }).loadRun();
    expect(loaded.source).toBe('latest');
    const run = loaded.value;
    if (!run) throw new Error('run missing');
    expect(run.current.data).toBe(cp.data);
    const sim = createSim({ level: FIXTURE_LEVEL, balance: DEFAULT_BALANCE });
    sim.restore(run.current);
    expect(sim.stateHash()).toBe(hash);
    if (!run.retry) throw new Error('retry missing');
    sim.restore(run.retry);
    expect(sim.stateHash()).toBe(hash);
  });

  it('keeps the stored retry checkpoint on later progress saves', async () => {
    const store = createSaveStore({ primary: createMemoryStorage() });
    const a = checkpointAfter(10).cp;
    const b = checkpointAfter(20).cp;
    await store.saveRun('fixture', a, a);
    await store.saveRun('fixture', b);
    const run = (await store.loadRun()).value;
    expect(run?.current.tick).toBe(b.tick);
    expect(run?.retry?.tick).toBe(a.tick);
  });

  it('refuses to save a checkpoint that would not load back', async () => {
    const store = createSaveStore({ primary: createMemoryStorage() });
    const { cp } = checkpointAfter(5);
    expect(await store.saveRun('fixture', { ...cp, hash: 'bad' })).toEqual({ ok: false, reason: 'invalid' });
    expect(await store.saveRun('level-9', cp)).toEqual({ ok: false, reason: 'invalid' });
  });

  it('falls back to the last valid run when the latest is corrupt JSON', async () => {
    const primary = createMemoryStorage();
    const store = createSaveStore({ primary });
    const a = checkpointAfter(10).cp;
    const b = checkpointAfter(20).cp;
    await store.saveRun('fixture', a, a);
    await store.saveRun('fixture', b);
    primary.entries.set('run', '{"v":1,"kind":"run","payl');
    const loaded = await store.loadRun();
    expect(loaded.source).toBe('previous');
    expect(loaded.notice).toBe(NOTICES.runRecovered);
    expect(loaded.value?.current.tick).toBe(a.tick);
  });

  it('starts fresh with a plain notice when every run slot is corrupt', async () => {
    const primary = createMemoryStorage();
    primary.entries.set('run', 'not json');
    primary.entries.set('run.prev', '{}');
    const loaded = await createSaveStore({ primary }).loadRun();
    expect(loaded).toEqual({ value: null, source: 'default', notice: NOTICES.runLost });
  });

  it('resets a corrupt profile to defaults without throwing', async () => {
    const primary = createMemoryStorage();
    primary.entries.set('profile', '\u0000garbage');
    const loaded = await createSaveStore({ primary }).loadProfile();
    expect(loaded).toEqual({ value: DEFAULT_PROFILE, source: 'default', notice: NOTICES.profileLost });
  });

  it('does not overwrite the last valid copy with a corrupt latest', async () => {
    const primary = createMemoryStorage();
    const store = createSaveStore({ primary });
    await store.saveProfile(PROFILE);
    await store.saveProfile({ ...PROFILE, lastPlayedLevelId: 'level-2' });
    primary.entries.set('profile', 'broken');
    await store.saveProfile({ ...PROFILE, lastPlayedLevelId: 'level-3' });
    primary.entries.set('profile', 'broken again');
    expect((await store.loadProfile()).value.lastPlayedLevelId).toBe('level-1');
  });

  it('reports quota errors and leaves earlier data readable', async () => {
    const primary = createMemoryStorage({ quotaChars: 4000 });
    const store = createSaveStore({ primary });
    expect((await store.saveProfile(PROFILE)).ok).toBe(true);
    const big: ProfileData = { ...PROFILE, completedLevels: Array.from({ length: 400 }, (_, i) => `level-${i}`) };
    expect(await store.saveProfile(big)).toEqual({ ok: false, reason: 'quota' });
    expect((await store.loadProfile()).value).toEqual(PROFILE);
  });

  it('classifies a real QuotaExceededError and an unavailable store', async () => {
    const quota: KeyValueStorage = { get: async () => null, set: async () => { throw new StorageQuotaError(); }, remove: async () => {} };
    expect(await createSaveStore({ primary: quota }).saveProfile(PROFILE)).toEqual({ ok: false, reason: 'quota' });
    const down = createSaveStore({ primary: failing('InvalidStateError') });
    expect(await down.saveProfile(PROFILE)).toEqual({ ok: false, reason: 'unavailable' });
    expect(await down.loadProfile()).toEqual({ value: DEFAULT_PROFILE, source: 'none', notice: null });
    expect(await down.loadRun()).toEqual({ value: null, source: 'none', notice: null });
  });

  it('uses the localStorage fallback for settings when IndexedDB is unavailable', async () => {
    const backing = new Map<string, string>();
    const ls = {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => void backing.set(k, v),
      removeItem: (k: string) => void backing.delete(k),
    };
    const store = createSaveStore({ primary: failing('UnknownError'), settingsFallback: createLocalStorageAdapter(ls) });
    const s = { ...DEFAULT_SETTINGS, highContrast: true, textScale: 1.5 as const };
    expect((await store.saveSettings(s)).ok).toBe(true);
    expect(backing.has('frostline:settings')).toBe(true);
    expect(await store.loadSettings()).toEqual({ value: s, source: 'fallback', notice: null });
    // The fallback stores settings only.
    expect(await store.saveProfile(PROFILE)).toEqual({ ok: false, reason: 'unavailable' });
    expect([...backing.keys()].every((k) => k.startsWith('frostline:settings'))).toBe(true);
  });

  it('resets progress only when confirmed and keeps settings', async () => {
    const primary = createMemoryStorage();
    const store = createSaveStore({ primary });
    const { cp } = checkpointAfter(5);
    await store.saveProfile(PROFILE);
    await store.saveSettings({ ...DEFAULT_SETTINGS, muted: true });
    await store.saveRun('fixture', cp, null);

    expect(await store.resetProgress({ confirmed: false })).toEqual({ ok: false, reason: 'invalid' });
    expect((await store.loadProfile()).value).toEqual(PROFILE);

    expect((await store.resetProgress({ confirmed: true })).ok).toBe(true);
    expect(await store.loadProfile()).toEqual({ value: DEFAULT_PROFILE, source: 'none', notice: null });
    expect((await store.loadRun()).value).toBeNull();
    expect((await store.loadSettings()).value.muted).toBe(true);
  });

  it('clears the run on completion', async () => {
    const store = createSaveStore({ primary: createMemoryStorage() });
    const { cp } = checkpointAfter(5);
    await store.saveRun('fixture', cp);
    await store.clearRun();
    expect((await store.loadRun()).value).toBeNull();
  });
});
