// Feet must hold the ground at every speed, and the shovel must land when the snow breaks.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { LEVEL_1 } from '../../../src/content/level1';
import { DigRhythm, DigStroke, strokeAt, strokePose } from '../../../src/render3d/dig';
import { Figure, HERO_OUTFIT, SURVIVOR_OUTFITS } from '../../../src/render3d/figure';
import { Gait, HIP, KNEE, solveLeg } from '../../../src/render3d/gait';
import { createSim } from '../../../src/sim';
import { hashString } from '../../../src/sim/serialization';

const DT = 1 / 60;

/** Drive a whole figure and measure the soles of its boots in the world, as drawn. */
function walk(path: (t: number) => readonly [number, number, number], sec: number, from: number, hero = false): { slide: number; steps: number; lift: number; sunk: number } {
  const f = new Figure(hero ? HERO_OUTFIT : SURVIVOR_OUTFITS[0]!, hero);
  const sole = new THREE.Vector3();
  const parts = f as unknown as { gait: Gait; shinL: THREE.Object3D; shinR: THREE.Object3D };
  const was = [new THREE.Vector3(), new THREE.Vector3()];
  const down = [true, true];
  let slide = 0;
  let n = 0;
  let steps = 0;
  let lift = 0;
  let sunk = 0;
  for (let t = 0; t < sec; t += DT) {
    const [x, z, yaw] = path(t);
    f.root.position.set(x, 0, z);
    f.pose = 'run';
    f.face(Math.sin(yaw), Math.cos(yaw), DT);
    f.update(DT, 0, 0, true);
    f.root.updateMatrixWorld(true);
    [parts.shinL, parts.shinR].forEach((shin, i) => {
      shin.localToWorld(sole.set(0, -0.225, 0.04));
      const planted = parts.gait.feet[i]!.planted;
      if (t > from) {
        if (planted && down[i]) {
          slide += Math.hypot(sole.x - was[i]!.x, sole.z - was[i]!.z) / DT;
          n++;
        }
        if (planted && !down[i]) steps++;
        lift = Math.max(lift, sole.y);
        sunk = Math.min(sunk, sole.y);
      }
      down[i] = planted;
      was[i]!.copy(sole);
    });
  }
  f.dispose();
  return { slide: slide / n, steps: steps / (sec - from), lift, sunk };
}

describe('gait', () => {
  it.each([[0.9, 1.5, 3], [1.65, 2, 3.4], [3.3, 3, 4.2]])('holds the ground at %f tiles a second', (v, least, most) => {
    const r = walk((t) => [0, v * t, 0], 6, 1);
    expect(r.slide).toBeLessThan(0.1);
    expect(r.steps).toBeGreaterThan(least);
    expect(r.steps).toBeLessThan(most);
    expect(r.lift).toBeGreaterThan(v > 3 ? 0.2 : 0.1);
    expect(r.sunk).toBeGreaterThan(-0.03);
  });

  it('holds the ground through a tight bend and an about-turn', () => {
    const bend = walk((t) => [2 * Math.cos(t * 1.5), 2 * Math.sin(t * 1.5), -t * 1.5], 6, 1);
    expect(bend.slide).toBeLessThan(0.3);
    const back = walk((t) => (t < 2 ? [3 * t, 0, Math.PI / 2] : [12 - 3 * t, 0, -Math.PI / 2]), 3, 1, true);
    expect(back.slide).toBeLessThan(0.3);
  });

  it('comes to rest with both feet under the body', () => {
    const g = new Gait();
    let x = 0;
    for (let i = 0; i < 120; i++) g.update(DT, (x += i < 60 ? 0.055 : 0), 0, Math.PI / 2, 1.15, 0);
    for (const f of g.feet) {
      expect(f.planted).toBe(true);
      expect(Math.abs(f.z)).toBeLessThan(0.13);
    }
    const [a, b] = [g.feet[0].wx, g.feet[1].wx];
    for (let i = 0; i < 60; i++) g.update(DT, x, 0, Math.PI / 2, 1.15, 0);
    expect([g.feet[0].wx, g.feet[1].wx]).toEqual([a, b]);
  });

  it('jumps along with a teleport instead of stretching', () => {
    const g = new Gait();
    g.update(DT, 0, 0, 0, 1, 0);
    g.update(DT, 9, 4, 0, 1, 0);
    expect(Math.hypot(g.feet[0].x, g.feet[0].z)).toBeLessThan(0.2);
  });

  it('bends the leg so the sole meets the foot', () => {
    const p = solveLeg({ x: 0.1, y: 0.1, z: 0.12 }, 0.098, HIP, 0, 0, { hipZ: 0, side: 0, thigh: 0, knee: 0 });
    const z = p.hipZ - Math.sin(p.thigh) * KNEE - Math.sin(p.thigh + p.knee) * 0.225 + Math.cos(p.thigh + p.knee) * 0.04;
    expect(z).toBeCloseTo(0.12, 2);
    expect(p.knee).toBeGreaterThan(0);
  });
});

describe('shovel stroke', () => {
  it('comes down on breaking snow and foresees it', () => {
    const level = LEVEL_1;
    for (const shovel of [1, 2, 3]) {
      const sim = createSim({ level, balance: DEFAULT_BALANCE });
      const cp = sim.checkpoint();
      const raw = JSON.parse(cp.data) as { player: { shovelLevel: number } };
      raw.player.shovelLevel = shovel;
      const data = JSON.stringify(raw);
      sim.restore({ ...cp, data, hash: hashString(data) });
      expect(sim.snapshot().player.shovelLevel).toBe(shovel);
      const rhythm = new DigRhythm(level);
      const stroke = new DigStroke(rhythm);
      const dirs = [[0, -1], [1, 0], [0, 1], [-1, 0], [0.7, -0.7]] as const;
      let strikes = 0;
      let hits = 0;
      let gap = 9;
      let last = -9;
      for (let i = 0; i < 600; i++) {
        const [x, y] = dirs[Math.floor(i / 80) % dirs.length]!;
        sim.enqueue({ type: 'MOVE', x, y });
        const was = sim.snapshot().player.position;
        const s = sim.step();
        rhythm.step(s);
        stroke.aim(s, (s.player.position.x - was.x) * 20, (s.player.position.y - was.y) * 20);
        for (let k = 0; k < 3; k++) {
          const u = stroke.u;
          if (!stroke.update(DT, s.tick, s.tick + k / 3)) continue;
          strikes++;
          expect(u).toBeGreaterThan(0.9);
          if (s.events.some((e) => e.type === 'SnowDepthReduced')) hits++;
          gap = Math.min(gap, (s.tick - last) * 0.05);
          last = s.tick;
        }
      }
      expect(strikes).toBeGreaterThan(5);
      expect(hits / strikes).toBeGreaterThan(0.9);
      expect(gap).toBeGreaterThanOrEqual(0.45);
    }
  });

  it('drives the blade down to the ground in front, then lifts the snow and throws it off', () => {
    const p = strokePose();
    const tip = (u: number): number => {
      strokeAt(u, p);
      return p.y - Math.sin(p.pitch) * 0.65;
    };
    expect(tip(0)).toBeLessThan(0.1);
    expect(tip(0.8)).toBeGreaterThan(1.2);
    expect(tip(0.999)).toBeCloseTo(tip(0), 1);
    expect(strokeAt(0.4, p).load).toBeGreaterThan(0.9);
    expect(strokeAt(0.7, p).load).toBe(0);
  });
});
