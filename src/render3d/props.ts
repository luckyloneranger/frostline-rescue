// Original buildings, trees and supplies, generated in code.
import * as THREE from 'three';
import type { BuildingType, ResourceType } from '../contracts';
import { ball, box, cyl, GLOW_MATERIAL, hash, Kit, ring, rock } from './kit';

const WOOD = 0xa9683a;
const WOOD_DARK = 0x74442a;
const WOOD_CUT = 0xf0c58a;
const STONE = 0x8a93a8;
const SNOW = 0xf4faff;
const IRON = 0x39425a;
const COPPER = 0xd98245;
const GLOW = 0xffc247;

/** One carried or stored unit. */
export function supplyGeometry(r: ResourceType): THREE.BufferGeometry {
  switch (r) {
    case 'wood':
      return new Kit()
        .add(cyl(0.075, 0.075, 0.5, 9), WOOD, [0, 0, 0], [0, 0, Math.PI / 2])
        .add(cyl(0.062, 0.062, 0.512, 9), WOOD_CUT, [0, 0, 0], [0, 0, Math.PI / 2], 1, 0)
        .geometry();
    case 'coal':
      return new Kit()
        .add(rock(0.12), 0x363c4c, [-0.1, 0, 0], [0.4, 0.2, 0])
        .add(rock(0.13), 0x2a2f3d, [0.09, 0.01, 0.03], [1, 0.4, 0.7])
        .add(rock(0.075), 0x59627a, [0, 0.05, -0.09], [0.2, 1, 0])
        .geometry();
    case 'food':
      return new Kit()
        .add(box(0.36, 0.17, 0.26), 0xd9a15c)
        .add(box(0.38, 0.035, 0.28), WOOD_DARK, [0, -0.06, 0])
        .add(ball(0.075, 9, 7), 0xf2553d, [-0.09, 0.09, 0.03])
        .add(ball(0.075, 9, 7), 0x7cc84a, [0.07, 0.09, -0.04])
        .add(ball(0.065, 9, 7), 0xffc247, [0.06, 0.09, 0.08])
        .geometry();
    case 'scrap':
      return new Kit()
        .add(cyl(0.13, 0.13, 0.07, 8), 0x9fb3c8, [-0.07, 0, 0], [0.2, 0, 0.1])
        .add(cyl(0.05, 0.05, 0.1, 8), IRON, [-0.07, 0.01, 0], [0.2, 0, 0.1])
        .add(box(0.3, 0.05, 0.1), COPPER, [0.08, 0.02, 0.05], [0, 0.6, 0.15])
        .geometry();
  }
}

/** Open crate where the stoker fetches coal. */
export function coalBin(): THREE.Mesh {
  const k = new Kit().add(box(0.66, 0.05, 0.56), WOOD_DARK, [0, 0.03, 0]);
  for (const s of [-1, 1]) {
    k.add(box(0.06, 0.24, 0.56), WOOD, [s * 0.32, 0.13, 0]).add(box(0.66, 0.24, 0.06), 0xb87643, [0, 0.13, s * 0.27]);
    for (const t of [-1, 1]) k.add(box(0.08, 0.32, 0.08), WOOD_DARK, [s * 0.32, 0.16, t * 0.27]);
  }
  return k.mesh();
}

/** Vertical spacing of units in a carried stack. */
export const STACK_STEP: Readonly<Record<ResourceType, number>> = { wood: 0.135, coal: 0.17, food: 0.19, scrap: 0.13 };

function logWall(k: Kit, w: number, h: number, z: number, x: number, turn: boolean): void {
  const n = Math.round(h / 0.15);
  for (let i = 0; i < n; i++) {
    k.add(cyl(0.08, 0.08, w, 7), i % 2 ? WOOD : 0xb87643, [x, 0.08 + i * 0.15, z], turn ? [Math.PI / 2, 0, 0] : [0, 0, Math.PI / 2]);
  }
}

