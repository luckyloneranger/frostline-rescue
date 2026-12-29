import { describe, expect, it } from 'vitest';
import { DEFAULT_CAMERA, snapCamera, stepCamera, zoomForViewport } from '../../../src/game/camera';

const BOUNDS = { x: 0, y: 0, width: 4000, height: 4000 };
const VW = 390;
const VH = 844;

function inCentral40(cam: { scrollX: number; scrollY: number }, x: number, y: number): boolean {
  const eps = 1e-6;
  return (
    x >= cam.scrollX + VW * 0.3 - eps &&
    x <= cam.scrollX + VW * 0.7 + eps &&
    y >= cam.scrollY + VH * 0.3 - eps &&
    y <= cam.scrollY + VH * 0.7 + eps
  );
}

describe('follow camera', () => {
  it('snaps centred on the player, clamped to bounds', () => {
    expect(snapCamera(2000, 2000, VW, VH, BOUNDS)).toEqual({ scrollX: 2000 - VW / 2, scrollY: 2000 - VH / 2 });
    expect(snapCamera(10, 10, VW, VH, BOUNDS)).toEqual({ scrollX: 0, scrollY: 0 });
  });

  it('centres a world smaller than the view', () => {
    const cam = snapCamera(100, 100, VW, VH, { x: 0, y: 0, width: 384, height: 512 });
    expect(cam.scrollX).toBeCloseTo((384 - VW) / 2);
    expect(cam.scrollY).toBeCloseTo((512 - VH) / 2);
  });

  it('keeps the player inside the central 40% while moving fast and turning', () => {
    let x = 2000;
    let y = 2000;
    let cam = snapCamera(x, y, VW, VH, BOUNDS);
    for (let f = 0; f < 600; f++) {
      const dir = Math.floor(f / 37) % 4; // abrupt direction changes
      const sp = 6; // px per frame, well above walk speed
      x += [sp, 0, -sp, 0][dir] ?? 0;
      y += [0, sp, 0, -sp][dir] ?? 0;
      cam = stepCamera(cam, x, y, VW, VH, BOUNDS, 16.7);
      expect(inCentral40(cam, x, y)).toBe(true);
    }
  });

  it('never overshoots: approach toward a still target is monotonic', () => {
    let cam = snapCamera(2000, 2000, VW, VH, BOUNDS);
    const tx = 2100;
    const goal = tx - VW / 2;
    let prevGap = goal - cam.scrollX;
    for (let f = 0; f < 200; f++) {
      cam = stepCamera(cam, tx, 2000, VW, VH, BOUNDS, 16.7);
      const gap = goal - cam.scrollX;
      expect(gap).toBeGreaterThanOrEqual(-1e-9);
      expect(gap).toBeLessThanOrEqual(prevGap + 1e-9);
      prevGap = gap;
    }
    expect(prevGap).toBeLessThan(0.5);
  });

  it('reduced camera movement only moves when the player leaves the dead zone', () => {
    const opts = { ...DEFAULT_CAMERA, reducedMotion: true };
    const start = snapCamera(2000, 2000, VW, VH, BOUNDS);
    const still = stepCamera(start, 2050, 2000, VW, VH, BOUNDS, 16.7, opts);
    expect(still).toEqual(start);
    const pushed = stepCamera(start, 2000 + VW * 0.3, 2000, VW, VH, BOUNDS, 16.7, opts);
    expect(inCentral40(pushed, 2000 + VW * 0.3, 2000)).toBe(true);
  });

  it('is deterministic', () => {
    const run = () => {
      let cam = snapCamera(500, 500, VW, VH, BOUNDS);
      for (let i = 0; i < 100; i++) cam = stepCamera(cam, 500 + i * 3, 500 + i, VW, VH, BOUNDS, 16.7);
      return cam;
    };
    expect(run()).toEqual(run());
  });

  it('zoom fits ~12 tiles across the narrow axis, within limits', () => {
    expect(zoomForViewport(390, 844)).toBeCloseTo(1.02, 2);
    expect(zoomForViewport(320, 568)).toBeCloseTo(0.83, 2);
    expect(zoomForViewport(1440, 900)).toBeCloseTo(2.34, 2);
    expect(zoomForViewport(100, 100)).toBe(0.75);
    expect(zoomForViewport(5000, 5000)).toBe(2.5);
  });
});
