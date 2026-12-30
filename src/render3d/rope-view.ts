// Everything the rope does on screen: it hangs from the hero's hand with some slack, runs round the
// fire to its post, tightens and lights up when a loop is about to close, and when one does the loop
// cinches inward, tears the snow out as it passes and whips back to the hero. Only dressing: the
// simulation has already cleared the tiles.
import * as THREE from 'three';
import type { LevelData, SimSnapshot } from '../contracts';
import type { RipSize } from '../content/rope-feel';
import { insidePolygon, ROPE_MIN_LOOP, ROPE_SAMPLE } from '../sim/rope';
import { Rope } from './effects';
import { clamp01, ease } from './kit';
import { around, closedLoop, closing, nearness, resample, sweepTime } from './loop-shape';

/** Seconds from closing to pulled tight, matched to the thud in the rip sounds (src/audio/plan.ts). */
const CINCH: Readonly<Record<RipSize, number>> = { small: 0.24, big: 0.34, huge: 0.42 };
const WHIP = 0.24;
/** Extra time the yank takes to settle, and the camera to stay on the loop. */
const SETTLE = 0.16;
const LINGER = 0.55;
const RING = 64;
const RADIUS = 0.075;
/** Clear of the fire stones and the furnace. */
const FIRE_GAP = 1.05;
/** The rope rises to the hand over this much of its length (tiles). */
const RISE = 1.9;
/** Height of rope on the ground, and how far it lifts out of its trench when tight. */
const GROUND = 0.12;
const LIFT = 0.55;

interface Closing {
  /** The loop as it lay, evenly spaced, the hero's end first. */
  readonly ring: readonly number[];
  readonly ax: number;
  readonly az: number;
  readonly sec: number;
  readonly end: number;
  readonly tears: { readonly x: number; readonly z: number; readonly at: number }[];
  readonly wolves: readonly string[];
  readonly still: boolean;
  /** Height the rope starts from: it is already off the ground when it was tight. */
  readonly low: number;
  t: number;
  next: number;
  snapped: boolean;
}

export class RopeView {
  readonly root = new THREE.Group();
  private readonly live = new Rope();
  private readonly loop = new Rope();
  private readonly pts: THREE.Vector3[] = [];
  private readonly ringPts: THREE.Vector3[] = [];
  private now: Closing | null = null;
  private about: number[] | null = null;
  private aboutTo = 0;
  /** 0 slack .. 1 taut and lit. */
  private tight = 0;
  private wave = 0;
  private shown = 0;
  private homeRun: { key: number; pts: number[] } = { key: NaN, pts: [] };

  constructor(private readonly level: LevelData) {
    this.root.add(this.live.mesh, this.loop.mesh);
    this.live.mesh.visible = this.loop.mesh.visible = false;
  }

  reset(): void {
    this.now = null;
    this.about = null;
    this.aboutTo = this.tight = this.shown = 0;
    this.live.mesh.visible = this.loop.mesh.visible = false;
  }

  /** Once per simulation step: is the hero about to close a loop that would catch something? */
  step(prev: SimSnapshot | null, s: SimSnapshot): void {
    this.about = null;
    this.aboutTo = 0;
    const t = s.rope?.trail;
    if (!t || t.length < 12 || !prev || s.player.collapsed) return;
    const { x, y } = s.player.position;
    const vx = x - prev.player.position.x;
    const vy = y - prev.player.position.y;
    const { camp } = this.level;
    const toward = (px: number, py: number): boolean => vx * (px - x) + vy * (py - y) > 0;
    const n = t.length / 2;
    let best = 1.7;
    let from = -1;
    const home = Math.hypot(camp.x - x, camp.y - y) - s.camp.innerRadius;
    if (home < best && toward(camp.x, camp.y)) {
      best = home;
      from = 0;
    }
    for (let i = 0; i < n && (n - 1 - i) * ROPE_SAMPLE >= ROPE_MIN_LOOP - 1; i++) {
      const d = Math.hypot(t[i * 2]! - x, t[i * 2 + 1]! - y);
      if (d >= best || !toward(t[i * 2]!, t[i * 2 + 1]!)) continue;
      best = d;
      from = i;
    }
    if (from < 0) return;
    const poly = [x, y, ...(from === 0 && best === home ? [camp.x, camp.y] : []), ...t.slice(from * 2)];
    if (!this.catches(s, poly)) return;
    this.about = poly;
    this.aboutTo = nearness(best);
  }

