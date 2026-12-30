import { describe, expect, it } from 'vitest';
import type { GameAction, SimSnapshot } from '../../../src/contracts';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { LEVEL_1 } from '../../../src/data/level1';
import { heaveCurve } from '../../../src/render3d/heave';
import { frameLoop, LoopFrame } from '../../../src/render3d/loop-frame';
import { around, closedLoop, closing, nearness, resample, sweepTime, WINDUP } from '../../../src/render3d/loop-shape';
import { RopeView } from '../../../src/render3d/rope-view';
import { createSim } from '../../../src/sim';
import { insidePolygon, ROPE_MAX_POINTS } from '../../../src/sim/rope';

const SQUARE = [0, 0, 4, 0, 4, 4, 0, 4];

/** Walk through points until a loop closes; returns the steps before and after, and the ripped tiles. */
function untilClosed(points: readonly (readonly [number, number])[], each?: (prev: SimSnapshot, s: SimSnapshot) => void) {
  const sim = createSim({ level: LEVEL_1, balance: DEFAULT_BALANCE });
  let prev = sim.snapshot();
  for (const [x, y] of points) for (let i = 0; i < 1200; i++) {
    const dx = x - prev.player.position.x;
    const dy = y - prev.player.position.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.25) break;
    const s = sim.step([{ type: 'MOVE', x: dx / d, y: dy / d } as GameAction]);
    each?.(prev, s);
    for (const e of s.events) if (e.type === 'SnowRoped') return { prev, s, tiles: e.tiles };
    prev = s;
  }
  throw new Error('no loop closed');
}
const HOME = [[7.5, 16.5], [7.5, 12.5], [3.5, 12.5], [3.5, 16.5], [7, 19]] as const;
const CROSS = [[7.5, 15.5], [7.5, 11.5], [4, 11.5], [4, 13.8], [11, 13.8]] as const;

describe('closing loop', () => {
  it.each([['coming home', HOME], ['crossing the rope', CROSS]])('rebuilds the loop that ripped the snow when %s', (_n, path) => {
    const { prev, s, tiles } = untilClosed(path);
    const { x, y } = s.player.position;
    const poly = closedLoop(prev.rope!.trail, s.rope!.trail, x, y);
    expect([poly[0], poly[1]]).toEqual([x, y]);
    const inside = tiles.filter((t) => insidePolygon(poly, t.x + 0.5, t.y + 0.5)).length;
    expect(inside / tiles.length).toBeGreaterThan(0.85);
  });

  it('keeps the right part of a rope at full length, where the oldest point has just dropped off', () => {
    const before = Array.from({ length: ROPE_MAX_POINTS }, (_, i) => [i, 0]).flat();
    // Closed on what was point 11 and is now point 10.
    expect(closedLoop(before, before.slice(2, 24), 5, 5).slice(0, 4)).toEqual([5, 5, 11, 0]);
  });

  it('starts slowly, ends hard, and stays within its time', () => {
    expect(closing(0, 0.3, 0.1)).toBe(1);
    expect(closing(WINDUP + 0.125, 0.3, 0.1)).toBeGreaterThan(0.75);
    expect(closing(0.3, 0.3, 0.1)).toBeCloseTo(0.1);
  });

  it('tears each spot when the rope gets there: the edge first, the middle last', () => {
    const at = (x: number, y: number): number => sweepTime(SQUARE, 2, 2, x, y, 0.3, 0.1);
    expect(at(0.02, 2)).toBeLessThan(at(1, 2));
    expect(at(1, 2)).toBeLessThan(at(1.7, 2));
    expect(at(2, 2)).toBeCloseTo(0.3);
    expect(at(9, 9)).toBeCloseTo(WINDUP);
    // The rope is exactly there at that moment.
    expect(closing(at(1, 2), 0.3, 0.1)).toBeCloseTo(0.5);
  });

  it('spreads points evenly from the first one', () => {
    const r = resample(SQUARE, 8);
    expect(r).toEqual([0, 0, 2, 0, 4, 0, 4, 2, 4, 4, 2, 4, 0, 4, 0, 2]);
  });
});

