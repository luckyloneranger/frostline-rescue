// The snow: a dense field of chunky pillars that part around the hero, sink as they are dug and fly
// out when a tile is cleared or a rope loop rips them up. One instanced mesh, refilled every frame
// with only the pillars near the camera, so the cost does not grow with the map.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LevelData } from '../contracts';
import { biomeSnowTint, type BiomeDef } from '../content/biomes';
import { clamp01, ease, hash, sculpt, wobble } from './kit';
import { snowMaterial } from './surfaces';

const STEP_X = 0.4;
const STEP_Z = 0.346;
const MARGIN = 9;
const FULL = 1.5;
/** Visible pillar height for snow depth 0..3 (tiles). */
const HEIGHT = [0, 0.48, 0.8, 1.12] as const;
const MAX_VISIBLE = 3200;
const FLY_SEC = 0.95;

const TOP = new THREE.Color(0xf6fbff);
const MID = new THREE.Color(0xa9d3f7);
const BASE = new THREE.Color(0x5b8fd6);

interface Pillar {
  readonly x: number;
  readonly z: number;
  /** Tile index, or -1 for scenery outside the playable tiles. */
  readonly tile: number;
  readonly jitter: number;
  readonly tint: number;
  /** Its own turn and girth, as the x and z of a unit step. */
  readonly ax: number;
  readonly az: number;
  h: number;
  target: number;
  shake: number;
}

interface Flying {
  readonly px: number;
  readonly pz: number;
  readonly h: number;
  readonly tint: number;
  delay: number;
  t: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spin: number;
  readonly axis: THREE.Vector3;
}

const ROUND = 0.2;
/** Silhouettes (radius, height) and sides: normal view, slow devices, and the shadow pass. */
const SHAPES: readonly { readonly sides: number; readonly outline: readonly (readonly [number, number])[] }[] = [
  { sides: 10, outline: [[0.2, 0], [ROUND * 1.05, FULL - 0.18], [ROUND * 0.93, FULL - 0.07], [ROUND * 0.55, FULL - 0.01], [0, FULL]] },
  { sides: 8, outline: [[0.2, 0], [ROUND * 1.02, FULL - 0.16], [ROUND * 0.8, FULL - 0.04], [0, FULL]] },
  { sides: 6, outline: [[0.2, 0], [ROUND, FULL - 0.1], [0, FULL]] },
];

