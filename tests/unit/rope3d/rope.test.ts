import { describe, expect, it } from 'vitest';
import type { GameAction, SimSnapshot } from '../../../src/contracts';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { LEVELS } from '../../../src/content/levels';
import { LEVEL_1 } from '../../../src/data/level1';
import { createSim } from '../../../src/sim';
import { insidePolygon, ROPE_MAX_POINTS } from '../../../src/sim/rope';

const newSim = (level = LEVEL_1) => createSim({ level, balance: DEFAULT_BALANCE });
type Sim = ReturnType<typeof newSim>;

/** Walk through waypoints (world tiles); returns every tile the rope ripped out. */
function walk(sim: Sim, points: readonly (readonly [number, number])[]): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  let s: SimSnapshot = sim.snapshot();
  for (const [x, y] of points) {
    for (let i = 0; i < 1200; i++) {
      const dx = x - s.player.position.x;
      const dy = y - s.player.position.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.25) break;
      s = sim.step([{ type: 'MOVE', x: dx / d, y: dy / d } as GameAction]);
      for (const e of s.events) if (e.type === 'SnowRoped') out.push(...e.tiles);
    }
    expect(Math.hypot(x - s.player.position.x, y - s.player.position.y)).toBeLessThan(0.3);
  }
  return out;
}

const LAP = [[7.5, 16.5], [7.5, 12.5], [3.5, 12.5], [3.5, 16.5], [7, 19]] as const;

describe('rope loops', () => {
  it('insidePolygon tells inside from outside', () => {
    const square = [0, 0, 4, 0, 4, 4, 0, 4];
    expect(insidePolygon(square, 2, 2)).toBe(true);
    expect(insidePolygon(square, 5, 2)).toBe(false);
  });

  it('a lap out of camp and back rips out the snow it encloses', () => {
    const sim = newSim();
    const before = sim.snapshot();
    const tiles = walk(sim, LAP);
    expect(tiles.length).toBeGreaterThanOrEqual(4);
    const after = sim.snapshot();
    for (const t of tiles) {
      expect(before.snow[t.y * before.width + t.x]).toBeGreaterThan(0);
      expect(after.snow[t.y * after.width + t.x]).toBe(0);
    }
    expect(tiles).toContainEqual({ x: 5, y: 14 });
    expect(after.rope?.trail).toEqual([]);
  });

  it('walking out and back along the same line rips out nothing', () => {
    expect(walk(newSim(), [[7.5, 16.5], [7.5, 12.5], [7.5, 19]])).toEqual([]);
  });

  it('drops the oldest rope once it is at full length', () => {
    const sim = newSim();
    walk(sim, [[7.5, 12.5], [2.5, 12.5], [2.5, 8.5], [11.5, 8.5], [11.5, 6.5], [2.5, 6.5], [2.5, 3.5], [11.5, 3.5]]);
    expect(sim.snapshot().rope!.trail.length).toBeLessThanOrEqual(ROPE_MAX_POINTS * 2);
  });

  it('the trail survives a checkpoint and continues identically', () => {
    const a = newSim();
    walk(a, LAP.slice(0, 3));
    const b = newSim();
    b.restore(a.checkpoint(), null);
    expect(b.snapshot().rope).toEqual(a.snapshot().rope);
    expect(walk(b, LAP.slice(3))).toEqual(walk(a, LAP.slice(3)));
    expect(b.stateHash()).toBe(a.stateHash());
  });

  it('levels without a rope have no rope state or snapshot', () => {
    for (const level of LEVELS.filter((l) => !l.rope)) {
      const sim = newSim(level);
      for (let i = 0; i < 100; i++) sim.step([{ type: 'MOVE', x: 0, y: -1 }]);
      expect(sim.snapshot().rope).toBeUndefined();
      expect(sim.checkpoint().data).not.toContain('"rope"');
    }
  });
});
