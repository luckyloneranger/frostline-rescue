// Dug and roped snow: how it breaks up, where it goes, and that every lump lands before it goes away.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { biomeForLevel } from '../../../src/content/biomes';
import { LEVEL_1 } from '../../../src/data/level1';
import { ropedLaunchDelay, Snowfield } from '../../../src/render3d/snowfield';
import { digThrow, lumpSizes, MAX_LUMPS, SnowLumps } from '../../../src/render3d/snowlumps';

const W = LEVEL_1.width;
const FULL = Array.from({ length: W * LEVEL_1.height }, (_, i) => (LEVEL_1.collision[Math.floor(i / W)]![i % W] === '.' ? 3 : 0));
const X = W / 2;
const Z = LEVEL_1.height / 2;
const view = { dt: 1 / 60, heroX: X, heroZ: Z + 5, centerX: X, centerZ: Z, yaw: 0.3, halfW: 8, far: 9, near: 7, highContrast: false };
const NONE = new Set<number>();

/** The open tiles nearest the middle of the map. */
function patch(n: number): Set<number> {
  const d = (i: number): number => Math.hypot((i % W) + 0.5 - X, Math.floor(i / W) + 0.5 - Z);
  return new Set(FULL.map((s, i) => [s, i] as const).filter(([s]) => s > 0).map(([, i]) => i).sort((a, b) => d(a) - d(b)).slice(0, n));
}

function field(): Snowfield {
  const f = new Snowfield(LEVEL_1, biomeForLevel(LEVEL_1), () => false);
  f.snap(FULL);
  f.update(view);
  return f;
}

/** Clear tiles and return how many lumps are alive in each frame. */
function clear(f: Snowfield, tiles: Set<number>, roped: boolean, motion: boolean, frames: number): number[] {
  const cut = FULL.map((d, i) => (tiles.has(i) ? 0 : d));
  return Array.from({ length: frames }, (_, i) => {
    f.sync(cut, i === 0 && roped ? tiles : NONE, X, Z + 5, 0, -1, motion);
    f.update(view);
    return f.lumps.count;
  });
}

describe('how snow breaks up', () => {
  it('gives more snow from deeper pillars and none from scraps', () => {
    const volume = (h: number): number => lumpSizes(h).reduce((a, r) => a + r ** 3, 0);
    expect(lumpSizes(0.05)).toHaveLength(0);
    expect(volume(0.48)).toBeGreaterThan(volume(0.2));
    expect(volume(0.8)).toBeGreaterThan(volume(0.48));
    expect(volume(1.12)).toBeGreaterThan(volume(0.8));
    expect(lumpSizes(1.12, 1)).toHaveLength(1);
  });

  it('throws dug snow forward and to its own side, never back at the hero', () => {
    const out = { x: 0, z: 0 };
    for (let a = 0; a < 6.28; a += 0.7) for (const side of [-0.6, 0.6]) for (const k of [0, 0.4, 0.99]) {
      const fx = Math.sin(a);
      const fz = Math.cos(a);
      digThrow(fx * 0.8 - fz * side, fz * 0.8 + fx * side, fx, fz, k, out);
      expect(out.x * fx + out.z * fz).toBeGreaterThan(0.3);
      expect((out.x * -fz + out.z * fx) * side).toBeGreaterThan(0.5);
    }
  });

  it('lets the outside of a loop go first', () => {
    expect(ropedLaunchDelay(3, 3, 0.5)).toBeLessThan(ropedLaunchDelay(0, 3, 0.5));
    expect(ropedLaunchDelay(0, 3, 1)).toBeLessThan(0.45);
  });
});

describe('flying lumps', () => {
  it('fall, lie on the ground and only then sink away', () => {
    const l = new SnowLumps({ ground: () => 0.4, posts: [] });
    let landed = 0;
    l.onLand = (_x, y) => {
      landed++;
      expect(y).toBeCloseTo(0.4);
    };
    l.add(0, 1, 0, 0.2, 1, 4, 0, 0, 1, 1, 1);
    const m = new THREE.Matrix4();
    const size = new THREE.Vector3();
    const heights: number[] = [];
    for (let i = 0; i < 240 && (l.count > 0 || i === 0); i++) {
      l.update(1 / 60, 9, 9);
      if (l.count === 0) break;
      l.mesh.getMatrixAt(0, m);
      size.setFromMatrixScale(m);
      // Never fades: it only goes flat a little.
      expect(size.x).toBeGreaterThan(0.1);
      heights.push(m.elements[13]!);
    }
    expect(landed).toBe(1);
    expect(l.count).toBe(0);
    expect(Math.max(...heights)).toBeGreaterThan(1.3);
    expect(heights.at(-1)!).toBeLessThan(0.4 - 0.15);
  });

  it('slides round posts and the hero', () => {
    const l = new SnowLumps({ ground: () => 0, posts: [{ x: 1, z: 0, r: 0.1 }] });
    l.add(0, 0.8, 0.02, 0.15, 3, 3, 0, 0, 1, 1, 1);
    l.add(0, 0.8, 3.02, 0.15, 3, 3, 0, 0, 1, 1, 1);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 40; i++) {
      l.update(1 / 60, 1, 3);
      for (const [n, z, r] of [[0, 0, 0.1], [1, 3, 0.36]] as const) {
        l.mesh.getMatrixAt(n, m);
        expect(Math.hypot(m.elements[12]! - 1, m.elements[14]! - z)).toBeGreaterThan(r + 0.1);
      }
    }
  });

  it('stays inside its pool for the largest loop and is all gone soon after', () => {
    const f = field();
    const n = clear(f, patch(60), true, true, 180);
    expect(Math.max(...n)).toBeGreaterThan(200);
    expect(Math.max(...n)).toBeLessThanOrEqual(MAX_LUMPS);
    expect(n.at(-1)).toBe(0);
    expect(f.lumps.mesh.visible).toBe(false);
    f.dispose();
  });

  it('throws nothing with reduced motion, and the snow is gone at once', () => {
    const f = field();
    const before = f.mesh.count;
    expect(clear(f, patch(9), false, false, 3)).toEqual([0, 0, 0]);
    expect(f.mesh.count).toBeLessThan(before - 50);
    f.dispose();
  });

  it('keeps a snapshot restore clean', () => {
    const f = field();
    clear(f, patch(12), true, true, 25);
    expect(f.lumps.count).toBeGreaterThan(0);
    f.snap(FULL);
    f.update(view);
    expect(f.lumps.count).toBe(0);
    f.dispose();
  });
});
