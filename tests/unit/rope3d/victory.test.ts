import { describe, expect, it } from 'vitest';
import { BURSTS, partySpots, shareSpots, Walk } from '../../../src/render3d/victory';
import { WIN_BEAT_MS } from '../../../src/ui/ending-beat';

describe('victory gathering', () => {
  it('finds free places on the near side of the fire first', () => {
    const all = partySpots(5, 10, 10, 0, () => true);
    expect(all).toHaveLength(5);
    expect(all[0]!.z).toBeGreaterThan(11.9);
    for (const p of all) expect(p.z).toBeGreaterThan(10);
    const right = partySpots(3, 10, 10, 0, (x) => x > 10.5);
    for (const p of right) expect(p.x).toBeGreaterThan(10.5);
    expect(partySpots(4, 0, 0, 0, () => false)).toEqual([]);
  });

  it('gives the hero the best place and nobody the same one', () => {
    const spots = [{ x: 0, z: 2 }, { x: -1, z: 2 }, { x: 1, z: 2 }];
    expect(shareSpots([{ x: 9, z: 0 }, { x: 3, z: 2 }, { x: 2, z: 2 }, { x: 0, z: 0 }], spots)).toEqual([0, 2, 1, -1]);
  });

  it('walks round the fire, arrives in time to cheer and stays there', () => {
    const w = new Walk({ x: 0.2, z: -3 }, { x: 0, z: 2 }, 0, 0, 3);
    let closest = 9;
    for (let i = 0; i < 100; i++) {
      w.step(1 / 60);
      closest = Math.min(closest, Math.hypot(w.x, w.z));
    }
    expect(closest).toBeGreaterThan(1.9);
    expect(w.there).toBeGreaterThan(0);
    expect(w.x).toBeCloseTo(0, 5);
    expect(w.z).toBeCloseTo(2, 5);
    expect(w.speed).toBeCloseTo(0, 5);
  });

  it('cheers out of step and spreads the confetti over the beat', () => {
    const rates = [1, 2, 3, 4].map((s) => new Walk({ x: 1, z: 1 }, { x: 1, z: 1 }, 0, 0, s).rate);
    expect(new Set(rates).size).toBe(4);
    expect(BURSTS.filter((b) => b.at * 1000 < WIN_BEAT_MS).length).toBeGreaterThanOrEqual(3);
  });
});
