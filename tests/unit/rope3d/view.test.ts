import { describe, expect, it } from 'vitest';
import { screenToWorld, VIEW_YAW } from '../../../src/render3d/world';

describe('3D view helpers', () => {
  it('turns screen input by the camera angle and keeps its strength', () => {
    const up = screenToWorld(0, -1);
    expect(up.x).toBeCloseTo(-Math.sin(VIEW_YAW), 9);
    expect(up.y).toBeCloseTo(-Math.cos(VIEW_YAW), 9);
    const half = screenToWorld(0.5, 0);
    expect(Math.hypot(half.x, half.y)).toBeCloseTo(0.5, 9);
    expect(screenToWorld(0, 0)).toEqual({ x: 0, y: 0 });
  });
});
