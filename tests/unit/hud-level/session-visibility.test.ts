// Visibility pause (spec 7.4): nothing advances while the tab is hidden, and a resume is required on return.
import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { LEVEL_1 } from '../../../src/content/level1';
import { createSession } from '../../../src/app/session';
import { createSim } from '../../../src/sim';

function run(session: ReturnType<typeof createSession>, ms: number): void {
  for (let t = 0; t < ms; t += 50) session.frame(50);
}

describe('session visibility pause', () => {
  it('advances no tick, fuel, clock or countdown while hidden', () => {
    const s = createSession({ level: LEVEL_1, balance: DEFAULT_BALANCE });
    run(s, 3000);
    const before = s.sim.snapshot();
    expect(before.tick).toBeGreaterThan(0);
    s.setHidden(true);
    const atHide = s.sim.snapshot();
    expect(atHide.phase).toBe('paused');
    run(s, 120_000);
    const after = s.sim.snapshot();
    expect(after.tick).toBe(atHide.tick);
    expect(after.timeSec).toBe(atHide.timeSec);
    expect(after.camp.fuel).toBe(atHide.camp.fuel);
    expect(after.weather).toEqual(atHide.weather);
  });

  it('asks for a resume on return and stays frozen until the player resumes', () => {
    const s = createSession({ level: LEVEL_1, balance: DEFAULT_BALANCE });
    run(s, 1000);
    s.setHidden(true);
    expect(s.setHidden(false)).toBe(true);
    expect(s.awaitingResume).toBe(true);
    const tick = s.sim.snapshot().tick;
    run(s, 5000);
    expect(s.sim.snapshot().tick).toBe(tick);
    s.resume();
    expect(s.awaitingResume).toBe(false);
    run(s, 1000);
    expect(s.sim.snapshot().phase).toBe('playing');
    expect(s.sim.snapshot().tick).toBeGreaterThan(tick);
  });

  it('reports a pause save reason', () => {
    const s = createSession({ level: LEVEL_1, balance: DEFAULT_BALANCE });
    run(s, 500);
    s.setHidden(true);
    expect(s.frame(50).saveReasons).toContain('pause');
  });

  it('a session restored from a saved run opens paused with an identical state hash', () => {
    const a = createSession({ level: LEVEL_1, balance: DEFAULT_BALANCE });
    run(a, 4000);
    const cp = a.sim.checkpoint();
    const b = createSession({ level: LEVEL_1, balance: DEFAULT_BALANCE, current: cp });
    expect(b.awaitingResume).toBe(true);
    expect(b.sim.snapshot().phase).toBe('paused');
    expect(b.sim.checkpoint().data.replace(/"phase":"[a-z]+"/g, '')).toBe(cp.data.replace(/"phase":"[a-z]+"/g, ''));
  });
});

describe('Sim.restore with a retry checkpoint', () => {
  it('reinstates the retry checkpoint so RETRY_FROM_CHECKPOINT returns to it byte-identically', () => {
    const sim = createSim({ level: LEVEL_1, balance: DEFAULT_BALANCE });
    for (let i = 0; i < 20; i++) sim.step();
    const retry = sim.checkpoint();
    for (let i = 0; i < 40; i++) sim.step();
    const current = sim.checkpoint();
    const fresh = createSim({ level: LEVEL_1, balance: DEFAULT_BALANCE });
    expect(fresh.snapshot().checkpointAvailable).toBe(false);
    fresh.restore(current, retry);
    expect(fresh.snapshot().checkpointAvailable).toBe(true);
    expect(fresh.enqueue({ type: 'RETRY_FROM_CHECKPOINT' }).ok).toBe(true);
    fresh.step();
    expect(fresh.snapshot().tick).toBe(retry.tick);
  });

  it('rejects a retry checkpoint with a bad hash', () => {
    const sim = createSim({ level: LEVEL_1, balance: DEFAULT_BALANCE });
    const cp = sim.checkpoint();
    expect(() => sim.restore(cp, { ...cp, hash: 'bad' })).toThrow();
  });
});
