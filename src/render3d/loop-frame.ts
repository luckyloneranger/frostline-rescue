// Camera help for rope loops: leans the view toward the loop and pulls out, on springs so it never jolts.

/** How far the hero may drift from the middle of the view (share of the half size). */
const HERO_X = 0.5;
const HERO_Y = 0.38;
const MAX_ZOOM = 1.24;

export interface FrameTarget { x: number; y: number; zoom: number }

/**
 * Where to look so a loop is mostly in view. `poly` is in tiles; the answer is an offset from the hero
 * view in screen-aligned tiles (right, down) and a distance factor, for a view of 2 halfW by 2 halfH.
 */
export function frameLoop(poly: readonly number[], hx: number, hz: number, yaw: number, halfW: number, halfH: number, out: FrameTarget): FrameTarget {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  let x0 = 0;
  let x1 = 0;
  let y0 = 0;
  let y1 = 0;
  for (let i = 0; i < poly.length; i += 2) {
    const dx = poly[i]! - hx;
    const dz = poly[i + 1]! - hz;
    const r = dx * c - dz * s;
    const d = dx * s + dz * c;
    x0 = Math.min(x0, r);
    x1 = Math.max(x1, r);
    y0 = Math.min(y0, d);
    y1 = Math.max(y1, d);
  }
  // Room for the snow that flies up, and for the panels at the top.
  const need = Math.max((x1 - x0 + 1.6) / (halfW * 2), (y1 - y0 + 3) / (halfH * 2), 1);
  out.zoom = Math.min(MAX_ZOOM, need);
  const lx = halfW * out.zoom;
  const ly = halfH * out.zoom;
  // Only move as far as it takes to bring the loop in.
  out.x = clampAbs(reach(x0 - 0.8, x1 + 0.8, lx), lx * HERO_X);
  out.y = clampAbs(reach(y0 - 2, y1 + 1, ly), ly * HERO_Y);
  return out;
}

const clampAbs = (v: number, m: number): number => Math.max(-m, Math.min(m, v));

/** Smallest shift that fits a span in +-half; the middle of the span when it does not fit. */
function reach(a: number, b: number, half: number): number {
  if (b - a > half * 2) return (a + b) / 2;
  return a < -half ? a + half : b > half ? b - half : 0;
}

/** Follows a target without ever jumping in speed. */
class Spring {
  v = 0;
  private speed = 0;
  constructor(readonly rest = 0) {
    this.v = rest;
  }
  update(to: number, rate: number, dt: number): number {
    // Exact step of a critically damped spring, so slow frames stay smooth too.
    const d = this.v - to;
    const k = (this.speed + rate * d) * dt;
    const e = Math.exp(-rate * dt);
    this.speed = (this.speed - rate * k) * e;
    this.v = to + (d + k) * e;
    return this.v;
  }
  reset(): void {
    this.v = this.rest;
    this.speed = 0;
  }
}

export class LoopFrame {
  /** World offset of the focus, and the distance factor. */
  x = 0;
  z = 0;
  zoom = 1;
  private readonly sx = new Spring();
  private readonly sz = new Spring();
  private readonly out = new Spring(1);
  private readonly to: FrameTarget = { x: 0, y: 0, zoom: 1 };

  /** `k` 0..1 is how much to frame the loop: a little as it is about to close, all the way once it has. */
  update(poly: readonly number[] | null, k: number, hx: number, hz: number, yaw: number, halfW: number, halfH: number, dt: number): void {
    const t = this.to;
    if (poly && k > 0) frameLoop(poly, hx, hz, yaw, halfW, halfH, t);
    else t.x = t.y = t.zoom = 0;
    const on = poly !== null && k > 0;
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    const rate = on ? 6.5 : 3.4;
    this.x = this.sx.update(on ? (t.x * c + t.y * s) * k : 0, rate, dt);
    this.z = this.sz.update(on ? (-t.x * s + t.y * c) * k : 0, rate, dt);
    this.zoom = this.out.update(on ? 1 + (t.zoom - 1) * k : 1, rate, dt);
  }

  reset(): void {
    this.sx.reset();
    this.sz.reset();
    this.out.reset();
    this.x = this.z = 0;
    this.zoom = 1;
  }
}
