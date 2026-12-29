// P2-8 cloud saves: the local-first sync engine and the three conflict choices.
import { describe, expect, it } from 'vitest';
import { createCloudController, decodeCloudEnvelope } from '../../../src/cloud';
import { COSMETICS_STORAGE_KEY, parseCosmetics } from '../../../src/cosmetics';
import { device, memoryCloud, profileWith, type MemoryCloud } from './helpers';

const levelsIn = (cloud: MemoryCloud): string[] | null => {
  const r = decodeCloudEnvelope(cloud.getText());
  return r.ok ? [...r.envelope.payload.profile.completedLevels] : null;
};

describe('sync engine', () => {
  it('signed out: reports signed-out and makes no storage call', async () => {
    const cloud = memoryCloud();
    const d = await device(cloud, { t: 1 }, 'dev-a');
    expect(await d.engine.sync()).toEqual({ status: 'signed-out' });
    expect(cloud.calls.get + cloud.calls.put).toBe(0);
  });

  it('first upload, then no-op, then upload of a later local change', async () => {
    const cloud = memoryCloud();
    const clock = { t: 1000 };
    const a = await device(cloud, clock, 'dev-a');
    await a.store.saveProfile(profileWith('level-1'));
    await cloud.auth.signIn();
    expect(await a.engine.sync()).toEqual({ status: 'uploaded' });
    expect(levelsIn(cloud)).toEqual(['level-1']);
    const puts = cloud.calls.put;
    expect(await a.engine.sync()).toEqual({ status: 'in-sync' });
    expect(cloud.calls.put).toBe(puts);
    clock.t = 2000;
    await a.store.saveProfile(profileWith('level-1', 'level-2'));
    expect(await a.engine.sync()).toEqual({ status: 'uploaded' });
    expect(levelsIn(cloud)).toEqual(['level-1', 'level-2']);
  });

  it('a fresh second device downloads, including the cosmetics inventory', async () => {
    const cloud = memoryCloud();
    const clock = { t: 1000 };
    const a = await device(cloud, clock, 'dev-a');
    await a.store.saveProfile(profileWith('level-1', 'level-2'));
    await a.kv.set(COSMETICS_STORAGE_KEY, JSON.stringify({ version: 1, owned: ['outfit-aurora'], equipped: { outfit: 'outfit-aurora' } }));
    await cloud.auth.signIn();
    await a.engine.sync();
    const b = await device(cloud, clock, 'dev-b');
    expect(await b.engine.sync()).toEqual({ status: 'downloaded' });
    expect((await b.profile()).completedLevels).toEqual(['level-1', 'level-2']);
    expect(parseCosmetics(await b.kv.get(COSMETICS_STORAGE_KEY)).equipped.outfit).toBe('outfit-aurora');
    expect(await b.engine.sync()).toEqual({ status: 'in-sync' });
  });

  it('a device that is behind and unchanged downloads the newer cloud copy', async () => {
    const cloud = memoryCloud();
    const clock = { t: 1000 };
    const a = await device(cloud, clock, 'dev-a');
    const b = await device(cloud, clock, 'dev-b');
    await a.store.saveProfile(profileWith('level-1'));
    await cloud.auth.signIn();
    await a.engine.sync();
    await b.engine.sync();
    clock.t = 2000;
    await a.store.saveProfile(profileWith('level-1', 'level-2'));
    await a.engine.sync();
    expect(await b.engine.sync()).toEqual({ status: 'downloaded' });
    expect((await b.profile()).completedLevels).toEqual(['level-1', 'level-2']);
  });

  it('never replaces or applies a cloud copy it cannot read', async () => {
    const cloud = memoryCloud();
    const a = await device(cloud, { t: 1 }, 'dev-a');
    await a.store.saveProfile(profileWith('level-1'));
    await cloud.auth.signIn();
    const cases = [
      ['garbage', 'malformed'],
      [JSON.stringify({ schemaVersion: 7 }), 'unknown-version'],
    ] as const;
    for (const [text, reason] of cases) {
      cloud.setText(text);
      const puts = cloud.calls.put;
      expect(await a.engine.sync()).toEqual({ status: 'remote-invalid', reason });
      expect(cloud.getText()).toBe(text);
      expect(cloud.calls.put).toBe(puts);
    }
    expect((await a.profile()).completedLevels).toEqual(['level-1']);
  });
});

async function conflicted() {
  const cloud = memoryCloud();
  const clock = { t: 1000 };
  const a = await device(cloud, clock, 'dev-a');
  await a.store.saveProfile(profileWith('level-1'));
  await cloud.auth.signIn();
  await a.engine.sync();
  const b = await device(cloud, clock, 'dev-b');
  await b.engine.sync();
  clock.t = 2000;
  await b.store.saveProfile(profileWith('level-1', 'level-2'));
  await b.engine.sync();
  clock.t = 3000;
  await a.store.saveProfile(profileWith('level-1', 'level-3', 'level-4'));
  const out = await a.engine.sync();
  return { cloud, clock, a, out };
}