/** Snow-capped gable roof over a log hut. */
function hut(w: number, d: number, h: number, roof: number): Kit {
  const k = new Kit();
  logWall(k, w, h, d / 2, 0, false);
  logWall(k, w, h, -d / 2, 0, false);
  logWall(k, d, h, 0, w / 2, true);
  logWall(k, d, h, 0, -w / 2, true);
  const slope = 0.72;
  const len = w * 0.78;
  for (const s of [-1, 1]) {
    k.add(box(len, 0.09, d + 0.5), roof, [s * w * 0.27, h + w * 0.24, 0], [0, 0, -s * slope]);
    k.add(box(len * 0.86, 0.12, d + 0.42), SNOW, [s * w * 0.245, h + w * 0.24 + 0.09, 0], [0, 0, -s * slope], 1, 0.08);
  }
  // Gable ends.
  k.add(new THREE.CylinderGeometry(w * 0.52, w * 0.52, d * 0.98, 3), WOOD_DARK, [0, h + w * 0.1, 0], [-Math.PI / 2, 0, 0], [1, 1, 0.7]);
  return k;
}

export function building(type: BuildingType, level: number): THREE.Group {
  const g = new THREE.Group();
  const glow = new Kit();
  switch (type) {
    case 'furnace': {
      // A squat riveted boiler on a stone hearth, copper bands, tall offset stack.
      const s = 1 + (level - 1) * 0.16;
      const k = new Kit()
        .add(cyl(0.98, 1.1, 0.2, 14), STONE, [0, 0.1, 0])
        .add(cyl(0.86, 0.95, 0.14, 14), 0xa6aec0, [0, 0.27, 0])
        .add(cyl(0.6, 0.74, 1.15, 16), IRON, [0, 0.9, 0])
        .add(ball(0.6, 16, 9), 0x444f69, [0, 1.47, 0], [0, 0, 0], [1, 0.62, 1])
        .add(ring(0.735, 0.055, 22), COPPER, [0, 0.52, 0], [Math.PI / 2, 0, 0])
        .add(ring(0.635, 0.05, 22), COPPER, [0, 1.42, 0], [Math.PI / 2, 0, 0])
        .add(cyl(0.2, 0.25, 1.35, 12), 0x444f69, [0.12, 2.25, -0.12])
        .add(ring(0.225, 0.05, 14), COPPER, [0.12, 2.2, -0.12], [Math.PI / 2, 0, 0])
        .add(cyl(0.33, 0.21, 0.24, 12), COPPER, [0.12, 2.98, -0.12])
        .add(box(0.72, 0.68, 0.16), 0x3a4356, [0, 0.8, 0.64])
        .add(box(0.86, 0.1, 0.24), COPPER, [0, 1.18, 0.68]);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        k.add(ball(0.042, 6, 5), 0xffd9a8, [Math.cos(a) * 0.68, 1.0, Math.sin(a) * 0.68]);
      }
      for (const a of [0.9, 2.25, -0.9, -2.25]) {
        k.add(cyl(0.07, 0.07, 0.85, 8), COPPER, [Math.sin(a) * 0.98, 0.52, Math.cos(a) * 0.98], [Math.cos(a) * 0.5, 0, -Math.sin(a) * 0.5]);
      }
      g.add(k.mesh());
      glow
        .add(box(0.52, 0.48, 0.06), 0xff7a1f, [0, 0.8, 0.71], [0, 0, 0], 1, 0)
        .add(box(0.34, 0.28, 0.07), 0xffe27a, [0, 0.74, 0.72], [0, 0, 0], 1, 0)
        .add(cyl(0.26, 0.26, 0.05, 12), 0xff9a2e, [0.12, 3.1, -0.12], [0, 0, 0], 1, 0);
      for (let i = -1; i <= 1; i++) glow.add(box(0.035, 0.5, 0.09), 0x4a2a20, [i * 0.14, 0.8, 0.73], [0, 0, 0], 1, 0);
      g.scale.setScalar(0.86 * s);
      break;
    }
    case 'workshop': {
      const k = hut(1.55, 1.25, 0.95, 0x2f7f86);
      k.add(box(0.5, 0.72, 0.08), WOOD_DARK, [0.3, 0.38, 0.7])
        .add(cyl(0.34, 0.34, 0.05, 18), 0xc7d4e2, [-0.42, 0.62, 0.78], [Math.PI / 2, 0, 0])
        .add(cyl(0.07, 0.07, 0.09, 8), COPPER, [-0.42, 0.62, 0.8], [Math.PI / 2, 0, 0])
        .add(cyl(0.12, 0.14, 0.9, 10), IRON, [0.5, 1.75, -0.3])
        .add(ring(0.13, 0.035, 12), COPPER, [0.5, 2.15, -0.3], [Math.PI / 2, 0, 0])
        .add(box(0.5, 0.3, 0.3), IRON, [1.02, 0.3, 0.45])
        .add(cyl(0.13, 0.17, 0.2, 8), WOOD_DARK, [1.02, 0.1, 0.45]);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        k.add(box(0.07, 0.07, 0.05), 0xc7d4e2, [-0.42 + Math.cos(a) * 0.35, 0.62 + Math.sin(a) * 0.35, 0.78], [0, 0, a]);
      }
      g.add(k.mesh());
      glow.add(box(0.05, 0.3, 0.36), GLOW, [0.86, 0.55, -0.2], [0, 0, 0], 1, 0);
      break;
    }
    case 'shelter': {
      const k = hut(1.75, 1.45, 0.85, 0xc5493a);
      k.add(box(0.46, 0.7, 0.08), 0x5a3424, [0, 0.36, 0.8])
        .add(ball(0.035, 6, 5), GLOW, [0.14, 0.36, 0.86])
        .add(box(0.24, 0.85, 0.28), STONE, [-0.62, 1.7, -0.35])
        .add(box(0.3, 0.1, 0.34), SNOW, [-0.62, 2.15, -0.35])
        .add(box(0.62, 0.09, 0.4), 0xb87643, [0, 0.045, 1.0]);
      g.add(k.mesh());
      glow
        .add(box(0.3, 0.28, 0.06), GLOW, [-0.52, 0.5, 0.8], [0, 0, 0], 1, 0)
        .add(box(0.3, 0.28, 0.06), GLOW, [0.52, 0.5, 0.8], [0, 0, 0], 1, 0)
        .add(ball(0.11, 10, 8), 0xffe27a, [0, 1.32, 0.98], [0, 0, 0], 1, 0);
      break;
    }
    case 'kitchen': {
      // Cookhouse: warm roof, striped awning, a big pot on a tripod and crates of food.
      const k = hut(1.6, 1.15, 0.9, 0xd58a2e);
      k.add(box(0.44, 0.68, 0.08), 0x5a3424, [-0.45, 0.35, 0.64])
        .add(cyl(0.13, 0.15, 0.95, 10), STONE, [0.5, 1.75, -0.25])
        .add(cyl(0.17, 0.17, 0.09, 10), SNOW, [0.5, 2.25, -0.25], [0, 0, 0], 1, 0);
      for (let i = 0; i < 6; i++) k.add(box(0.16, 0.05, 0.5), i % 2 ? 0xffffff : 0xe0455a, [-0.03 + i * 0.16, 0.92, 0.82], [0.38, 0, 0], 1, 0.05);
      k.add(ball(0.27, 14, 9), 0x3a4356, [0.42, 0.34, 1.25], [0, 0, 0], [1, 0.85, 1])
        .add(ring(0.24, 0.035, 16), COPPER, [0.42, 0.5, 1.25], [Math.PI / 2, 0, 0])
        .add(cyl(0.21, 0.21, 0.03, 14), 0xe08a3a, [0.42, 0.5, 1.25], [0, 0, 0], 1, 0);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.5;
        k.add(cyl(0.03, 0.03, 1.15, 6), WOOD_DARK, [0.42 + Math.cos(a) * 0.2, 0.52, 1.25 + Math.sin(a) * 0.2], [-Math.sin(a) * 0.38, 0, Math.cos(a) * 0.38]);
      }
      k.add(box(0.34, 0.24, 0.3), 0xc98a4b, [-0.95, 0.13, 0.5], [0, 0.3, 0])
        .add(ball(0.08, 8, 6), 0xf2553d, [-1.0, 0.29, 0.5]).add(ball(0.08, 8, 6), 0x7cc84a, [-0.88, 0.29, 0.45]).add(ball(0.07, 8, 6), GLOW, [-0.93, 0.29, 0.6]);
      g.add(k.mesh());
      glow.add(box(0.5, 0.3, 0.06), GLOW, [0.36, 0.55, 0.64], [0, 0, 0], 1, 0)
        .add(ball(0.1, 8, 6), 0xff8a2e, [0.42, 0.06, 1.25], [0, 0, 0], [1.6, 0.7, 1.6], 0);
      break;
    }
    case 'signalTower': {
      // Tapering lattice mast with a cabin, dish and a beacon that sweeps.
      const k = new Kit().add(box(1.3, 0.16, 1.3), STONE, [0, 0.08, 0]);
      const at = (y: number): number => 0.55 - (y / 3.1) * 0.33;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        k.add(cyl(0.055, 0.07, 3.15, 7), 0xb5533a, [sx * (at(0) + at(3.1)) / 2, 1.6, sz * (at(0) + at(3.1)) / 2], [-sz * 0.106, 0, sx * 0.106]);
      }
      for (let i = 0; i < 5; i++) {
        const y = 0.45 + i * 0.6;
        const r = at(y);
        for (const s2 of [-1, 1]) {
          k.add(box(r * 2, 0.05, 0.05), i % 2 ? 0xffffff : 0xb5533a, [0, y, s2 * r]).add(box(0.05, 0.05, r * 2), i % 2 ? 0xffffff : 0xb5533a, [s2 * r, y, 0]);
          k.add(cyl(0.022, 0.022, Math.hypot(r * 2, 0.6), 5), IRON, [0, y + 0.3, s2 * r * 0.95], [0, 0, (i % 2 ? 1 : -1) * Math.atan2(r * 2, 0.6)]);
        }
      }
      k.add(cyl(0.42, 0.42, 0.09, 12), WOOD_DARK, [0, 3.18, 0])
        .add(cyl(0.2, 0.24, 0.34, 10), IRON, [0, 3.4, 0])
        .add(new THREE.ConeGeometry(0.34, 0.26, 12), 0xc5493a, [0, 3.98, 0])
        .add(ball(0.07, 8, 6), SNOW, [0, 4.13, 0], [0, 0, 0], 1, 0)
        .add(cyl(0.3, 0.1, 0.14, 14), 0xdfe8f2, [0.42, 2.35, 0.3], [1.2, 0.6, 0])
        .add(box(0.5, 0.45, 0.35), 0x2f7f86, [-0.32, 0.4, 0.55]);
      g.add(k.mesh());
      glow.add(cyl(0.17, 0.17, 0.26, 12), 0xffe27a, [0, 3.7, 0], [0, 0, 0], 1, 0).add(box(0.2, 0.12, 0.03), 0x7dffb0, [-0.32, 0.45, 0.74], [0, 0, 0], 1, 0);
      break;
    }
  }
  const lit = glow.mesh(GLOW_MATERIAL, false);
  lit.name = 'glow';
  g.add(lit);
  return g;
}