  private catches(s: SimSnapshot, poly: readonly number[]): boolean {
    if (s.wolves?.some((w) => w.mode !== 'caught' && insidePolygon(poly, w.position.x, w.position.y))) return true;
    for (let i = 0; i < s.snow.length; i++) {
      if ((s.snow[i] ?? 0) === 0) continue;
      const x = i % s.width;
      const y = Math.floor(i / s.width);
      if (this.level.collision[y]?.[x] === '.' && insidePolygon(poly, x + 0.5, y + 0.5)) return true;
    }
    return false;
  }

  /** A loop closed in this step. Returns the way to its middle, for the hero to pull against. */
  close(prev: SimSnapshot, s: SimSnapshot, tiles: readonly { readonly x: number; readonly y: number }[], size: RipSize, wolves: readonly string[], motion: boolean): { readonly x: number; readonly z: number } {
    const { x, y } = s.player.position;
    const poly = closedLoop(prev.rope?.trail ?? [], s.rope?.trail ?? [], x, y);
    // Home again: the last side runs round the fire to where the rope left camp.
    if ((s.rope?.trail.length ?? 0) === 0 && poly.length > 4) {
      poly.splice(2, 0, ...around(x, y, poly[2]!, poly[3]!, this.level.camp.x, this.level.camp.y, FIRE_GAP));
    }
    const ring = resample(poly, RING);
    let ax = 0;
    let az = 0;
    let n = 0;
    for (const w of wolves) {
      const at = s.wolves?.find((q) => q.id === w)?.position;
      if (!at) continue;
      ax += at.x;
      az += at.y;
      n++;
    }
    if (n === 0) {
      for (const t of tiles) {
        ax += t.x + 0.5;
        az += t.y + 0.5;
      }
      n = tiles.length;
    }
    // Pulled in toward the hero, who does the hauling; round a wolf it closes where the wolf stands.
    const lean = wolves.length > 0 ? 0 : 0.25;
    ax = (ax / Math.max(1, n)) * (1 - lean) + x * lean;
    az = (az / Math.max(1, n)) * (1 - lean) + y * lean;
    let girth = 0;
    for (let i = 0; i < RING; i++) girth += Math.hypot(ring[i * 2]! - ax, ring[i * 2 + 1]! - az) / RING;
    const sec = CINCH[size];
    const end = Math.min(0.6, (wolves.length > 0 ? 0.42 : 0.24) / Math.max(0.2, girth));
    const tears = tiles.map((t) => ({ x: t.x + 0.5, z: t.y + 0.5, at: motion ? sweepTime(ring, ax, az, t.x + 0.5, t.y + 0.5, sec, end) : 0 })).sort((a, b) => a.at - b.at);
    this.now = { ring, ax, az, sec, end, tears, wolves, still: !motion, low: GROUND + this.tight * LIFT, t: 0, next: 0, snapped: false };
    return { x: ax - x, z: az - y };
  }

  /** When the closing loop reaches a spot, in seconds from now. */
  readonly delayAt = (x: number, z: number): number => {
    const c = this.now;
    return c ? Math.max(0, sweepTime(c.ring, c.ax, c.az, x, z, c.sec, c.end) - 0.02 - c.t) : 0;
  };

  /** A wolf the loop has not reached yet still stands. */
  holds(wolf: string): boolean {
    return this.now !== null && !this.now.snapped && this.now.wolves.includes(wolf);
  }

  /** 0..1 through the hero's yank. */
  get heave(): number {
    const c = this.now;
    if (!c || c.still) return 0;
    const k = c.t / (c.sec + SETTLE);
    return k < 1 ? Math.max(0.001, k) : 0;
  }

  /** The loop the camera should show, and how much. */
  get frame(): { readonly poly: readonly number[] | null; readonly k: number } {
    const c = this.now;
    if (c) return { poly: c.ring, k: c.t < c.sec + LINGER ? 1 : 0 };
    return { poly: this.about, k: this.aboutTo * 0.45 };
  }

