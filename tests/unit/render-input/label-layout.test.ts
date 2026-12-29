import { describe, expect, it } from 'vitest';
import { clampLabelAnchor } from '../../../src/game/label-layout';

// 390x844 phone at zoom 1.02 (zoomForViewport) -> ~382x827 world px visible.
const VIEW = { scrollX: 100, scrollY: 200, width: 382, height: 827 };
const W = 60; // e.g. "LOCKED" at 14px
const H = 20;

function box(p: { x: number; y: number }) {
  return { l: p.x - W / 2, r: p.x + W / 2, t: p.y - H, b: p.y };
}

describe('world label layout', () => {
  it('leaves a label that already fits untouched', () => {
    expect(clampLabelAnchor(300, 500, W, H, VIEW, 6)).toEqual({ x: 300, y: 500 });
  });

  it('pulls a label at the left/right edge fully inside the margin', () => {
    const l = box(clampLabelAnchor(105, 500, W, H, VIEW, 6));
    expect(l.l).toBeCloseTo(VIEW.scrollX + 6);
    const r = box(clampLabelAnchor(VIEW.scrollX + VIEW.width - 2, 500, W, H, VIEW, 6));
    expect(r.r).toBeCloseTo(VIEW.scrollX + VIEW.width - 6);
  });

  it('pushes a label at the top edge down so its top is inside', () => {
    const b = box(clampLabelAnchor(300, VIEW.scrollY + 4, W, H, VIEW, 6));
    expect(b.t).toBeCloseTo(VIEW.scrollY + 6);
  });

  it('does not pin labels of off-screen entities to the edge', () => {
    expect(clampLabelAnchor(VIEW.scrollX - 40, 500, W, H, VIEW, 6)).toEqual({ x: VIEW.scrollX - 40, y: 500 });
    expect(clampLabelAnchor(300, VIEW.scrollY + VIEW.height + H + 10, W, H, VIEW, 6)).toEqual({ x: 300, y: VIEW.scrollY + VIEW.height + H + 10 });
  });

  it('pulls a partly visible label (entity just off screen) fully inside', () => {
    const b = box(clampLabelAnchor(VIEW.scrollX - 10, 500, W, H, VIEW, 6));
    expect(b.l).toBeCloseTo(VIEW.scrollX + 6);
  });

  it('centres a label wider than the view', () => {
    const p = clampLabelAnchor(VIEW.scrollX + 10, 500, 500, H, VIEW, 6);
    expect(p.x).toBeCloseTo(VIEW.scrollX + VIEW.width / 2);
  });
});