export const BEACON_HEIGHT = 3.7;

/** Small A-frame tent and lantern that appears for every person brought home. */
export function tent(index: number): THREE.Group {
  const cloth = [0x7b5bd1, 0x2f9e6e, 0xd9437a, 0xe0a021][index % 4] as number;
  const g = new THREE.Group();
  g.add(new Kit()
    .add(new THREE.CylinderGeometry(0.62, 0.62, 1.05, 3), cloth, [0, 0.31, 0], [-Math.PI / 2, 0, 0])
    .add(box(0.34, 0.08, 1.0), SNOW, [0.13, 0.76, 0], [0, 0, -1.047], 1, 0)
    .add(box(0.34, 0.08, 1.0), SNOW, [-0.13, 0.76, 0], [0, 0, 1.047], 1, 0)
    .add(cyl(0.03, 0.03, 1.1, 6), WOOD_DARK, [0.72, 0.55, 0.5])
    .add(box(0.3, 0.03, 0.03), WOOD_DARK, [0.6, 1.08, 0.5])
    .mesh());
  const lit = new Kit()
    .add(new THREE.CylinderGeometry(0.3, 0.3, 0.03, 3), 0xffb64a, [0, 0.16, 0.535], [-Math.PI / 2, 0, 0], 1, 0)
    .add(ball(0.085, 9, 7), 0xffe27a, [0.5, 0.96, 0.5], [0, 0, 0], 1, 0)
    .mesh(GLOW_MATERIAL, false);
  lit.name = 'glow';
  g.add(lit);
  return g;
}