describe('rope round the fire', () => {
  it('goes round instead of through, without gaps', () => {
    for (const [bx, by] of [[4, 0.2], [4, -0.2], [3, 3], [-1, 4]] as const) {
      const p = [-4, 0, ...around(-4, 0, bx, by, 0, 0, 1), bx, by];
      for (let i = 0; i < p.length; i += 2) {
        expect(Math.hypot(p[i]!, p[i + 1]!)).toBeGreaterThan(0.999);
        if (i > 0) expect(Math.hypot(p[i]! - p[i - 2]!, p[i + 1]! - p[i - 1]!)).toBeLessThan(0.5);
      }
    }
  });
});

describe('about to close', () => {
  it('lights up only on the way into a loop that catches snow', () => {
    const view = new RopeView(LEVEL_1);
    const seen: number[] = [];
    untilClosed(HOME, (prev, s) => {
      view.step(prev, s);
      seen.push(view.frame.k);
    });
    expect(seen.at(-2)).toBeGreaterThan(0.3);
    expect(seen.filter((k) => k > 0).length).toBeLessThan(20);
    view.dispose();
  });

  it('stays dark on the way back along the same line', () => {
    const view = new RopeView(LEVEL_1);
    let most = 0;
    expect(() => untilClosed([[7.5, 16.5], [7.5, 12.5], [7.5, 19]], (prev, s) => {
      view.step(prev, s);
      most = Math.max(most, view.frame.k);
    })).toThrow('no loop closed');
    expect(most).toBe(0);
    view.dispose();
  });

  it('grows with nearness', () => {
    expect([nearness(3), nearness(0.3)]).toEqual([0, 1]);
    expect(nearness(0.8)).toBeGreaterThan(nearness(1.2));
  });
});

describe('framing a loop', () => {
  const out = { x: 0, y: 0, zoom: 1 };
  it('leaves a loop that is already in view alone, and never pushes the hero to the edge', () => {
    expect(frameLoop([-1, -1, 1, -1, 1, 1], 0, 0, 0, 6, 5, out)).toEqual({ x: 0, y: 0, zoom: 1 });
    frameLoop([0, 0, 40, 0, 40, -40, 0, -40], 0, 0, 0.3, 4, 8, out);
    expect(Math.abs(out.x)).toBeLessThanOrEqual(4 * out.zoom * 0.5 + 1e-9);
    expect(Math.abs(out.y)).toBeLessThanOrEqual(8 * out.zoom * 0.5);
    expect(out.zoom).toBeLessThan(1.3);
  });

  it.each([1 / 60, 1 / 20])('moves without a jolt and comes all the way back (step %f)', (dt) => {
    const f = new LoopFrame();
    let last = 0;
    let fastest = 0;
    const go = (sec: number, k: number): void => {
      for (let t = 0; t < sec; t += dt) {
        f.update([0, 0, 8, 0, 8, -8, 0, -8], k, 0, 0, 0, 4, 6, dt);
        fastest = Math.max(fastest, Math.abs(f.x - last) / dt);
        last = f.x;
      }
    };
    go(0.9, 1);
    expect(f.x).toBeGreaterThan(1.8);
    go(3, 0);
    expect(Math.abs(f.x)).toBeLessThan(0.02);
    expect(f.zoom).toBeCloseTo(1, 2);
    expect(fastest).toBeLessThan(7);
  });
});

it('the yank reaches out, hauls in and lets go', () => {
  expect(heaveCurve(0).weight).toBe(0);
  expect(heaveCurve(0.12).pull).toBe(0);
  expect(heaveCurve(0.6)).toEqual({ weight: 1, pull: 1 });
  expect(heaveCurve(0.72).pull).toBeGreaterThan(1.1);
  expect(heaveCurve(1).weight).toBe(0);
});
