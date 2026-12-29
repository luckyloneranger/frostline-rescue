import { describe, expect, it } from 'vitest';
import { LEVELS } from '../../../src/content/levels';
import { screenToWorld, supports3d, VIEW_YAW } from '../../../src/render3d/world';

describe('3D view helpers', () => {
  it('turns screen input by the camera angle and keeps its strength', () => {
    const up = screenToWorld(0, -1);
    expect(up.x).toBeCloseTo(-Math.sin(VIEW_YAW), 9);
    expect(up.y).toBeCloseTo(-Math.cos(VIEW_YAW), 9);
    const half = screenToWorld(0.5, 0);
    expect(Math.hypot(half.x, half.y)).toBeCloseTo(0.5, 9);
    expect(screenToWorld(0, 0)).toEqual({ x: 0, y: 0 });
  });

  it('is used for Level 1 only; levels with 2D-only mechanics keep the 2D view', () => {
    expect(LEVELS.filter(supports3d).map((l) => l.id)).toEqual(['level-1']);
  });
});