export function campfire(): THREE.Mesh {
  const k = new Kit();
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    k.add(rock(0.15), i % 2 ? STONE : 0x6f7890, [Math.cos(a) * 0.52, 0.06, Math.sin(a) * 0.52], [i, i * 2, 0]);
  }
  for (let i = 0; i < 5; i++) k.add(cyl(0.065, 0.065, 0.78, 7), WOOD_DARK, [0, 0.2, 0], [0.95, (i / 5) * Math.PI * 2, 0]);
  return k.mesh();
}

export function ropePost(): THREE.Mesh {
  return new Kit()
    .add(cyl(0.12, 0.14, 0.95, 10), WOOD, [0, 0.47, 0])
    .add(cyl(0.1, 0.1, 0.03, 10), WOOD_CUT, [0, 0.95, 0], [0, 0, 0], 1, 0)
    .add(ring(0.145, 0.035, 14), 0xffb020, [0, 0.62, 0], [Math.PI / 2, 0, 0])
    .add(ring(0.145, 0.035, 14), 0xffc95c, [0, 0.55, 0], [Math.PI / 2, 0, 0])
    .mesh();
}

export function signpost(): THREE.Mesh {
  return new Kit()
    .add(cyl(0.05, 0.06, 1.5, 8), WOOD_DARK, [0, 0.75, 0])
    .add(box(0.62, 0.24, 0.07), WOOD, [0.12, 1.32, 0], [0, 0.2, 0.05])
    .add(box(0.5, 0.06, 0.12), SNOW, [0.1, 1.46, 0], [0, 0.2, 0.05], 1, 0)
    .mesh();
}

