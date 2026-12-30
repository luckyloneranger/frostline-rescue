// Broken-off snow: solid lumps that are thrown up, tumble, thud down, lie for a moment and then sink
// into whatever they landed on. A fixed pool in one instanced mesh, so nothing is created while playing.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp01, hash, rock, wobble } from './kit';
import { snowMaterial } from './surfaces';

/** Most lumps alive at once. A huge loop breaks about 300 pillars. */
export const MAX_LUMPS = 640;
/** Heavier than real, so packed snow reads as weight and not as feathers. */
const GRAVITY = 19;
const SINK_SEC = 0.5;
const SQUASH_SEC = 0.16;

const WHITE = new THREE.Color(0xffffff);
const SHADE = new THREE.Color(0xbfdcf8);

const enum Phase { Fly, Rest, Sink }

interface Lump {
  phase: Phase;
  t: number;
  /** How long it lies still before it sinks. */
  rest: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Size, and its own stretch along x and z. */
  r: number; wide: number; deep: number;
  /** Tumble axis (unit), angle and speed. */
  ax: number; ay: number; az: number;
  angle: number; spin: number;
  squash: number;
  /** Top of what it lies on, and how high it lies in a heap. */
  floor: number; heap: number;
  bounced: boolean;
  /** Where its matrix was last written, -1 while it moves: lying still costs nothing. */
  slot: number;
  cr: number; cg: number; cb: number;
}