/** All three shapes in one buffer; the draw range picks which one is drawn. */
function pillarGeometry(): { geometry: THREE.BufferGeometry; ranges: readonly { start: number; count: number }[] } {
  const parts = SHAPES.map((s, i) => {
    const g = new THREE.LatheGeometry(s.outline.map(([x, y]) => new THREE.Vector2(x, y)), s.sides);
    // Lumpy like a packed clod, not turned on a lathe. Each pillar is also turned its own way.
    return i > 0 ? g : sculpt(g, (p) => {
      const k = 0.86 + wobble(p.x * 9 + 3, p.y * 5, p.z * 9) * 0.3;
      p.x *= k;
      p.z *= k;
      if (p.y > FULL - 0.2) p.y += (wobble(p.x * 11 + 7, 2, p.z * 11) - 0.6) * 0.07;
    });
  });
  let start = 0;
  const ranges = parts.map((g) => {
    const count = g.index?.count ?? 0;
    start += count;
    return { start: start - count, count };
  });
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  const p = g.getAttribute('position');
  const col = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const down = FULL - p.getY(i);
    if (down < 0.16) c.lerpColors(TOP, MID, clamp01(down / 0.16) * 0.55);
    else c.lerpColors(MID, BASE, clamp01((down - 0.16) / 0.95));
    c.toArray(col, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return { geometry: g, ranges };
}

export interface SnowUpdate {
  readonly dt: number;
  readonly heroX: number;
  readonly heroZ: number;
  readonly centerX: number;
  readonly centerZ: number;
  /** Camera turn, and the half sizes of the ground area in view, for culling. */
  readonly yaw: number;
  readonly halfW: number;
  readonly far: number;
  readonly near: number;
  readonly highContrast: boolean;
}

export class Snowfield {
  readonly mesh: THREE.InstancedMesh;
  private readonly pillars: Pillar[] = [];
  private readonly byTile = new Map<number, Pillar[]>();
  private flying: Flying[] = [];
  private depth: number[] = [];
  /** When the closing rope reaches a spot (seconds): roped snow tears loose just then. */
  ropeDelay: ((x: number, z: number) => number) | null = null;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  private detailed = true;
  private readonly biome: BiomeDef;
  private readonly tintColor = new THREE.Color();
  /** Biome colour per tile and depth, worked out once. */
  private readonly tints = new Map<number, readonly [number, number, number]>();

  constructor(level: LevelData, biome: BiomeDef, isWater: (x: number, y: number) => boolean) {
    this.biome = biome;
    const mat = snowMaterial();
    const { geometry, ranges } = pillarGeometry();
    this.mesh = new THREE.InstancedMesh(geometry, mat, MAX_VISIBLE);
    // Shadows only need the outline, so they get the simplest shape.
    const use = (i: number): void => geometry.setDrawRange(ranges[i]!.start, ranges[i]!.count);
    this.mesh.onBeforeShadow = () => use(2);
    this.mesh.onBeforeRender = () => use(this.detailed ? 0 : 1);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_VISIBLE * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    let n = 0;
    for (let row = 0, z = -MARGIN; z < level.height + MARGIN; z += STEP_Z, row++) {
      for (let x = -MARGIN + (row % 2) * (STEP_X / 2); x < level.width + MARGIN; x += STEP_X) {
        n++;
        const jx = x + (hash(n) - 0.5) * 0.07;
        const jz = z + (hash(n + 0.37) - 0.5) * 0.07;
        const tx = Math.floor(jx);
        const ty = Math.floor(jz);
        const ch = level.collision[ty]?.[tx];
        let tile = -1;
        let scenery = 0;
        if (ch === '.') tile = ty * level.width + tx;
        else if (ch === undefined || ((tx === 0 || tx === level.width - 1 || ty === level.height - 1) && ch === '#')) {
          // The walls round the map are deep snow too. South of the camp it stays low so it never
          // stands between the camera and the hero.
          scenery = ty >= level.height - 1 ? 0.42 : 1.22;
          if (ty < 1 && ch === undefined) scenery = 0.7;
          // Open water carries on past the map edge, up to a far bank.
          if (ch === undefined && ty >= -6 && isWater(jx, jz)) continue;
        } else continue;
        const turn = hash(n + 0.53) * 6.28;
        const girth = 0.95 + hash(n + 0.91) * 0.16;
        const p: Pillar = { ax: Math.cos(turn) * girth, az: Math.sin(turn) * girth, x: jx, z: jz, tile, jitter: (hash(n + 0.71) - 0.5) * 0.2, tint: 0.9 + hash(n + 0.13) * 0.14, h: scenery, target: scenery, shake: 0 };
        if (scenery > 0) p.h = p.target = scenery + p.jitter;
        this.pillars.push(p);
        if (tile >= 0) {
          const list = this.byTile.get(tile);
          if (list) list.push(p);
          else this.byTile.set(tile, [p]);
        }
      }
    }
    // Nearest row first: snow in front hides the rows behind before they are painted.
    this.pillars.reverse();
  }

  private heightFor(p: Pillar, depth: number): number {
    return depth <= 0 ? 0 : (HEIGHT[depth] ?? HEIGHT[3]) + p.jitter;
  }

  /** Match the snapshot without effects (first frame, restart, restored checkpoint). */
  snap(snow: readonly number[]): void {
    this.flying = [];
    this.depth = [...snow];
    for (const p of this.pillars) if (p.tile >= 0) p.h = p.target = this.heightFor(p, snow[p.tile] ?? 0);
  }

  /** Apply depth changes. Tiles in `roped` are yanked toward the hero in a wave instead of shovelled aside. */
  sync(snow: readonly number[], roped: ReadonlySet<number>, heroX: number, heroZ: number, motion: boolean): void {
    for (let i = 0; i < snow.length; i++) {
      const d = snow[i] ?? 0;
      const old = this.depth[i] ?? 0;
      if (d === old) continue;
      this.depth[i] = d;
      for (const p of this.byTile.get(i) ?? []) {
        p.target = this.heightFor(p, d);
        if (d > old) continue; // drift: grows back in update()
        p.shake = 0.25;
        if (d === 0) {
          if (motion) this.launch(p, roped.has(i), heroX, heroZ);
          p.h = 0;
        }
      }
    }
  }

  private launch(p: Pillar, roped: boolean, heroX: number, heroZ: number): void {
    if (p.h < 0.05 || this.flying.length > 900) return;
    const dx = p.x - heroX;
    const dz = p.z - heroZ;
    const d = Math.max(0.15, Math.hypot(dx, dz));
    const k = hash(p.x * 13.7 + p.z * 7.3);
    const out = roped ? -(1.2 + d * 0.75) : 2.1 + k * 1.6;
    this.flying.push({
      px: p.x,
      pz: p.z,
      h: p.h,
      tint: p.tint,
      // Snow leaves in a wave that spreads out from the shovel, not one whole square at a time.
      delay: roped ? (this.ropeDelay?.(p.x, p.z) ?? d * 0.05) + k * 0.04 : Math.max(0, d - 0.45) * 0.16 + k * 0.05,
      t: 0,
      x: p.x,
      y: p.h - FULL / 2,
      z: p.z,
      vx: (dx / d) * out + (k - 0.5) * 1.2,
      vy: roped ? 5.6 + k * 3 : 2.9 + k * 1.7,
      vz: (dz / d) * out + (hash(k * 91) - 0.5) * 1.2,
      spin: (roped ? 7 : 5) * (0.6 + k),
      axis: new THREE.Vector3(dz / d, (k - 0.5) * 0.6, -dx / d).normalize(),
    });
  }

  update(u: SnowUpdate): void {
    const mats = this.mesh.instanceMatrix.array as Float32Array;
    const cols = (this.mesh.instanceColor as THREE.InstancedBufferAttribute).array as Float32Array;
    let n = 0;
    const tint = (v: number, depth: number, tile: number): void => {
      const k = u.highContrast ? v * (1.05 - depth * 0.16) : v;
      const b = this.biomeTint(tile, depth);
      cols[n * 3] = k * 0.985 * b[0];
      cols[n * 3 + 1] = k * b[1];
      cols[n * 3 + 2] = Math.min(1.08, k * 1.03) * b[2];
    };
    for (const f of this.flying) {
      if (n >= MAX_VISIBLE) break;
      f.delay -= u.dt;
      if (f.delay <= 0) {
        f.t += u.dt;
        f.vy -= 15 * u.dt;
        f.x += f.vx * u.dt;
        f.y += f.vy * u.dt;
        f.z += f.vz * u.dt;
      }
      const life = clamp01(f.t / FLY_SEC);
      const s = life < 0.45 ? 1 : 1 - (life - 0.45) / 0.55;
      this.q.setFromAxisAngle(f.axis, f.t * f.spin);
      // Spin about the middle of the visible part, not the buried foot.
      this.v.set(0, -FULL / 2, 0).applyQuaternion(this.q).multiplyScalar(s);
      this.v.set(this.v.x + f.x, this.v.y + f.y, this.v.z + f.z);
      this.m.compose(this.v, this.q, this.s.setScalar(Math.max(0.001, s)));
      this.m.toArray(mats, n * 16);
      tint(f.tint, 0, 0);
      n++;
    }
    if (this.flying.length > 0) this.flying = this.flying.filter((f) => f.t < FLY_SEC);

    const cy = Math.cos(u.yaw);
    const sy = Math.sin(u.yaw);
    for (const p of this.pillars) {
      if (p.h !== p.target) p.h = Math.abs(p.h - p.target) < 0.01 ? p.target : ease(p.h, p.target, p.target > p.h ? 3 : 5, u.dt);
      if (p.shake > 0) p.shake -= u.dt;
      if (p.h <= 0.02 || n >= MAX_VISIBLE) continue;
      const cx = p.x - u.centerX;
      const cz = p.z - u.centerZ;
      // Screen-aligned ground axes: `away` grows toward the top of the screen, where the view widens.
      const side = cx * cy - cz * sy;
      const away = -(cx * sy + cz * cy);
      if (away > u.far || away < -u.near || Math.abs(side) > u.halfW * (1 + Math.max(-0.2, away * 0.036)) + 1.2) continue;
      // Snow parts around the hero: pillars lean away and get trodden down underfoot.
      const dx = p.x - u.heroX;
      const dz = p.z - u.heroZ;
      const d = Math.hypot(dx, dz);
      let lx = 0;
      let lz = 0;
      let h = p.h;
      if (d < 1 && p.tile >= 0) {
        const k = 1 - d;
        const inv = 1 / Math.max(0.12, d);
        lx = dx * inv * k * 0.42;
        lz = dz * inv * k * 0.42;
        h *= clamp01(0.12 + (d - 0.18) / 0.42);
      }
      if (p.shake > 0) lx += Math.sin(p.shake * 44 + p.jitter * 60) * 0.18 * p.shake;
      const o = n * 16;
      mats[o] = p.ax; mats[o + 1] = 0; mats[o + 2] = -p.az; mats[o + 3] = 0;
      mats[o + 4] = lx; mats[o + 5] = 1; mats[o + 6] = lz; mats[o + 7] = 0;
      mats[o + 8] = p.az; mats[o + 9] = 0; mats[o + 10] = p.ax; mats[o + 11] = 0;
      mats[o + 12] = p.x - lx * (FULL - h); mats[o + 13] = h - FULL; mats[o + 14] = p.z - lz * (FULL - h); mats[o + 15] = 1;
      tint(p.tint, p.tile >= 0 ? (this.depth[p.tile] ?? 0) : 2, Math.max(0, p.tile));
      n++;
    }
    this.mesh.count = n;
    // Send only the pillars in use.
    for (const [a, size] of [[this.mesh.instanceMatrix, 16], [this.mesh.instanceColor as THREE.InstancedBufferAttribute, 3]] as const) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * size);
      a.needsUpdate = true;
    }
  }

  private biomeTint(tile: number, depth: number): readonly [number, number, number] {
    const key = tile * 4 + depth;
    let c = this.tints.get(key);
    if (!c) {
      this.tintColor.setHex(biomeSnowTint(this.biome, tile, depth));
      c = [this.tintColor.r, this.tintColor.g, this.tintColor.b];
      this.tints.set(key, c);
    }
    return c;
  }

  /** Simpler pillars for slow devices. */
  setDetail(on: boolean): void {
    this.detailed = on;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