describe('conflict resolution', () => {
  it('stops with a conflict, shows both sides, and changes nothing', async () => {
    const { cloud, a, out } = await conflicted();
    expect(out.status).toBe('conflict');
    if (out.status !== 'conflict') return;
    expect(out.device).toMatchObject({ levelsCompleted: 3, updatedAt: 3000 });
    expect(out.cloud).toMatchObject({ levelsCompleted: 2, updatedAt: 2000 });
    expect((await a.profile()).completedLevels).toEqual(['level-1', 'level-3', 'level-4']);
    expect(levelsIn(cloud)).toEqual(['level-1', 'level-2']);
    expect((await a.engine.sync()).status).toBe('conflict');
  });

  it('keep device: replaces the cloud copy', async () => {
    const { cloud, a } = await conflicted();
    expect((await a.engine.resolve('device')).outcome).toEqual({ status: 'uploaded' });
    expect(levelsIn(cloud)).toEqual(['level-1', 'level-3', 'level-4']);
    expect((await a.profile()).completedLevels).toEqual(['level-1', 'level-3', 'level-4']);
    expect(await a.engine.sync()).toEqual({ status: 'in-sync' });
  });

  it('keep cloud: replaces the device copy after saving a backup of it', async () => {
    const { a } = await conflicted();
    expect((await a.engine.resolve('cloud')).outcome).toEqual({ status: 'downloaded' });
    expect((await a.profile()).completedLevels).toEqual(['level-1', 'level-2']);
    const backup = decodeCloudEnvelope(await a.kv.get('cloud-backup'));
    expect(backup.ok && backup.envelope.payload.profile.completedLevels).toEqual(['level-1', 'level-3', 'level-4']);
    expect(await a.engine.sync()).toEqual({ status: 'in-sync' });
  });

  it('keep newest: keeps the device when it changed later', async () => {
    const { cloud, a } = await conflicted();
    const r = await a.engine.resolve('newest');
    expect(r.kept).toBe('device');
    expect(r.outcome).toEqual({ status: 'uploaded' });
    expect(levelsIn(cloud)).toEqual(['level-1', 'level-3', 'level-4']);
  });

  it('keep newest: keeps the cloud when it changed later', async () => {
    const cloud = memoryCloud();
    const clock = { t: 1000 };
    const a = await device(cloud, clock, 'dev-a');
    const b = await device(cloud, clock, 'dev-b');
    await a.store.saveProfile(profileWith('level-1'));
    await cloud.auth.signIn();
    await a.engine.sync();
    await b.engine.sync();
    clock.t = 2000;
    await a.store.saveProfile(profileWith('level-1', 'level-3'));
    await a.engine.observeLocal();
    clock.t = 3000;
    await b.store.saveProfile(profileWith('level-1', 'level-2'));
    await b.engine.sync();
    clock.t = 3500;
    expect((await a.engine.sync()).status).toBe('conflict');
    const r = await a.engine.resolve('newest');
    expect(r.kept).toBe('cloud');
    expect(r.outcome).toEqual({ status: 'downloaded' });
    expect((await a.profile()).completedLevels).toEqual(['level-1', 'level-2']);
  });

  it('asks again instead of overwriting if the cloud copy changed while the choice was open', async () => {
    const { cloud, clock, a } = await conflicted();
    const c = await device(cloud, clock, 'dev-c');
    await c.engine.sync();
    clock.t = 4000;
    await c.store.saveProfile(profileWith('level-1', 'level-2', 'level-5'));
    await c.engine.sync();
    expect((await a.engine.resolve('device')).outcome.status).toBe('conflict');
    expect(levelsIn(cloud)).toEqual(['level-1', 'level-2', 'level-5']);
  });

  it('the controller shows the conflict and reloads the app only after a download', async () => {
    const { cloud, a } = await conflicted();
    let applied = 0;
    const ctl = createCloudController({ auth: cloud.auth, engine: a.engine, state: a.state, onApplied: () => void applied++ });
    await ctl.load();
    await ctl.syncNow();
    expect(ctl.view().phase).toBe('conflict');
    expect(ctl.view().conflict?.device.levelsCompleted).toBe(3);
    await ctl.resolve('device');
    expect(applied).toBe(0);
    expect(ctl.view().phase).toBe('ready');
    const { cloud: c2, a: a2 } = await conflicted();
    let applied2 = 0;
    const ctl2 = createCloudController({ auth: c2.auth, engine: a2.engine, state: a2.state, onApplied: () => void applied2++ });
    await ctl2.load();
    await ctl2.syncNow();
    await ctl2.resolve('cloud');
    expect(applied2).toBe(1);
  });
});
