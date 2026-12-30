// The end of a run in the 3D view. A win: everyone still about runs to the fire (or stays on the sled),
// turns to the viewer and cheers in their own time, the fire flares, confetti goes up in a few bursts and
// the light turns warm. A loss: the world slows to a stop. Dressing only; the simulation is over by then.
import * as THREE from 'three';
import { clamp01, hash } from './kit';

export interface Spot {
  readonly x: number;
  readonly z: number;
}

/** Places round the fire, from the middle of the near side outwards: [turn from the viewer, distance]. */
const RING = [[0, 2.05], [-0.52, 2.0], [0.52, 2.0], [-1.02, 2.1], [1.02, 2.1], [-0.27, 2.95], [0.27, 2.95], [-0.72, 2.95], [0.72, 2.95], [-1.5, 2.2], [1.5, 2.2], [-1.15, 3.1], [1.15, 3.1]] as const;

/** Up to `n` places by the fire that are free, best first. `yaw` is where the viewer stands. */
export function partySpots(n: number, cx: number, cz: number, yaw: number, free: (x: number, z: number) => boolean): Spot[] {
  const out: Spot[] = [];
  for (const [a, r] of RING) {
    if (out.length >= n) break;
    const x = cx + Math.sin(yaw + a) * r;
    const z = cz + Math.cos(yaw + a) * r;
    if (free(x, z)) out.push({ x, z });
  }
  return out;
}

/** The first person (the hero) takes the best place; the others the one nearest to them. -1: no place left. */
export function shareSpots(people: readonly Spot[], spots: readonly Spot[]): number[] {
  const left = new Set(spots.keys());
  return people.map((p, i) => {
    let best = -1;
    let near = Infinity;
    if (i === 0 && spots.length > 0) best = 0;
    else for (const j of left) {
      const d = Math.hypot(spots[j]!.x - p.x, spots[j]!.z - p.z);
      if (d < near) {
        near = d;
        best = j;
      }
    }
    left.delete(best);
    return best;
  });
}

/** Someone's way to their place: round the fire, never through it. */
export class Walk {
  x: number;
  z: number;
  vx = 0;
  vz = 0;
  /** Seconds since they arrived, negative on the way. */
  there = -1;
  /** Everyone cheers at their own speed. */
  readonly rate: number;
  private t: number;
  private readonly dur: number;
  private readonly a: number;
  private readonly r: number;
  private readonly da: number;
  private readonly dr: number;

  constructor(from: Spot, readonly to: Spot, private readonly cx: number, private readonly cz: number, readonly seed: number) {
    this.x = from.x;
    this.z = from.z;
    this.rate = 0.82 + hash(seed * 7.3 + 1) * 0.42;
    this.a = Math.atan2(from.x - cx, from.z - cz);
    this.r = Math.hypot(from.x - cx, from.z - cz);
    const b = Math.atan2(to.x - cx, to.z - cz) - this.a;
    this.da = Math.atan2(Math.sin(b), Math.cos(b));
    this.dr = Math.hypot(to.x - cx, to.z - cz) - this.r;
    const far = Math.hypot(this.dr, this.da * (this.r + this.dr / 2));
    this.dur = far < 0.3 ? 0 : Math.min(1.35, Math.max(0.35, far / 4.4));
    this.t = -hash(seed * 3.1) * 0.22;
  }

  /** Point `k` (0..1) of the way there. */
  at(k: number, out: { x: number; z: number }): void {
    const a = this.a + this.da * k;
    const r = this.r + this.dr * k;
    out.x = this.cx + Math.sin(a) * r;
    out.z = this.cz + Math.cos(a) * r;
  }

  step(dt: number): void {
    if (dt <= 0) return;
    this.t += dt;
    const k = this.dur === 0 ? 1 : clamp01(this.t / this.dur);
    this.there = this.t - this.dur;
    const { x, z } = this;
    if (this.dur > 0) this.at(k * (1.35 - 0.35 * k), this);
    this.vx = (this.x - x) / dt;
    this.vz = (this.z - z) / dt;
  }

  get speed(): number {
    return Math.hypot(this.vx, this.vz);
  }
}

/** When the confetti goes up (seconds after the win), how much, and from where: beside the party or above it. */
export const BURSTS = [{ at: 0.18, n: 26, from: 'middle' }, { at: 0.62, n: 34, from: 'left' }, { at: 0.86, n: 34, from: 'right' }, { at: 1.5, n: 54, from: 'above' }, { at: 2.35, n: 40, from: 'above' }] as const;

const PIECES = 190;
const COLORS = [0xffc247, 0xff6a5c, 0x5fe0b4, 0x7fb8ff, 0xffffff, 0xff9ad0].map((c) => new THREE.Color(c));
/** Numbers kept per piece of confetti: place, speed, age, life, spin seed. */
const N = 9;

