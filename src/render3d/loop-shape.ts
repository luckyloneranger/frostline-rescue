// Shapes and timing of a closing rope loop, as plain numbers so they can be unit tested. Points are
// flat x, y pairs in tiles, like the trail in the snapshot.
import { ROPE_MAX_POINTS } from '../sim/rope';

/** The pull starts after this long: time to see the rope flash before it moves (seconds). */
export const WINDUP = 0.05;
const POWER = 2.2;

/**
 * The loop that just closed: the hero first, then round the rope and back to the hero. `before` is the
 * trail one step ago and `after` what the simulation left of it (nothing when the lap ended at camp).
 */
export function closedLoop(before: readonly number[], after: readonly number[], x: number, y: number): number[] {
  const t = [...before, x, y];
  if (t.length > ROPE_MAX_POINTS * 2) t.splice(0, t.length - ROPE_MAX_POINTS * 2);
  const from = Math.max(0, after.length - 2);
  return [x, y, ...t.slice(from, -2)];
}

/** Straight line from a to b that bends round a circle instead of crossing it. Ends are not included. */
export function around(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, r: number, step = 0.3): number[] {
  const out: number[] = [];
  const line = (x0: number, y0: number, x1: number, y1: number): void => {
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / step));
    for (let i = 1; i < n; i++) out.push(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n);
  };
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  const k = Math.min(1, Math.max(0, ((cx - ax) * dx + (cy - ay) * dy) / len2));
  const da = Math.hypot(ax - cx, ay - cy);
  const db = Math.hypot(bx - cx, by - cy);
  if (Math.hypot(ax + dx * k - cx, ay + dy * k - cy) >= r || da <= r || db <= r) {
    line(ax, ay, bx, by);
    return out;
  }
  // Two tangents joined by an arc, on the side the straight line already leans to.
  const side = dx * (cy - ay) - dy * (cx - ax) > 0 ? 1 : -1;
  const a0 = Math.atan2(ay - cy, ax - cx) + side * Math.acos(r / da);
  const a1 = Math.atan2(by - cy, bx - cx) - side * Math.acos(r / db);
  const turn = (((a1 - a0) * side) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
  line(ax, ay, cx + Math.cos(a0) * r, cy + Math.sin(a0) * r);
  const n = Math.max(1, Math.ceil((turn * r) / step));
  for (let i = 0; i <= n; i++) {
    const a = a0 + (side * turn * i) / n;
    out.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  line(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, bx, by);
  return out;
}

/** `n` points spread evenly round a closed outline, starting at its first point. */
export function resample(poly: readonly number[], n: number): number[] {
  const m = poly.length / 2;
  let total = 0;
  for (let i = 0; i < m; i++) total += edge(poly, i);
  const out: number[] = [];
  let i = 0;
  let done = 0;
  for (let k = 0; k < n; k++) {
    const want = (total * k) / n;
    while (i < m - 1 && done + edge(poly, i) < want) done += edge(poly, i++);
    const q = Math.min(1, (want - done) / (edge(poly, i) || 1));
    const j = (i + 1) % m;
    out.push(poly[i * 2]! + (poly[j * 2]! - poly[i * 2]!) * q, poly[i * 2 + 1]! + (poly[j * 2 + 1]! - poly[i * 2 + 1]!) * q);
  }
  return out;
}

function edge(p: readonly number[], i: number): number {
  const j = (i + 1) % (p.length / 2);
  return Math.hypot(p[j * 2]! - p[i * 2]!, p[j * 2 + 1]! - p[i * 2 + 1]!);
}

/** Size of the closing loop at time t (1 = as it lay, `end` = pulled tight). Slow start, hard finish. */
export function closing(t: number, sec: number, end: number): number {
  const u = Math.min(1, Math.max(0, (t - WINDUP) / (sec - WINDUP)));
  return 1 - (1 - end) * Math.pow(u, POWER);
}

/** When the loop, closing on (ax, ay), sweeps over a point (seconds after it closed). */
export function sweepTime(poly: readonly number[], ax: number, ay: number, x: number, y: number, sec: number, end: number): number {
  const dx = x - ax;
  const dy = y - ay;
  if (Math.hypot(dx, dy) < 1e-6) return sec;
  // The nearest crossing beyond the point, on the ray from the centre through it.
  let far = Infinity;
  const m = poly.length / 2;
  for (let i = 0, j = m - 1; i < m; j = i++) {
    const px = poly[j * 2]! - ax;
    const py = poly[j * 2 + 1]! - ay;
    const ex = poly[i * 2]! - ax - px;
    const ey = poly[i * 2 + 1]! - ay - py;
    const det = dx * ey - dy * ex;
    if (Math.abs(det) < 1e-9) continue;
    const along = (dx * py - dy * px) / -det;
    const u = (px * ey - py * ex) / det;
    if (along >= 0 && along <= 1 && u >= 1 && u < far) far = u;
  }
  const size = far === Infinity ? 1 : 1 / far;
  const u = Math.pow(Math.min(1, Math.max(0, (1 - size) / (1 - end))), 1 / POWER);
  return WINDUP + u * (sec - WINDUP);
}

/** How near the hero is to closing a loop: 0 = not at all, 1 = about to. */
export function nearness(gap: number): number {
  const k = Math.min(1, Math.max(0, (1.7 - gap) / 1.3));
  return k * k * (3 - 2 * k);
}
