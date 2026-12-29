import { describe, expect, it } from 'vitest';
import type { GameAction } from '../../src/contracts';
import { DEFAULT_BALANCE } from '../../src/content/balance';
import { LEVEL_1 } from '../../src/content/level1';
import { createSim, deserializeState, serializeState } from '../../src/sim';
import { bindRng } from '../../src/sim/rng';
import { FIXTURE_LEVEL } from './fixtures';

const make = (seed?: number) => createSim({ level: FIXTURE_LEVEL, balance: DEFAULT_BALANCE, ...(seed !== undefined ? { seed } : {}) });

const script: GameAction[][] = Array.from({ length: 200 }, (_, i) =>
  i % 50 === 0 ? [{ type: 'MOVE', x: 0, y: -1 }] : i % 50 === 25 ? [{ type: 'STOP_MOVE' }] : [],
);

describe('sim core smoke', () => {
  it('creates an initial snapshot from level data', () => {
    const snap = make().snapshot();
    expect(snap.tick).toBe(0);
    expect(snap.phase).toBe('playing');
    expect(snap.levelId).toBe('fixture');
    expect(snap.snow).toHaveLength(24);
    expect(snap.snow.slice(0, 6)).toEqual([3, 3, 3, 3, 3, 3]);
    expect(snap.player.capacity).toBe(8);
    expect(snap.survivors[0]?.status).toBe('hidden');
    expect(snap.camp.pads[0]?.state).toBe('unaffordable');
  });

  it('advances fixed ticks and freezes snapshots', () => {
    const sim = make();
    for (let i = 0; i < 20; i++) sim.step();
    const snap = sim.snapshot();
    expect(snap.tick).toBe(20);
    expect(snap.timeSec).toBeCloseTo(1, 10);
    expect(Object.isFrozen(snap)).toBe(true);
    expect(Object.isFrozen(snap.player.position)).toBe(true);
  });

  it('is deterministic for the same seed and action stream', () => {
    const a = make();
    const b = make();
    for (const acts of script) {
      a.step(acts);
      b.step(acts);
    }
    expect(a.stateHash()).toBe(b.stateHash());
    expect(a.checkpoint().data).toBe(b.checkpoint().data);
  });

  it('checkpoint/restore is byte-equivalent', () => {
    const sim = make();
    for (const acts of script.slice(0, 60)) sim.step(acts);
    const cp = sim.checkpoint();
    for (const acts of script.slice(60)) sim.step(acts);
    expect(sim.stateHash()).not.toBe(cp.hash);
    sim.restore(cp);
    expect(sim.checkpoint().data).toBe(cp.data);
    expect(sim.snapshot().tick).toBe(cp.tick);
    // Repeated restores stay identical.
    sim.restore(cp);
    expect(sim.checkpoint().data).toBe(cp.data);
  });

  it('rejects corrupt or mismatched checkpoints', () => {
    const sim = make();
    const cp = sim.checkpoint();
    expect(() => sim.restore({ ...cp, data: cp.data.replace('"tick":0', '"tick":5') })).toThrow(/hash/);
    expect(() => sim.restore({ ...cp, levelId: 'other' })).toThrow(/level/);
  });

  it('paused simulation produces no state changes', () => {
    const sim = make();
    sim.step([{ type: 'PAUSE' }]);
    expect(sim.snapshot().phase).toBe('paused');
    const before = sim.stateHash();
    for (let i = 0; i < 50; i++) sim.step([{ type: 'MOVE', x: 1, y: 0 }]);
    expect(sim.stateHash()).toBe(before);
    expect(sim.snapshot().tick).toBe(0);
    sim.step([{ type: 'RESUME' }]);
    expect(sim.snapshot().phase).toBe('playing');
    expect(sim.snapshot().tick).toBe(1);
  });

  it('rejects invalid actions without changing state', () => {
    const sim = make();
    const before = sim.stateHash();
    expect(sim.enqueue({ type: 'MOVE', x: 2, y: 0 })).toEqual({ ok: false, reason: 'invalid-vector' });
    expect(sim.enqueue({ type: 'MOVE', x: Number.NaN, y: 0 })).toEqual({ ok: false, reason: 'invalid-vector' });
    expect(sim.enqueue({ type: 'MOVE', x: 0.9, y: 0.9 })).toEqual({ ok: false, reason: 'invalid-vector' });
    expect(sim.enqueue({ type: 'BUILD', padId: 'nope' })).toEqual({ ok: false, reason: 'unknown-target' });
    expect(sim.enqueue({ type: 'ASSIGN_WORKER', survivorId: 'ghost', role: 'stoker' })).toEqual({ ok: false, reason: 'unknown-target' });
    expect(sim.enqueue({ type: 'ASSIGN_WORKER', survivorId: 'surv-1', role: 'pilot' as never })).toEqual({ ok: false, reason: 'invalid-role' });
    expect(sim.enqueue({ type: 'RETRY_FROM_CHECKPOINT' })).toEqual({ ok: false, reason: 'no-checkpoint' });
    expect(sim.enqueue({ type: 'BOGUS' } as never)).toEqual({ ok: false, reason: 'unknown-action' });
    expect(sim.stateHash()).toBe(before);
    const snap = sim.step();
    expect(snap.events.filter((e) => e.type === 'ActionRejected')).toHaveLength(8);
  });

  it('restart returns to the initial state', () => {
    const fresh = make().stateHash();
    const sim = make();
    for (const acts of script.slice(0, 30)) sim.step(acts);
    sim.step([{ type: 'RESTART_LEVEL' }]);
    expect(sim.stateHash()).toBe(fresh);
  });

  it('serializer round-trips GameState including Uint8Array snow', () => {
    const sim = make();
    const data = sim.checkpoint().data;
    const state = deserializeState(data);
    expect(state.snow).toBeInstanceOf(Uint8Array);
    expect(serializeState(state)).toBe(data);
  });

  it('seeded RNG is deterministic and seed-sensitive', () => {
    const h1 = { rngState: 7 };
    const h2 = { rngState: 7 };
    const r1 = bindRng(h1);
    const r2 = bindRng(h2);
    const s1 = Array.from({ length: 10 }, () => r1.next());
    expect(Array.from({ length: 10 }, () => r2.next())).toEqual(s1);
    expect(s1.every((v) => v >= 0 && v < 1)).toBe(true);
    expect(make(1).stateHash()).not.toBe(make(2).stateHash());
  });

  it('boots the placeholder Level 1 data', () => {
    const sim = createSim({ level: LEVEL_1, balance: DEFAULT_BALANCE });
    for (let i = 0; i < 100; i++) sim.step();
    expect(sim.snapshot().tick).toBe(100);
  });
});