  /** `hand` is where the hero holds it. `tear` is called as the loop passes each tile, `snap` once it is tight. */
  update(s: SimSnapshot, hand: THREE.Vector3, speed: number, show: boolean, dt: number, motion: boolean, tear: (x: number, z: number) => void, snap: () => void): void {
    this.wave += dt * (2.5 + speed * 2.4);
    this.tight = ease(this.tight, this.aboutTo, this.aboutTo > this.tight ? 14 : 6, dt);
    this.updateLoop(hand, dt, tear, snap);
    this.updateLive(s, hand, speed, show, dt, motion);
  }

  private updateLoop(hand: THREE.Vector3, dt: number, tear: (x: number, z: number) => void, snap: () => void): void {
    const c = this.now;
    if (!c) return;
    c.t += dt;
    for (let q = c.tears[c.next]; q && q.at <= c.t; q = c.tears[++c.next]) tear(q.x, q.z);
    if (!c.snapped && (c.still || c.t >= c.sec)) {
      c.snapped = true;
      snap();
    }
    if (c.t >= c.sec + LINGER) {
      this.now = null;
      this.loop.mesh.visible = false;
      return;
    }
    if (c.still) {
      // Reduced motion: the loop lights up where it lies, then thins away.
      const k = clamp01(1 - c.t / 0.45);
      for (let i = 0; i <= RING; i++) this.at(this.ringPts, i, c.ring[(i % RING) * 2]!, c.low, c.ring[(i % RING) * 2 + 1]!);
      this.ringPts.length = RING + 1;
      this.loop.glow(k);
      this.loop.set(this.ringPts, k > 0 ? RADIUS * k : 0);
      this.loop.mesh.visible = k > 0;
      return;
    }
    const back = clamp01((c.t - c.sec) / WHIP);
    if (back >= 1) {
      this.loop.mesh.visible = false;
      return;
    }
    const size = back > 0 ? c.end * (1 - back) : closing(c.t, c.sec, c.end);
    const u = clamp01(c.t / c.sec);
    // The noose end: stays on the middle while closing, then flies back to the hand in an arc.
    const e = back * back * (3 - 2 * back);
    const ex = c.ax + (hand.x - c.ax) * e;
    const ez = c.az + (hand.z - c.az) * e;
    // Up out of its trench first, so it shows over the snow it cuts.
    const y = c.low + (0.94 - c.low) * Math.min(1, u * 3.5) * (1 - e) + (hand.y - c.low) * e + Math.sin(back * Math.PI) * 0.9;
    const px = ex + (c.ring[0]! - c.ax) * size;
    const pz = ez + (c.ring[1]! - c.az) * size;
    let n = 0;
    const line = 14;
    const far = Math.hypot(px - hand.x, pz - hand.z) || 1;
    for (let i = 0; i < line; i++) {
      const k = i / line;
      // Taut while hauling; on the way back a wave runs along it.
      const w = back > 0 ? Math.sin(k * 9 - back * 16) * 0.3 * Math.sin(k * Math.PI) * (1 - back) * Math.min(1, back * 5) : 0;
      this.at(this.ringPts, n++, hand.x + (px - hand.x) * k - ((pz - hand.z) / far) * w, hand.y + (y - hand.y) * k + Math.abs(w) * 0.6, hand.z + (pz - hand.z) * k + ((px - hand.x) / far) * w);
    }
    // Too small to be a noose any more: just the rope's end.
    if (size < c.end * 0.5) this.at(this.ringPts, n++, px, y, pz);
    else for (let i = 0; i <= RING; i++) {
      const q = (i % RING) * 2;
      this.at(this.ringPts, n++, ex + (c.ring[q]! - c.ax) * size, y, ez + (c.ring[q + 1]! - c.az) * size);
    }
    this.ringPts.length = n;
    // A flash as it closes and another as it snaps tight.
    this.loop.glow(back > 0 ? 1.3 * (1 - back) : Math.max(1.3 - u * 1.8, 1.3 * u * u));
    this.loop.set(this.ringPts, RADIUS * (1 + (1 - back) * 0.25));
  }