export function wreck(): THREE.Mesh {
  return new Kit()
    .add(box(1.1, 0.12, 0.16), WOOD_DARK, [0, 1.12, 0], [0.2, 0.4, 0.5])
    .add(box(0.13, 1.5, 0.13), WOOD, [-0.3, 0.75, 0.1], [0.12, 0, 0.2])
    .add(box(0.13, 1.3, 0.13), WOOD, [0.32, 0.65, -0.1], [-0.15, 0, -0.25])
    .add(cyl(0.3, 0.3, 0.09, 12), IRON, [0.42, 1.2, 0.1], [1.2, 0.3, 0])
    .mesh();
}

export function pineGeometry(): THREE.BufferGeometry {
  const k = new Kit().add(cyl(0.1, 0.14, 0.6, 7), WOOD_DARK, [0, 0.3, 0]);
  const tiers = [[0.86, 0.95, 0.85], [0.7, 0.85, 1.4], [0.52, 0.75, 1.92], [0.32, 0.6, 2.4]] as const;
  tiers.forEach(([r, h, y], i) => {
    k.add(new THREE.ConeGeometry(r, h, 9), i % 2 ? 0x2f7f86 : 0x286f7c, [0, y, 0], [0, i * 0.5, 0], 1, 0.35);
    k.add(new THREE.ConeGeometry(r * 0.74, h * 0.62, 9), SNOW, [0, y + h * 0.215, 0], [0, i * 0.5 + 0.2, 0], 1, 0.12);
  });
  return k.geometry();
}

export function boulder(seed: number): THREE.Mesh {
  const r = 0.6 + hash(seed) * 0.12;
  return new Kit()
    .add(rock(r, 1), 0x8796b8, [0, 0.42, 0], [seed, seed * 2, 0], [1, 1.15, 1], 0.4)
    .add(rock(r * 0.72, 1), SNOW, [0, 0.84, 0], [seed, 0, 0], [1.1, 0.62, 1.1], 0.05)
    .mesh();
}

export function debris(): THREE.Mesh {
  const k = new Kit();
  for (let i = 0; i < 5; i++) k.add(cyl(0.12, 0.12, 1, 8), i % 2 ? WOOD : WOOD_DARK, [0, 0.13 + Math.floor(i / 2) * 0.21, (i % 2 ? 0.17 : -0.17)], [0, 0.15 * (i - 2), Math.PI / 2]);
  return k.add(box(0.9, 0.09, 0.5), SNOW, [0, 0.74, 0], [0, 0.1, 0], 1, 0).mesh();
}

