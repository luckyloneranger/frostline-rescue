import { describe, expect, it } from 'vitest';
import type { SimSnapshot } from '../../../src/contracts';
import { createSession } from '../../../src/app/session';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { LEVEL_1 } from '../../../src/data/level1';
import { LOWEST_QUALITY, QualityPicker, StepBlend } from '../../../src/render3d/motion';

/** Walk up a cleared path and return the drawn speed (tiles per second) of every frame. */
function drawnSpeeds(frames: readonly number[]): number[] {
  const session = createSession({ level: LEVEL_1, balance: DEFAULT_BALANCE });
  const blend = new StepBlend<SimSnapshot>();
  const out: number[] = [];
  let last: number | null = null;
  let t = 0;
  for (let i = 0; t < 1000; i++) {
    const dt = frames[i % frames.length]!;
    t += dt;
    const f = session.frame(dt, () => [{ type: 'MOVE', x: 0, y: -1 }]);
    for (const s of f.stepped) blend.push(s);
    blend.push(f.snapshot);
    const y = blend.at(blend.prev?.player.position.y, f.snapshot.player.position.y, f.alpha);
    if (last !== null && t > 250) out.push(((last - y) / dt) * 1000);
    last = y;
  }
  return out;
}

describe('smooth motion', () => {
  it.each([
    ['60 fps', [16.7]],
    ['45 fps', [22.2]],
    ['30 fps', [33.3]],
    ['15 fps', [66]],
    ['uneven frames', [16.7, 16.7, 50, 16.7, 83, 33.3]],
  ])('walks at an even speed at %s', (_name, frames) => {
    const v = drawnSpeeds(frames);
    expect(v.length).toBeGreaterThan(8);
    expect(Math.max(...v) - Math.min(...v)).toBeLessThan(0.05);
  });

  it('does not blend across a restart', () => {
    const b = new StepBlend<{ tick: number }>();
    expect(b.push({ tick: 90 })).toBe(true);
    expect(b.push({ tick: 91 })).toBe(false);
    expect(b.prev?.tick).toBe(90);
    expect(b.push({ tick: 3 })).toBe(true);
    expect(b.prev).toBeNull();
  });
});

describe('quality picker', () => {
  const run = (q: QualityPicker, ms: (level: number) => number, frames = 1500): number => {
    for (let i = 0; i < frames; i++) q.frame(ms(q.level));
    return q.level;
  };
  it('keeps full quality on a fast device, even with a rare long frame', () => {
    let i = 0;
    expect(run(new QualityPicker(), () => (i++ % 20 === 0 ? 60 : 16.7))).toBe(0);
  });
  it('steps down until frames are fast enough', () => {
    expect(run(new QualityPicker(), (l) => [30, 22, 16.7, 16.7, 16.7][l]!)).toBe(2);
    expect(run(new QualityPicker(), (l) => [80, 60, 45, 34, 25][l]!)).toBe(LOWEST_QUALITY);
  });
  it('does not make a struggling device wait: a few long frames are enough to step down', () => {
    expect(run(new QualityPicker(), (l) => [400, 300, 200, 150, 90][l]!, 12)).toBeGreaterThan(0);
  });
  it('returns to full quality when the screen itself is capped at 30 fps', () => {
    expect(run(new QualityPicker(), () => 33.3)).toBe(0);
  });
});