/** Something thin and tall that lumps may not pass through. */
export interface Post {
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

export interface LumpWorld {
  /** Height of the surface lumps land on. */
  ground(x: number, z: number): number;
  readonly posts: readonly Post[];
}

/**
 * How a pillar of this visible height breaks up, top piece first: deeper snow gives more and bigger
 * lumps. `most` limits the pieces when a great many pillars break at once.
 */
export function lumpSizes(height: number, most = 3): readonly number[] {
  if (height < 0.12) return [];
  const all = height < 0.34 ? [0.12] : height < 0.62 ? [0.18, 0.13] : height < 0.95 ? [0.21, 0.17] : [0.22, 0.19, 0.16];
  return all.slice(0, Math.max(0, most));
}

/** The dug throw: ahead of the hero and out to the side this snow is on, never back over the body. */
export function digThrow(dx: number, dz: number, fx: number, fz: number, k: number, out: { x: number; z: number }): void {
  const f = Math.hypot(fx, fz) || 1;
  const ux = fx / f;
  const uz = fz / f;
  const off = dx * -uz + dz * ux;
  const side = Math.abs(off) > 0.12 ? Math.sign(off) : k < 0.5 ? -1 : 1;
  const wide = 1.5 + k * 1.5;
  const ahead = 1.5 - Math.min(1, Math.abs(off)) * 0.7 + ((k * 7) % 1) * 0.8;
  out.x = ux * ahead - uz * side * wide;
  out.z = uz * ahead + ux * side * wide;
}

/** Lumpy and closed all round. One simple shape for shadows and slow devices behind it. */
function lumpGeometry(): { geometry: THREE.BufferGeometry; near: number; all: number } {
  const parts = [rock(1.14, 1, 4, 0.3), rock(1.12, 0, 4, 0.12)];
  const near = parts[0]!.index!.count;
  const all = near + parts[1]!.index!.count;
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  const p = g.getAttribute('position');
  const col = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    // White crust with a bluer broken face on one side.
    const k = clamp01(0.42 - p.getY(i) * 0.7 + (wobble(p.getX(i) * 2, 5, p.getZ(i) * 2) - 0.5) * 0.7);
    c.lerpColors(WHITE, SHADE, k * 0.6).toArray(col, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return { geometry: g, near, all };
}

export class SnowLumps {
  readonly mesh: THREE.InstancedMesh;
  /** Called where a lump hits the ground, for a puff. */
  onLand: ((x: number, y: number, z: number, r: number) => void) | null = null;
  private readonly pool: Lump[] = [];
  private live = 0;
  private seed = 1;
  private detailed = true;

  constructor(private readonly world: LumpWorld) {
    const { geometry, near, all } = lumpGeometry();
    this.mesh = new THREE.InstancedMesh(geometry, snowMaterial(), MAX_LUMPS);
    this.mesh.onBeforeShadow = () => geometry.setDrawRange(near, all - near);
    this.mesh.onBeforeRender = () => (this.detailed ? geometry.setDrawRange(0, near) : geometry.setDrawRange(near, all - near));
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_LUMPS * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
    this.mesh.visible = false;
    for (let i = 0; i < MAX_LUMPS; i++) this.pool.push({
      phase: Phase.Fly, t: 0, rest: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0, wide: 1, deep: 1,
      ax: 1, ay: 0, az: 0, angle: 0, spin: 0, squash: 0, floor: 0, heap: 0, bounced: false, slot: -1, cr: 1, cg: 1, cb: 1,
    });
  }

  get count(): number {
    return this.live;
  }

  /** Room left in the pool. */
  get room(): number {
    return MAX_LUMPS - this.live;
  }

  private rnd(): number {
    return hash(this.seed++ % 9973);
  }

  /** Break one lump off. `heap` lets lumps that gather in one place lie on each other. */
  add(x: number, y: number, z: number, r: number, vx: number, vy: number, vz: number, heap: number, cr: number, cg: number, cb: number): void {
    if (this.live >= MAX_LUMPS) return;
    const l = this.pool[this.live++]!;
    l.phase = Phase.Fly;
    l.t = 0;
    l.rest = 0.22 + this.rnd() * 0.4;
    l.x = x; l.y = y; l.z = z;
    l.vx = vx; l.vy = vy; l.vz = vz;
    l.r = r * (0.88 + this.rnd() * 0.24);
    l.wide = 0.9 + this.rnd() * 0.3;
    l.deep = 0.85 + this.rnd() * 0.25;
    // Rolls the way it flies.
    const v = Math.hypot(vx, vz) || 1;
    const lean = (this.rnd() - 0.5) * 1.2;
    const n = Math.hypot(1, lean);
    l.ax = vz / v / n; l.ay = lean / n; l.az = -vx / v / n;
    l.angle = this.rnd() * 6.28;
    l.spin = (3 + this.rnd() * 5) * Math.min(1, 0.16 / r);
    l.squash = 0;
    l.floor = 0;
    l.heap = heap;
    l.bounced = false;
    l.slot = -1;
    l.cr = cr; l.cg = cg; l.cb = cb;
  }

  update(dt: number, heroX: number, heroZ: number): void {
    const mats = this.mesh.instanceMatrix.array as Float32Array;
    const cols = (this.mesh.instanceColor as THREE.InstancedBufferAttribute).array as Float32Array;
    for (let i = 0; i < this.live; i++) {
      const l = this.pool[i]!;
      if (dt > 0) this.step(l, dt, heroX, heroZ);
      if (l.phase === Phase.Sink && l.t >= SINK_SEC) {
        // The last one takes its place.
        this.live--;
        this.pool[i] = this.pool[this.live]!;
        this.pool[this.live] = l;
        i--;
        continue;
      }
      if (l.slot === i) continue;
      this.write(l, mats, cols, i);
      l.slot = l.phase === Phase.Rest && l.squash === 0 ? i : -1;
    }
    const n = this.live;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n === 0) return;
    const colors = this.mesh.instanceColor as THREE.InstancedBufferAttribute;
    this.mesh.instanceMatrix.clearUpdateRanges();
    this.mesh.instanceMatrix.addUpdateRange(0, n * 16);
    this.mesh.instanceMatrix.needsUpdate = true;
    colors.clearUpdateRanges();
    colors.addUpdateRange(0, n * 3);
    colors.needsUpdate = true;
  }

  private step(l: Lump, dt: number, heroX: number, heroZ: number): void {
    l.t += dt;
    l.squash = Math.max(0, l.squash - dt / SQUASH_SEC);
    if (l.phase !== Phase.Fly) {
      // The snow it lay on was dug away: fall again.
      if (l.phase === Phase.Rest && this.world.ground(l.x, l.z) < l.floor - 0.1) {
        l.phase = Phase.Fly;
        l.vx = l.vy = l.vz = 0;
        l.slot = -1;
      } else if (l.phase === Phase.Rest && l.t >= l.rest) {
        l.phase = Phase.Sink;
        l.t = 0;
        l.slot = -1;
      }
      return;
    }
    l.vy -= GRAVITY * dt;
    l.y += l.vy * dt;
    l.angle += l.spin * dt;
    const nx = l.x + l.vx * dt;
    const nz = l.z + l.vz * dt;
    let floor = this.world.ground(nx, nz);
    if (floor > l.y + 0.3 && floor > this.world.ground(l.x, l.z) + 0.05) {
      // Hit the side of a bank: drop down in front of it instead of going through.
      l.vx *= -0.2;
      l.vz *= -0.2;
      floor = this.world.ground(l.x, l.z);
    } else {
      l.x = nx;
      l.z = nz;
    }
    this.keepOut(l, heroX, heroZ, 0.36, 1.3);
    for (const p of this.world.posts) this.keepOut(l, p.x, p.z, p.r, 1.6);
    const low = floor + l.heap + l.r * 0.62;
    if (l.y > low || l.vy > 0) return;
    l.y = low;
    l.squash = 1;
    if (!l.bounced) {
      l.bounced = true;
      if (this.onLand) this.onLand(l.x, floor + l.heap, l.z, l.r);
      if (l.vy < -3) {
        l.vy *= -0.2;
        l.vx *= 0.4;
        l.vz *= 0.4;
        l.spin *= 0.5;
        return;
      }
    }
    l.phase = Phase.Rest;
    l.t = 0;
    l.floor = floor;
  }

  /** Push a lump out of an upright cylinder, so it slides past a body or a post. */
  private keepOut(l: Lump, x: number, z: number, radius: number, top: number): void {
    const dx = l.x - x;
    const dz = l.z - z;
    const r = radius + l.r;
    const d2 = dx * dx + dz * dz;
    if (l.y > top || d2 >= r * r) return;
    const d = Math.sqrt(d2) || 0.01;
    l.x = x + (dx / d) * r;
    l.z = z + (dz / d) * r;
    const into = (l.vx * dx + l.vz * dz) / d;
    if (into < 0) {
      l.vx -= (into * dx) / d;
      l.vz -= (into * dz) / d;
    }
  }

  private write(l: Lump, m: Float32Array, col: Float32Array, i: number): void {
    const sink = l.phase === Phase.Sink ? clamp01(l.t / SINK_SEC) : 0;
    const down = sink * sink;
    // Flattens on landing and as it settles in, always along the world's up.
    const q = Math.sin(l.squash * Math.PI) * 0.26 + down * 0.3;
    const sy = 1 - q;
    const sw = 1 + q * 0.45;
    const c = Math.cos(l.angle);
    const s = Math.sin(l.angle);
    const t = 1 - c;
    const { ax: x, ay: y, az: z } = l;
    const a = l.r * l.wide;
    const b = l.r;
    const d = l.r * l.deep;
    const o = i * 16;
    m[o] = (t * x * x + c) * a * sw; m[o + 1] = (t * x * y + s * z) * a * sy; m[o + 2] = (t * x * z - s * y) * a * sw; m[o + 3] = 0;
    m[o + 4] = (t * x * y - s * z) * b * sw; m[o + 5] = (t * y * y + c) * b * sy; m[o + 6] = (t * y * z + s * x) * b * sw; m[o + 7] = 0;
    m[o + 8] = (t * x * z + s * y) * d * sw; m[o + 9] = (t * y * z - s * x) * d * sy; m[o + 10] = (t * z * z + c) * d * sw; m[o + 11] = 0;
    m[o + 12] = l.x; m[o + 13] = l.y - down * (l.r * 1.9 + l.heap); m[o + 14] = l.z; m[o + 15] = 1;
    col[i * 3] = l.cr; col[i * 3 + 1] = l.cg; col[i * 3 + 2] = l.cb;
  }

  clear(): void {
    this.live = 0;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  setDetail(on: boolean): void {
    this.detailed = on;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