export function lanternString(): THREE.Group {
  const g = new THREE.Group();
  const k = new Kit();
  const lit = new Kit();
  for (const x of [-1, 1]) k.add(cyl(0.04, 0.05, 1.7, 7), WOOD_DARK, [x, 0.85, 0]);
  for (let i = 0; i < 6; i++) {
    const t = i / 5;
    lit.add(ball(0.08, 8, 6), [0xffe27a, 0xff9a5c, 0x9fe8ff][i % 3] as number, [-1 + t * 2, 1.62 - Math.sin(t * Math.PI) * 0.35, 0], [0, 0, 0], 1, 0);
  }
  g.add(k.mesh(), lit.mesh(GLOW_MATERIAL, false));
  return g;
}

export function snowman(): THREE.Mesh {
  return new Kit()
    .add(ball(0.36, 14, 10), SNOW, [0, 0.32, 0])
    .add(ball(0.26, 14, 10), SNOW, [0, 0.78, 0])
    .add(ball(0.19, 14, 10), SNOW, [0, 1.14, 0])
    .add(new THREE.ConeGeometry(0.045, 0.24, 7), 0xff8a2a, [0, 1.14, 0.26], [Math.PI / 2, 0, 0])
    .add(ball(0.025, 6, 5), 0x2a1f2d, [-0.07, 1.2, 0.17])
    .add(ball(0.025, 6, 5), 0x2a1f2d, [0.07, 1.2, 0.17])
    .add(ring(0.19, 0.05, 14), 0xe0455a, [0, 0.98, 0], [Math.PI / 2, 0, 0])
    .mesh();
}

/** Grey, salt-bleached log with stubby branches (coast scenery). */
export function driftwoodGeometry(): THREE.BufferGeometry {
  return new Kit()
    .add(cyl(0.13, 0.19, 1.9, 8), 0xb3a595, [0, 0.17, 0], [0, 0, Math.PI / 2 + 0.05])
    .add(cyl(0.05, 0.08, 0.6, 6), 0xa39482, [0.35, 0.4, 0.1], [0.5, 0, -0.6])
    .add(cyl(0.04, 0.06, 0.45, 6), 0xa39482, [-0.4, 0.36, -0.05], [-0.6, 0, 0.5])
    .add(box(1.1, 0.05, 0.16), SNOW, [0.05, 0.35, 0], [0, 0, 0.05], 1, 0)
    .geometry();
}

/** A fishing boat frozen in at the shore. */
export function boat(): THREE.Mesh {
  const outline = (w: number): THREE.Shape => {
    const p = new THREE.Shape();
    p.moveTo(-w * 0.8, -1.3);
    p.lineTo(w * 0.8, -1.3);
    p.quadraticCurveTo(w * 1.25, 0.3, 0, 1.65);
    p.quadraticCurveTo(-w * 1.25, 0.3, -w * 0.8, -1.3);
    return p;
  };
  const layer = (w: number, h: number): THREE.BufferGeometry => new THREE.ExtrudeGeometry(outline(w), { depth: h, bevelEnabled: false, curveSegments: 10 });
  const flat = [-Math.PI / 2, 0, Math.PI] as const;
  return new Kit()
    .add(layer(0.62, 0.42), 0x2f6fa8, [0, 0, 0], flat, 1, 0)
    .add(layer(0.72, 0.12), 0xf7f3ea, [0, 0.4, 0], flat, 1, 0)
    .add(layer(0.6, 0.03), 0xb87643, [0, 0.51, 0], flat, 1, 0)
    .add(box(0.7, 0.62, 0.72), 0xf7f3ea, [0, 0.84, 0.45])
    .add(box(0.72, 0.18, 0.5), 0x3a6f96, [0, 0.95, 0.42], [0, 0, 0], 1.02, 0)
    .add(box(0.86, 0.1, 0.9), 0xe0554a, [0, 1.2, 0.45])
    .add(box(0.8, 0.09, 0.84), SNOW, [0, 1.29, 0.45], [0, 0, 0], 1, 0)
    .add(cyl(0.035, 0.045, 1.6, 7), WOOD_DARK, [0, 1.3, -0.35])
    .add(box(0.36, 0.2, 0.02), 0xffc247, [0.19, 1.95, -0.35])
    .add(ring(0.13, 0.045, 14), 0xff6a3d, [0.37, 0.85, 0.45], [0, Math.PI / 2, 0])
    .mesh();
}
