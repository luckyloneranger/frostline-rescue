// The snow: a dense field of chunky pillars that part around the hero, sink as they are dug, and lean,
// crumble and break into flying lumps when a tile is cleared or a rope loop rips them up. One instanced mesh, refilled every frame
// with only the pillars near the camera, so the cost does not grow with the map.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LevelData } from '../contracts';
import { biomeSnowTint, type BiomeDef } from '../content/biomes';
import { clamp01, ease, hash, sculpt, wobble } from './kit';
import { digThrow, lumpSizes, MAX_LUMPS, SnowLumps } from './snowlumps';
import { snowMaterial } from './surfaces';

const STEP_X = 0.4;
const STEP_Z = 0.346;
const MARGIN = 9;
const FULL = 1.5;
/** Visible pillar height for snow depth 0..3 (tiles). */
export const HEIGHT = [0, 0.48, 0.8, 1.12] as const;
const MAX_VISIBLE = 3200;
/** How long a pillar visibly gives way before it breaks. */
const CRUMBLE_SEC = 0.12;
/** How much of its height snow keeps once somebody has waded through it. */
const TRODDEN = 0.5;
const JOSTLE_SEC = 0.4;

/**
 * Seconds from a loop closing until this pillar bursts. `d` is its distance from the middle of the
 * loop, `reach` the farthest one's: the rope draws in, so the outside goes first.
 */
export function ropedLaunchDelay(d: number, reach: number, k: number): number {
  return CRUMBLE_SEC + (1 - d / Math.max(0.5, reach)) * 0.2 + k * 0.05;
}