/** Paper confetti that tumbles and settles on the snow. One draw call, nothing allocated while it falls. */
class Confetti {
  readonly mesh: THREE.InstancedMesh;
  private readonly d = new Float32Array(PIECES * N);
  private next = 0;
  private live = false;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  constructor() {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.115, 0.012, 0.17), new THREE.MeshBasicMaterial(), PIECES);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(PIECES * 3), 3);
    for (let i = 0; i < PIECES; i++) this.mesh.setColorAt(i, COLORS[i % COLORS.length]!);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** `vx`, `vz`: the way it is thrown; `up`: how hard. */
  throw(n: number, x: number, y: number, z: number, wide: number, vx: number, vz: number, up: number): void {
    for (let i = 0; i < n; i++) {
      const s = this.next + 1;
      const o = this.next * N;
      this.next = (this.next + 1) % PIECES;
      const a = hash(s * 1.7 + up) * Math.PI * 2;
      const v = 0.4 + hash(s * 2.9) * 1.5;
      this.d.set([
        x + (hash(s * 3.3) - 0.5) * wide, y + hash(s * 4.1) * 0.5, z + (hash(s * 5.7) - 0.5) * wide * 0.7,
        vx * (0.5 + hash(s * 6.1) * 0.8) + Math.cos(a) * v, up * (0.55 + hash(s * 7.7) * 0.6), vz * (0.5 + hash(s * 6.1) * 0.8) + Math.sin(a) * v,
        0, 2.6 + hash(s * 8.3) * 1.2, s,
      ], o);
    }
    this.live = true;
    this.mesh.visible = true;
  }

  update(dt: number): void {
    if (!this.live) return;
    let any = false;
    const d = this.d;
    const drag = Math.exp(-1.9 * dt);
    for (let i = 0; i < PIECES; i++) {
      const o = i * N;
      const life = d[o + 7]!;
      const t = (d[o + 6]! += dt);
      const on = life > 0 && t < life;
      if (on) {
        any = true;
        const seed = d[o + 8]!;
        d[o + 3]! *= drag;
        d[o + 5]! *= drag;
        // Thrown up hard, then paper-slow on the way down.
        d[o + 4] = Math.max(-1.25 - hash(seed) * 0.6, d[o + 4]! * drag - 6.5 * dt);
        const air = d[o + 1]! > 0.05;
        if (air) {
          d[o]! += (d[o + 3]! + Math.sin(t * 5 + seed) * 0.5) * dt;
          d[o + 1] = Math.max(0.03, d[o + 1]! + d[o + 4]! * dt);
          d[o + 2]! += (d[o + 5]! + Math.cos(t * 4.3 + seed * 2) * 0.35) * dt;
        }
        const spin = air ? t : 0;
        this.e.set(spin * (5 + hash(seed) * 6), seed + spin * 3, spin * (4 + hash(seed + 5) * 5));
        this.q.setFromEuler(this.e);
        this.s.setScalar(Math.min(1, t * 12, (life - t) * 3));
      } else this.s.setScalar(0);
      this.m.compose(this.p.set(d[o]!, d[o + 1]!, d[o + 2]!), this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.live = any;
    this.mesh.visible = any;
  }

  clear(): void {
    this.d.fill(0);
    this.live = false;
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

export class Ending {
  private readonly confetti = new Confetti();
  readonly mesh = this.confetti.mesh;
  readonly walks = new Map<string, Walk>();
  /** Middle of the celebration, for the camera and the confetti. */
  readonly at = { x: 0, z: 0 };
  /** 0..1: how far the light has turned warm after a win. */
  warm = 0;
  /** Extra height and light of the fire: leaps up, then stays a little higher. */
  flare = 0;
  /** How far the sled has slid on after passing the gate (tiles). */
  glide = 0;
  /** 0..1: how far a lost run has come to rest. */
  lost = 0;
  won = false;
  private t = 0;
  private fired = 0;

  /** The run was won just now. People without a walk cheer where they are. */
  begin(x: number, z: number): void {
    this.won = true;
    this.t = 0;
    this.fired = 0;
    this.at.x = x;
    this.at.z = z;
  }

  /** Once per frame after a win. `yaw` is where the viewer stands. */
  step(dt: number, yaw: number, motion: boolean, particles: boolean): void {
    this.t += dt;
    const t = this.t;
    this.warm = Math.min(1, this.warm + dt * 0.75);
    this.flare = !motion ? 0.25 : t < 0.3 ? 0 : t < 0.55 ? (t - 0.3) * 4 : 0.3 + 0.7 * Math.exp(-(t - 0.55) * 1.7);
    this.glide = motion ? 0.35 * (1 - Math.exp(-t * 4)) : 0;
    for (const w of this.walks.values()) w.step(dt);
    if (particles && motion) for (let b = BURSTS[this.fired]; b && t >= b.at; b = BURSTS[this.fired]) {
      this.fired++;
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);
      const side = b.from === 'left' ? -1 : b.from === 'right' ? 1 : 0;
      const { x, z } = this.at;
      if (side !== 0) this.confetti.throw(b.n, x + rx * side * 3.1 + Math.sin(yaw) * 2.6, 0.3, z + rz * side * 3.1 + Math.cos(yaw) * 2.6, 0.3, -rx * side * 3.4, -rz * side * 3.4 - 1, 8.4);
      else if (b.from === 'middle') this.confetti.throw(b.n, x + Math.sin(yaw) * 1.2, 1.2, z + Math.cos(yaw) * 1.2, 0.8, 0, 0, 6.5);
      else this.confetti.throw(b.n, x, 4.6, z, 7, 0, 0, 0.8);
    }
    if (dt > 0) this.confetti.update(dt);
  }

  /** Once per frame after a loss: how much of the time still passes, 1 falling to 0. */
  slow(dt: number, motion: boolean): number {
    this.lost = motion ? Math.min(1, this.lost + dt / 1.1) : 1;
    return 1 - this.lost * this.lost;
  }

  clear(): void {
    this.won = false;
    this.warm = this.flare = this.glide = this.lost = 0;
    this.walks.clear();
    this.confetti.clear();
  }

  dispose(): void {
    this.confetti.dispose();
  }
}