  private updateLive(s: SimSnapshot, hand: THREE.Vector3, speed: number, show: boolean, dt: number, motion: boolean): void {
    const post = this.level.rope;
    const t = s.rope?.trail;
    if (!post || !t || t.length < 4 || !show) {
      this.live.mesh.visible = false;
      this.shown = 0;
      return;
    }
    // Pays out from the hand when the hero leaves camp, instead of popping into place.
    this.shown = motion ? Math.min(1, this.shown + dt * 4.5) : 1;
    const k0 = this.shown * (2 - this.shown);
    const slack = 1 - this.tight;
    const ground = GROUND + this.tight * LIFT;
    let n = 0;
    const put = (x: number, y: number, z: number): void => {
      this.at(this.pts, n++, hand.x + (x - hand.x) * k0, hand.y + (y - hand.y) * k0, hand.z + (z - hand.z) * k0);
    };
    put(post.x, 0.58, post.y);
    const run = this.run(post.x, post.y, t[0]!, t[1]!);
    const m = run.length / 2;
    for (let i = 0; i < m; i++) {
      const k = (i + 1) / (m + 1);
      // Drops from the post to the ground; lies along it, or hangs straight when taut.
      const low = GROUND + (0.58 - GROUND) * Math.pow(1 - k, 3.2);
      put(run[i * 2]!, low + (0.58 * (1 - k) + ground * k - low) * this.tight, run[i * 2 + 1]!);
    }
    const count = t.length / 2;
    const lively = motion ? clamp01(speed / 2.5) : 0;
    let lx = post.x;
    let lz = post.y;
    for (let i = 0; i < count; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(count - 1, i + 1);
      const x = (t[a * 2]! + t[i * 2]! * 2 + t[b * 2]!) / 4;
      const z = (t[a * 2 + 1]! + t[i * 2 + 1]! * 2 + t[b * 2 + 1]!) / 4;
      // Points under the hero are left out, because the trail is a step ahead of the drawn hero.
      const gap = i < count - 9 ? 9 : Math.hypot(x - hand.x, z - hand.z);
      if (gap < 0.32) continue;
      const nx = t[b * 2]! - t[a * 2]!;
      const nz = t[b * 2 + 1]! - t[a * 2 + 1]!;
      const l = Math.hypot(nx, nz) || 1;
      const near = clamp01(1 - gap / RISE);
      // Lies in loose bends (fixed to the ground, so it does not crawl); swings a little by the hand.
      let side = Math.sin(x * 2.3 + 1) * Math.cos(z * 2.9) * 0.1 * slack * (1 - near);
      side += Math.sin(gap * 3.4 + this.wave) * 0.07 * lively * near * (1 - near) * 4 * (0.35 + slack * 0.65);
      const sag = near * near * (1 + 0.12 * Math.sin(this.wave * 1.3) * lively);
      const y = ground + (hand.y - ground) * (sag * slack + near * this.tight);
      lx = x - (nz / l) * side;
      lz = z + (nx / l) * side;
      put(lx, y, lz);
    }
    // Close to the hand the trail points are too far apart to show the sag.
    const gap = Math.hypot(lx - hand.x, lz - hand.z);
    const ly = this.pts[n - 1]!.y;
    if (k0 === 1 && gap > 0.2) for (const k of [0.35, 0.7]) put(lx + (hand.x - lx) * k, ly + (hand.y - ly) * (k * k * slack + k * this.tight), lz + (hand.z - lz) * k);
    put(hand.x, hand.y, hand.z);
    this.pts.length = n;
    const beat = motion ? 0.85 + 0.15 * Math.sin(this.wave * 3) : 1;
    this.live.glow(this.tight * 0.75 * beat);
    this.live.set(this.pts, RADIUS * (1 + this.tight * 0.18));
  }

  /** Path from the post round the fire to where the trail starts; worked out again only when that moves. */
  private run(ax: number, az: number, bx: number, bz: number): number[] {
    const key = bx * 1000 + bz;
    if (this.homeRun.key !== key) this.homeRun = { key, pts: around(ax, az, bx, bz, this.level.camp.x, this.level.camp.y, FIRE_GAP) };
    return this.homeRun.pts;
  }

  private at(list: THREE.Vector3[], i: number, x: number, y: number, z: number): void {
    (list[i] ?? (list[i] = new THREE.Vector3())).set(x, y, z);
  }

  dispose(): void {
    this.live.dispose();
    this.loop.dispose();
  }
}