/** Seconds until dug snow leaves: a wave that spreads out from the shovel, not one whole square at a time. */
function dugLaunchDelay(d: number, k: number): number {
  return 0.07 + Math.max(0, d - 0.45) * 0.12 + k * 0.05;
}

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
  /** Snow depth it is coloured for; kept until a breaking pillar is gone. */
  depth: number;
  /** How far it is pressed down now, and for good since somebody waded through (0..1). */
  press: number;
  trod: number;
  /** Time left of a wobble, and which way it was knocked. */
  shake: number;
  sx: number;
  sz: number;
  /** Time until it breaks, 0 when it is standing. Then which way it goes and what it breaks into. */
  breakIn: number;
  bx: number;
  bz: number;
  up: number;
  most: number;
  roped: boolean;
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
  readonly lumps: SnowLumps;
  private readonly pillars: Pillar[] = [];
  private readonly byTile = new Map<number, Pillar[]>();
  private depth: number[] = [];
  /** When the closing rope reaches a spot (seconds): roped snow tears loose just then. */
  ropeDelay: ((x: number, z: number) => number) | null = null;
  private readonly dir = { x: 0, z: 0 };
  /** Ground direction toward the camera. */
  private sin = 0;
  private cos = 1;

  private readonly width: number;
  private detailed = true;
  private readonly biome: BiomeDef;
  private readonly tintColor = new THREE.Color();
  /** Biome colour per tile and depth, worked out once. */
  private readonly tints = new Map<number, readonly [number, number, number]>();

  constructor(level: LevelData, biome: BiomeDef, isWater: (x: number, y: number) => boolean) {
    this.biome = biome;
    this.width = level.width;
    this.lumps = new SnowLumps({
      ground: (x, z) => this.surface(x, z),
      // The rope post, signposts and the fire.
      posts: [
        { x: level.camp.x, z: level.camp.y, r: 0.45 },
        ...(level.rope ? [{ x: level.rope.x, z: level.rope.y, r: 0.14 }] : []),
        ...level.entities.flatMap((e) => (e.kind === 'clue' && e.clue === 'signpost' ? [{ x: e.x, z: e.y, r: 0.08 }] : [])),
      ],
    });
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
        const p: Pillar = { ax: Math.cos(turn) * girth, az: Math.sin(turn) * girth, x: jx, z: jz, tile, jitter: (hash(n + 0.71) - 0.5) * 0.2, tint: 0.9 + hash(n + 0.13) * 0.14, h: scenery, target: scenery,
          depth: 2, press: 0, trod: 0, shake: 0, sx: 0, sz: 0, breakIn: 0, bx: 0, bz: 0, up: 0, most: 0, roped: false };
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

  /** Top of the standing snow, where lumps land. */
  private surface(x: number, z: number): number {
    if (x < 0 || z < 0 || x >= this.width) return 0;
    const d = this.depth[Math.floor(z) * this.width + Math.floor(x)] ?? 0;
    return d > 0 ? (HEIGHT[d] ?? HEIGHT[3]) - 0.08 : 0;
  }

  /** Match the snapshot without effects (first frame, restart, restored checkpoint). */
  snap(snow: readonly number[]): void {
    this.lumps.clear();
    this.depth = [...snow];
    for (const p of this.pillars) {
      p.breakIn = p.shake = p.press = p.trod = 0;
      if (p.tile < 0) continue;
      p.depth = snow[p.tile] ?? 0;
      p.h = p.target = this.heightFor(p, p.depth);
    }
  }

  /**
   * Apply depth changes. Snow in `roped` tiles is dragged in toward the middle of the loop and bursts
   * up; the rest is thrown where the shovel points (`faceX`, `faceZ`).
   */
  sync(snow: readonly number[], roped: ReadonlySet<number>, heroX: number, heroZ: number, faceX: number, faceZ: number, motion: boolean): void {
    let cx = 0;
    let cz = 0;
    let reach = 0;
    if (roped.size > 0) {
      for (const i of roped) {
        cx += (i % this.width) + 0.5;
        cz += Math.floor(i / this.width) + 0.5;
      }
      cx /= roped.size;
      cz /= roped.size;
      for (const i of roped) reach = Math.max(reach, Math.hypot((i % this.width) + 0.5 - cx, Math.floor(i / this.width) + 0.5 - cz));
      reach += 0.7;
    }
    // Share the pool out evenly, so a huge loop does not break richly on one side and vanish on the other.
    const most = roped.size > 12 ? Math.max(1, Math.floor(MAX_LUMPS / (roped.size * 7.3))) : 3;
    for (let i = 0; i < snow.length; i++) {
      const d = snow[i] ?? 0;
      const old = this.depth[i] ?? 0;
      if (d === old) continue;
      this.depth[i] = d;
      const rip = roped.has(i);
      for (const p of this.byTile.get(i) ?? []) {
        p.target = this.heightFor(p, d);
        if (d > old) {
          // Drift: fresh, untrodden snow grows back in update().
          p.breakIn = p.trod = 0;
          p.depth = d;
          continue;
        }
        if (!motion) {
          p.depth = d;
          if (d === 0) p.h = 0;
          continue;
        }
        if (d === 0) {
          if (p.h > 0.05) this.giveWay(p, rip, rip ? cx : heroX, rip ? cz : heroZ, reach, faceX, faceZ, most);
          else p.h = 0;
        } else {
          p.depth = d;
          this.shave(p, heroX, heroZ, faceX, faceZ);
        }
      }
      if (motion && d < old) this.jostle(i);
    }
  }

  /** Start a pillar leaning; it breaks up when `breakIn` runs out. */
  private giveWay(p: Pillar, roped: boolean, fromX: number, fromZ: number, reach: number, faceX: number, faceZ: number, most: number): void {
    const dx = p.x - fromX;
    const dz = p.z - fromZ;
    const d = Math.hypot(dx, dz);
    const k = hash(p.x * 13.7 + p.z * 7.3);
    p.roped = roped;
    p.most = most;
    if (roped) {
      // Farther snow is pulled harder, so it all gathers in a heap.
      p.breakIn = this.ropeDelay ? Math.max(CRUMBLE_SEC, this.ropeDelay(p.x, p.z) + k * 0.04) : ropedLaunchDelay(d, reach, k);
      p.bx = -dx * 0.95;
      p.bz = -dz * 0.95;
      p.up = 5 + k * 1.6;
    } else {
      p.breakIn = dugLaunchDelay(d, k);
      digThrow(dx, dz, faceX, faceZ, k, this.dir);
      p.bx = this.dir.x;
      p.bz = this.dir.z;
      p.up = this.lift(faceX, faceZ, k);
    }
  }

  /** Dug snow goes up less when it flies toward the camera, so it does not cover the hero. */
  private lift(faceX: number, faceZ: number, k: number): number {
    const near = (faceX * this.sin + faceZ * this.cos) / (Math.hypot(faceX, faceZ) || 1);
    return (3.7 + k * 1.3) * (1 - Math.max(0, near) * 0.35);
  }

  /** One layer dug off: the top breaks loose and the rest settles. */
  private shave(p: Pillar, heroX: number, heroZ: number, faceX: number, faceZ: number): void {
    const k = hash(p.x * 5.3 + p.z * 11.9);
    const top = p.h * (1 - p.press);
    if (top > 0.12 && k < 0.6) {
      digThrow(p.x - heroX, p.z - heroZ, faceX, faceZ, k / 0.6, this.dir);
      const c = this.biomeTint(p.tile, p.depth);
      this.lumps.add(p.x, top, p.z, 0.12 + k * 0.12, this.dir.x, this.lift(faceX, faceZ, k), this.dir.z, 0, c[0], c[1], c[2]);
      p.h = Math.max(p.target, p.h - 0.2);
    }
    this.knock(p, p.x - heroX, p.z - heroZ, 1);
  }

  private knock(p: Pillar, dx: number, dz: number, k: number): void {
    const d = Math.hypot(dx, dz) || 1;
    p.shake = JOSTLE_SEC;
    p.sx = (dx / d) * k;
    p.sz = (dz / d) * k;
  }

  /** Snow beside a tile that just went sways into the gap and back. */
  private jostle(tile: number): void {
    const x = (tile % this.width) + 0.5;
    const z = Math.floor(tile / this.width) + 0.5;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const t = tile + j * this.width + i;
      if ((i === 0 && j === 0) || !((this.depth[t] ?? 0) > 0)) continue;
      for (const p of this.byTile.get(t) ?? []) {
        const near = 1.15 - Math.hypot(p.x - x, p.z - z);
        if (near > 0) this.knock(p, x - p.x, z - p.z, 0.5 + near);
      }
    }
  }

  /** The pillar is gone; what was there of it flies off as solid lumps. */
  private shatter(p: Pillar, inView: boolean): void {
    const h = p.h * (1 - p.press);
    p.h = p.press = p.trod = p.shake = p.depth = 0;
    if (!inView) return;
    const c = this.biomeTint(p.tile, 0);
    let top = h;
    const d = p.roped ? Math.hypot(p.bx, p.bz) : 0;
    const sizes = lumpSizes(h, p.most);
    for (let i = 0; i < sizes.length; i++) {
      const r = sizes[i]!;
      const k = hash(p.x * 31.7 + p.z * 17.9 + i * 5.1);
      const j = hash(p.x * 9.1 + p.z * 43.3 + i * 3.7) - 0.5;
      // The cap goes highest and farthest, the lower lumps tumble after it.
      const s = 1 - i * 0.2;
      const heap = p.roped ? k * Math.max(0, 0.55 - d * 0.1) : 0;
      this.lumps.add(p.x + j * 0.12, Math.max(r, top - r), p.z + (k - 0.5) * 0.12, r, p.bx * s + j * 1.1, p.up * s, p.bz * s + (k - 0.5) * 1.1, heap, c[0] * p.tint, c[1] * p.tint, c[2] * p.tint);
      top -= r * 1.6;
    }
  }

  private inView(p: Pillar, u: SnowUpdate): boolean {
    const cx = p.x - u.centerX;
    const cz = p.z - u.centerZ;
    // Screen-aligned ground axes: `away` grows toward the top of the screen, where the view widens.
    const side = cx * this.cos - cz * this.sin;
    const away = -(cx * this.sin + cz * this.cos);
    return away <= u.far && away >= -u.near && Math.abs(side) <= u.halfW * (1 + Math.max(-0.2, away * 0.036)) + 1.2;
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
    this.cos = Math.cos(u.yaw);
    this.sin = Math.sin(u.yaw);
    for (const p of this.pillars) {
      if (p.breakIn > 0) {
        p.breakIn -= u.dt;
        if (p.breakIn <= 0) this.shatter(p, this.inView(p, u));
      } else if (p.h !== p.target) p.h = Math.abs(p.h - p.target) < 0.01 ? p.target : ease(p.h, p.target, p.target > p.h ? 3 : 7, u.dt);
      if (p.shake > 0) p.shake -= u.dt;
      if (p.h <= 0.02 || n >= MAX_VISIBLE || !this.inView(p, u)) continue;
      // Snow parts around the hero: pillars lean away and get trodden down underfoot.
      const dx = p.x - u.heroX;
      const dz = p.z - u.heroZ;
      const d2 = dx * dx + dz * dz;
      let lx = 0;
      let lz = 0;
      let want = p.trod;
      if (d2 < 1 && p.tile >= 0) {
        const d = Math.sqrt(d2);
        const k = 1 - d;
        const inv = 1 / Math.max(0.12, d);
        lx = dx * inv * k * 0.42;
        lz = dz * inv * k * 0.42;
        const flat = 1 - clamp01(0.12 + (d - 0.18) / 0.42);
        if (flat > want) want = flat;
        // Waded through once, it stays packed down instead of springing up behind the hero.
        if (u.dt > 0 && flat > p.trod) p.trod = Math.min(1 - TRODDEN, flat);
      }
      if (p.press !== want) p.press = Math.abs(p.press - want) < 0.004 ? want : ease(p.press, want, want > p.press ? 26 : 5, u.dt);
      let h = p.h * (1 - p.press);
      if (p.shake > 0) {
        // One heavy sway that dies away, not a rattle.
        const k = p.shake / JOSTLE_SEC;
        const a = Math.sin((1 - k) * 9.5 + p.jitter) * k * k * 0.3;
        lx += p.sx * a;
        lz += p.sz * a;
      }
      let fat = 1;
      let x = p.x;
      let z = p.z;
      if (p.breakIn > 0 && p.breakIn < CRUMBLE_SEC) {
        // Gives way: tips over, bulges and slumps just before it breaks up.
        const k = 1 - p.breakIn / CRUMBLE_SEC;
        const inv = (k * k) / (Math.hypot(p.bx, p.bz) || 1);
        // The rope catches the foot and drags it in, a shovel pushes the top over.
        const lean = p.roped ? -0.35 : 0.55;
        lx += p.bx * inv * lean;
        lz += p.bz * inv * lean;
        if (p.roped) {
          x += p.bx * inv * 0.3;
          z += p.bz * inv * 0.3;
        }
        h *= 1 - k * k * 0.18;
        fat = 1 + k * 0.14;
      }
      const o = n * 16;
      mats[o] = p.ax * fat; mats[o + 1] = 0; mats[o + 2] = -p.az * fat; mats[o + 3] = 0;
      mats[o + 4] = lx; mats[o + 5] = 1; mats[o + 6] = lz; mats[o + 7] = 0;
      mats[o + 8] = p.az * fat; mats[o + 9] = 0; mats[o + 10] = p.ax * fat; mats[o + 11] = 0;
      mats[o + 12] = x - lx * (FULL - h); mats[o + 13] = h - FULL; mats[o + 14] = z - lz * (FULL - h); mats[o + 15] = 1;
      tint(p.tint, p.depth, Math.max(0, p.tile));
      n++;
    }
    this.mesh.count = n;
    this.lumps.update(u.dt, u.heroX, u.heroZ);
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
    this.lumps.setDetail(on);
  }

  dispose(): void {
    this.lumps.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
