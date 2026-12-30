// Original buildings, trees and supplies, generated in code.
import * as THREE from 'three';
import type { BuildingType, ResourceType } from '../contracts';
import { ball, box, cone, cyl, GLOW_MATERIAL, hash, Kit, loft, ring, rock, sculpt, wobble, type V3 } from './kit';

const WOOD = 0xb07a4c;
const WOOD_PALE = 0xc9996a;
const WOOD_DARK = 0x7d5336;
const WOOD_CUT = 0xe8c391;
const BARK = 0x8a6248;
const STONE = 0x9aa2b2;
const SNOW = 0xf4f9ff;
const IRON = 0x596273;
const COPPER = 0xd98a50;
const GLOW = 0xffc247;
const TAU = Math.PI * 2;

/** A round log lying along x, bark on the outside and rings on the cut ends. */
export function log(k: Kit, r: number, len: number, at: V3, rot: V3 = [0, 0, 0], seed = 1, snow = 0, bark = BARK, sides = 9): void {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot));
  const turn = new THREE.Euler().setFromQuaternion(q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2))));
  const e: V3 = [turn.x, turn.y, turn.z];
  const g = new THREE.CylinderGeometry(r, r * 1.06, len, sides, 1, true);
  g.userData = { wrap: [r * TAU, len] };
  sculpt(g, (p) => {
    const w = 1 + (wobble(p.x / r + seed * 3, p.y * 4 + seed, p.z / r) - 0.5) * 0.22;
    p.x *= w;
    p.z *= w;
  });
  k.use('bark', snow).add(g, bark, at, e, 1, 0);
  const end = new THREE.Vector3(len / 2, 0, 0).applyQuaternion(q);
  for (const s of [-1, 1]) {
    k.use('end').add(cyl(r * 0.98, r * 0.98, 0.012, sides), WOOD_CUT, [at[0] + end.x * s, at[1] + end.y * s, at[2] + end.z * s], e, 1, 0);
  }
}

/** A soft sheet with thickness, lying flat: canvas, or a blanket of snow. */
function sheet(w: number, t: number, d: number, nx: number, nz: number, fn: (p: THREE.Vector3, u: number, v: number) => void): THREE.BufferGeometry {
  return sculpt(new THREE.BoxGeometry(w, t, d, nx, 1, nz), (p) => fn(p, p.x / w + 0.5, p.z / d + 0.5));
}

/** Wind-packed snow lying on a flat face: thick in the middle, rounded over the edges (`open` leaves one x side square). */
export function snowPad(w: number, t: number, d: number, seed: number, nx = 8, nz = 6, open: -1 | 0 | 1 = 0): THREE.BufferGeometry {
  return sheet(w, t, d, nx, nz, (p, u, v) => {
    const edge = Math.max(0, Math.min(1, (open < 0 ? 1 - u : open > 0 ? u : Math.min(u, 1 - u)) * nx * 0.62, Math.min(v, 1 - v) * nz * 0.62));
    const n = wobble(p.x * 3.4 + seed, seed, p.z * 3.4);
    if (p.y > 0) p.y = t * (-0.32 + Math.sqrt(edge) * (0.62 + n * 0.75));
    else p.y -= (1 - edge) * t * 0.2;
    if (edge < 0.1) {
      p.x += (hash(Math.round(v * nz) + seed) - 0.5) * 0.06;
      p.z += (hash(Math.round(u * nx) + seed * 2) - 0.5) * 0.06;
    }
  });
}

/** Low drift banked against something standing in the snow. Fades to nothing at its rim. */
export function drift(r: number, h: number, seed: number): THREE.BufferGeometry {
  return sculpt(new THREE.RingGeometry(0.001, 1, 18, 4).rotateX(-Math.PI / 2), (p) => {
    const d = Math.min(1, Math.hypot(p.x, p.z));
    const k = 0.78 + wobble(p.x * 1.6 + seed, seed, p.z * 1.6) * 0.44;
    p.set(p.x * r * k * 1.15, h * Math.pow(Math.cos((d * Math.PI) / 2), 1.5) * (0.75 + k * 0.3) - 0.004, p.z * r * k * 1.15);
  });
}

function icicles(k: Kit, x0: number, x1: number, y: number, z: number, seed: number, along: 'x' | 'z', n = 7): void {
  k.use('gloss');
  for (let i = 0; i < n; i++) {
    const t = (i + hash(seed + i) * 0.8) / n;
    const h = 0.05 + hash(seed + i * 2.7) * 0.12;
    const a = x0 + (x1 - x0) * t;
    k.add(cone(0.014, h, 5), 0xd3ecfb, along === 'x' ? [a, y - h / 2, z] : [z, y - h / 2, a], [Math.PI, 0, 0], 1, 0);
  }
}

/** One carried or stored unit. */
export function supplyGeometry(r: ResourceType): THREE.BufferGeometry {
  const k = new Kit();
  switch (r) {
    case 'wood':
      log(k, 0.075, 0.5, [0, 0, 0], [0, 0, 0], 2, 0, 0x9a6d4e, 10);
      return k.use('bark').add(cyl(0.02, 0.028, 0.07, 6), 0x9a6d4e, [0.1, 0.075, 0.03], [0.5, 0, -0.3]).use('end').add(cyl(0.019, 0.019, 0.008, 6), WOOD_CUT, [0.111, 0.107, 0.047], [0.5, 0, -0.3], 1, 0).geometry(0.3);
    case 'coal':
      return k.use('coal')
        .add(rock(0.125, 2, 3, 0.3), 0x3a3e4a, [-0.1, 0, 0], [0.4, 0.2, 0])
        .add(rock(0.135, 2, 8, 0.3), 0x30343f, [0.09, 0.01, 0.03], [1, 0.4, 0.7])
        .add(rock(0.085, 1, 5, 0.3), 0x474d5c, [0, 0.05, -0.09], [0.2, 1, 0])
        .add(rock(0.05, 1, 6, 0.3), 0x3a3e4a, [0.02, -0.05, 0.13])
        .geometry(0.4);
    case 'food': {
      // Slatted crate: bread, apples and a cabbage on straw.
      for (const y of [-0.055, 0.005, 0.065]) {
        for (const s of [-1, 1]) k.use('wood').add(box(0.36, 0.05, 0.016), y > 0.05 ? WOOD_PALE : WOOD, [0, y, s * 0.125]).add(box(0.016, 0.05, 0.25), WOOD, [s * 0.175, y, 0]);
      }
      for (const x of [-1, 1]) for (const z of [-1, 1]) k.add(box(0.03, 0.18, 0.03), WOOD_DARK, [x * 0.16, 0, z * 0.11]);
      return k.use('needles').add(box(0.32, 0.1, 0.22), 0xe3c274, [0, -0.02, 0])
        .use('gloss')
        .add(sculpt(ball(0.066, 10, 8), (p) => { p.y *= 0.9; p.y -= Math.max(0, 0.03 - Math.hypot(p.x, p.z)) * Math.sign(p.y) * 0.7; }), 0xd23a2c, [-0.1, 0.085, 0.045])
        .add(sculpt(ball(0.062, 10, 8), (p) => { p.y -= Math.max(0, 0.03 - Math.hypot(p.x, p.z)) * Math.sign(p.y) * 0.7; }), 0xc24a2a, [-0.02, 0.085, 0.07])
        .use('leather')
        .add(sculpt(ball(0.08, 12, 9), (p) => { p.multiplyScalar(0.94 + 0.1 * Math.abs(Math.sin(Math.atan2(p.x, p.z) * 4))); }), 0x86b356, [-0.075, 0.09, -0.055])
        .use('bark')
        .add(loft([[-0.12, 0, 0], [-0.1, 0.035, 0.03], [0, 0.055, 0.045], [0.1, 0.035, 0.03], [0.12, 0, 0]], 9, 2, (_a, t) => 1 - 0.1 * Math.max(0, Math.sin(t * 28))), 0xd9984f, [0.09, 0.1, 0], [1.45, 0, 0.1])
        .geometry(0.5);
    }
    case 'scrap': {
      // Gear, bent plate, pipe and a bolt.
      k.use('iron').add(cyl(0.1, 0.1, 0.045, 14), 0x9aa9b8, [-0.07, 0, 0], [0.2, 0, 0.1]).add(ring(0.055, 0.012, 12, 5), IRON, [-0.068, 0.026, 0.004], [Math.PI / 2 + 0.2, 0.1, 0]);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * TAU;
        k.add(box(0.036, 0.042, 0.04), 0x9aa9b8, [-0.07 + Math.cos(a) * 0.112, Math.cos(a) * 0.011 - Math.sin(a) * 0.022, Math.sin(a) * 0.112], [0.2, -a, 0.1]);
      }
      return k.add(cyl(0.02, 0.02, 0.05, 6), 0x3c4350, [-0.07, 0.03, 0], [0.2, 0, 0.1])
        .use('copper').add(cyl(0.032, 0.032, 0.28, 10), COPPER, [0.09, 0.03, 0.04], [0, 0.6, Math.PI / 2 + 0.12]).add(cyl(0.042, 0.042, 0.03, 10), COPPER, [0.2, 0.045, -0.03], [0, 0.6, Math.PI / 2 + 0.12])
        .use('iron').add(box(0.17, 0.014, 0.12), 0xa0563c, [0.1, -0.02, -0.03], [0.1, -0.4, 0.1])
        .geometry(0.5);
    }
  }
}

/** Open crate where the stoker fetches coal. */
export function coalBin(): THREE.Mesh {
  const k = new Kit().use('wood').add(box(0.66, 0.05, 0.56), WOOD_DARK, [0, 0.03, 0]);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const y = 0.1 + i * 0.115;
      k.use('wood', i ? 0.3 : 0).add(box(0.035, 0.105, 0.54), i ? WOOD : WOOD_DARK, [s * 0.32, y, 0], [0, 0, (hash(i + s) - 0.5) * 0.05])
        .add(box(0.64, 0.105, 0.035), i ? WOOD_PALE : WOOD, [0, y, s * 0.27], [(hash(i * 3 + s) - 0.5) * 0.05, 0, 0]);
    }
    for (const t of [-1, 1]) {
      k.use('wood', 0.55).add(box(0.07, 0.33, 0.07), WOOD_DARK, [s * 0.32, 0.165, t * 0.27]);
      k.use('iron').add(box(0.085, 0.03, 0.085), IRON, [s * 0.32, 0.24, t * 0.27]);
    }
  }
  return k.mesh();
}

/** Vertical spacing of units in a carried stack. */
export const STACK_STEP: Readonly<Record<ResourceType, number>> = { wood: 0.135, coal: 0.17, food: 0.19, scrap: 0.13 };

const SLOPE = 0.72;

/** Log cabin: stacked logs with cut ends, boarded gables, a shingle roof under heavy snow and icicles. */
function hut(w: number, d: number, h: number, roof: number, seed: number): Kit {
  const k = new Kit();
  const n = Math.round(h / 0.155);
  // Pale clay packed between the logs.
  k.use('stone').add(box(w - 0.06, h, d - 0.06), 0xb9ab9b, [0, h / 2, 0], [0, 0, 0], 1, 0.2);
  for (let i = 0; i < n; i++) {
    const y = 0.08 + i * 0.155;
    for (const s of [-1, 1]) {
      const c = (q: number): number => [0xa87650, 0x9a6a47, 0xb4825a][Math.floor(hash(seed + i * 3.3 + s + q) * 3)]!;
      log(k, 0.078, w + 0.22 + hash(i + s) * 0.05, [0, y, s * (d / 2)], [0, 0, 0], seed + i + s, 0.12, c(0), 7);
      log(k, 0.078, d + 0.22 + hash(i * 2 + s) * 0.05, [s * (w / 2), y + 0.0775, 0], [0, Math.PI / 2, 0], seed + i * 2 + s, 0.12, c(7), 7);
    }
  }
  const len = w * 0.78;
  const rise = Math.tan(SLOPE) * (w / 2 + 0.02);
  // Upright boards close the gables.
  const boards = 9;
  for (const s of [-1, 1]) for (let i = 0; i < boards; i++) {
    const x = ((i + 0.5) / boards - 0.5) * w;
    const top = rise * (1 - Math.abs(x) / (w / 2 + 0.02));
    k.use('wood').add(box((w / boards) * 0.95, top + 0.06, 0.05), i % 2 ? 0x8a5d3e : 0x956746, [x, h + top / 2 + 0.03, s * (d / 2 - 0.02 + (i % 2) * 0.012)], [0, 0, 0], 1, 0.15);
  }
  for (const s of [-1, 1]) {
    const cx = s * w * 0.27;
    const cy = h + w * 0.24;
    const put = (g: THREE.BufferGeometry, color: number, along: number, up: number, z = 0): void => {
      // `along` runs down the slope from the middle of the roof side.
      k.add(g, color, [cx + s * Math.cos(SLOPE) * along + s * Math.sin(SLOPE) * up, cy - Math.sin(SLOPE) * along + Math.cos(SLOPE) * up, z], [0, 0, -s * SLOPE], 1, 0.05);
    };
    k.use('wood');
    put(box(len, 0.05, d + 0.44), WOOD_DARK, 0, -0.02);
    // Two rows of split shingles peep out below the snow.
    for (let row = 0; row < 2; row++) {
      const m = Math.round((d + 0.5) / 0.17);
      for (let i = 0; i < m; i++) {
        const c = new THREE.Color(roof).multiplyScalar(0.72 + hash(seed + i * 1.7 + row * 9) * 0.5).getHex();
        k.use('wood', 0.25);
        put(box(0.26 + hash(i + row * 5) * 0.04, 0.032, ((d + 0.5) / m) * 0.93, 0), c, len / 2 - 0.08 - row * 0.15, 0.03 + row * 0.022, ((i + 0.5) / m - 0.5) * (d + 0.5));
      }
    }
    // Barge boards on both ends.
    for (const e of [-1, 1]) put(box(len + 0.03, 0.12, 0.045), roof, 0.01, 0.015, e * (d / 2 + 0.24));
    k.use('snow');
    put(snowPad(len * 0.96, 0.2, d + 0.46, seed, 9, 8, s > 0 ? -1 : 1), SNOW, -len * 0.14, 0.13);
    icicles(k, -d / 2 - 0.16, d / 2 + 0.16, cy - Math.sin(SLOPE) * (len / 2), cx + s * Math.cos(SLOPE) * (len / 2 - 0.01), seed + s, 'z', 9);
  }
  // Drifts banked against the walls.
  k.use('snow').add(drift(0.42, 0.2, seed), SNOW, [-w / 2 - 0.05, 0, -d * 0.25]).add(drift(0.5, 0.17, seed + 2), SNOW, [w / 2 - 0.02, 0, -d * 0.35]).add(drift(0.3, 0.13, seed + 4), SNOW, [-w / 2 + 0.05, 0, d / 2 + 0.1]);
  return k;
}

/** Plank door in a frame, with strap hinges and a handle. Faces +z. */
function door(k: Kit, x: number, z: number, w: number, h: number, color: number): void {
  for (let i = 0; i < 4; i++) k.use('wood').add(box((w / 4) * 0.95, h, 0.04, 0.008), new THREE.Color(color).multiplyScalar(0.88 + (i % 2) * 0.2).getHex(), [x + ((i + 0.5) / 4 - 0.5) * w, h / 2 + 0.03, z], [0, 0, 0], 1, 0.2);
  for (const s of [-1, 1]) k.add(box(0.07, h + 0.08, 0.09), WOOD_PALE, [x + s * (w / 2 + 0.035), h / 2 + 0.04, z]);
  k.use('wood', 0.7).add(box(w + 0.24, 0.08, 0.12), WOOD_PALE, [x, h + 0.09, z + 0.01]);
  for (const y of [0.24, 0.78]) k.use('iron').add(box(w * 0.72, 0.035, 0.014), IRON, [x - w * 0.12, h * y + 0.03, z + 0.026]);
  k.use('copper').add(ring(0.03, 0.009, 12, 5), COPPER, [x + w * 0.34, h * 0.5, z + 0.035]);
}

/** Window frame with bars and a snowy sill; the lit pane goes in the glow mesh. */
function pane(k: Kit, glow: Kit, x: number, y: number, z: number, w: number, h: number, side = false): void {
  const r: V3 = side ? [0, Math.PI / 2, 0] : [0, 0, 0];
  const at = (dx: number, dy: number, dz: number): V3 => (side ? [x + dz, y + dy, z - dx] : [x + dx, y + dy, z + dz]);
  k.use('wood');
  for (const s of [-1, 1]) k.add(box(0.05, h + 0.1, 0.07), WOOD_PALE, at((s * (w + 0.04)) / 2, 0, 0), r);
  k.add(box(w + 0.1, 0.05, 0.07), WOOD_PALE, at(0, h / 2 + 0.02, 0), r).add(box(w + 0.16, 0.05, 0.12), WOOD_PALE, at(0, -h / 2 - 0.02, 0.02), r)
    .add(box(0.022, h, 0.05), WOOD_DARK, at(0, 0, 0.005), r).add(box(w, 0.022, 0.05), WOOD_DARK, at(0, 0, 0.005), r);
  k.use('snow').add(snowPad(w + 0.16, 0.07, 0.12, x * 9 + y, 5, 3), SNOW, at(0, -h / 2 + 0.03, 0.03), r);
  glow.add(new THREE.BoxGeometry(w, h, 0.02), GLOW, at(0, 0, 0), r, 1, 0.25).add(new THREE.BoxGeometry(w * 0.55, h * 0.5, 0.021), 0xffe7a0, at(0, -h * 0.05, 0.001), r, 1, 0);
}

/** Chimney laid from rough blocks. */
function chimney(k: Kit, x: number, y0: number, z: number, h: number, r: number, seed: number): void {
  const rows = Math.round(h / 0.14);
  for (let i = 0; i < rows; i++) for (let j = 0; j < 2; j++) for (let q = 0; q < 2; q++) {
    const c = new THREE.Color(STONE).multiplyScalar(0.8 + hash(seed + i * 4 + j * 2 + q) * 0.35).getHex();
    k.use('stone').add(box(r * (0.98 + (i % 2 ? j * 0.16 : -j * 0.1)), 0.134, r * (0.96 + (hash(i + q) - 0.5) * 0.1), 0.018), c, [x + (j - 0.5) * r, y0 + 0.05 + i * 0.14, z + (q - 0.5) * r], [0, (hash(seed + i + j) - 0.5) * 0.08, 0], 1, 0.05);
  }
  k.use('stone', 0.8).add(box(r * 2.4, 0.07, r * 2.4), 0x8b93a4, [x, y0 + rows * 0.14 + 0.035, z]);
  k.use('snow').add(snowPad(r * 2.3, 0.12, r * 2.3, seed, 5, 5), SNOW, [x, y0 + rows * 0.14 + 0.11, z]);
}

function rivets(k: Kit, r: number, y: number, n: number, color = 0x8d96a8): void {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    k.add(ball(0.019, 5, 4), color, [Math.sin(a) * r, y, Math.cos(a) * r], [0, 0, 0], 1, 0);
  }
}

/** A round hearth laid from single stones. */
function hearth(k: Kit, r: number, h: number, n: number, seed: number): void {
  k.use('stone').add(cyl(r * 0.95, r, h * 0.92, 18), 0x7f8798, [0, h * 0.46, 0]);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const c = new THREE.Color(STONE).multiplyScalar(0.82 + hash(seed + i) * 0.4).getHex();
    k.use('stone', 0.42).add(rock((r * Math.PI * 0.98) / n, 2, seed + i * 3, 0.12), c, [Math.sin(a) * r * 0.97, h * 0.5, Math.cos(a) * r * 0.97], [0, a, 0], [1, (h * 0.62 * n) / (r * Math.PI), 0.8], 0.25);
  }
}

export function building(type: BuildingType, level: number): THREE.Group {
  const g = new THREE.Group();
  const glow = new Kit();
  switch (type) {
    case 'furnace': {
      // A squat riveted boiler on a stone hearth, copper bands, gauge, valve wheel and a tall offset stack.
      const s = 1 + (level - 1) * 0.16;
      const k = new Kit();
      hearth(k, 1.02, 0.3, 17, 4);
      k.use('iron')
        .add(loft([[0.28, 0.76, 0.76], [0.36, 0.74, 0.74], [0.9, 0.69, 0.69], [1.36, 0.62, 0.62], [1.62, 0.5, 0.5], [1.8, 0.27, 0.27], [1.84, 0, 0]], 24, 2), 0x5a6478, [0, 0, 0], [0, 0, 0], 1, 0.15);
      // Seams with rivets.
      for (const [y, r] of [[0.62, 0.722], [1.08, 0.672], [1.5, 0.578]] as const) {
        k.use('iron').add(cyl(r + 0.004, r + 0.012, 0.07, 24), 0x6c7689, [0, y, 0], [0, 0, 0], 1, 0);
        rivets(k, r + 0.012, y, 22);
      }
      k.use('copper').add(ring(0.745, 0.045, 26, 7), COPPER, [0, 0.42, 0], [Math.PI / 2, 0, 0]).add(ring(0.63, 0.04, 26, 7), COPPER, [0, 1.36, 0], [Math.PI / 2, 0, 0]);
      // Stack: three drums with collars and a rain cap.
      k.use('iron', 0.1).add(cyl(0.2, 0.25, 1.35, 16), 0x535d70, [0.12, 2.25, -0.12], [0, 0, 0], 1, 0.1).add(cyl(0.3, 0.34, 0.1, 16), 0x6c7689, [0.12, 1.72, -0.12]);
      for (const y of [2.05, 2.42]) k.use('copper').add(ring(0.225, 0.032, 18), COPPER, [0.12, y, -0.12], [Math.PI / 2, 0, 0]);
      k.use('copper').add(loft([[2.84, 0.21, 0.21], [2.94, 0.27, 0.27], [3.06, 0.33, 0.33], [3.1, 0.34, 0.34], [3.1, 0.28, 0.28], [3.0, 0.22, 0.22]], 18, 2), COPPER, [0.12, 0, -0.12], [0, 0, 0], 1, 0.1);
      // Fire door in a cast frame.
      k.use('iron').add(box(0.76, 0.7, 0.2, 0.03), 0x4a5365, [0, 0.8, 0.62]).add(box(0.9, 0.1, 0.3), 0x6c7689, [0, 0.42, 0.7]);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) k.add(ball(0.028, 6, 5), 0x9aa4b6, [sx * 0.33, 0.8 + sy * 0.3, 0.725], [0, 0, 0], 1, 0);
      k.use('copper').add(box(0.9, 0.09, 0.3), COPPER, [0, 1.2, 0.68]);
      // The door itself stands open to one side, on hinges.
      k.use('iron').add(box(0.5, 0.52, 0.05), 0x5f697d, [0.56, 0.8, 0.86], [0, -1.05, 0]).use('copper').add(ring(0.05, 0.013, 12, 5), COPPER, [0.62, 0.8, 0.97], [0, -1.05, 0]);
      // Pipe with a valve wheel, and a pressure gauge.
      k.use('copper').add(cyl(0.055, 0.055, 0.9, 12), COPPER, [-0.86, 0.75, 0.12]).add(ball(0.07, 10, 8), COPPER, [-0.86, 1.2, 0.12]).add(cyl(0.05, 0.05, 0.34, 10), COPPER, [-0.72, 1.24, 0.12], [0, 0, 1.25])
        .add(cyl(0.075, 0.075, 0.05, 12), COPPER, [-0.86, 0.95, 0.12]);
      k.use('plain').add(ring(0.12, 0.018, 18, 6), 0xc23b2e, [-0.98, 0.72, 0.16], [0, -1.2, 0]);
      for (let i = 0; i < 3; i++) k.add(box(0.22, 0.016, 0.016), 0xc23b2e, [-0.98, 0.72, 0.16], [0, -1.2, (i / 3) * Math.PI]);
      k.use('copper').add(cyl(0.1, 0.1, 0.05, 18), COPPER, [0.36, 1.36, 0.54], [Math.PI / 2 - 0.25, 0, -0.5]).use('gloss').add(cyl(0.08, 0.08, 0.052, 18), 0xf3efe2, [0.364, 1.362, 0.548], [Math.PI / 2 - 0.25, 0, -0.5], 1, 0);
      k.use('plain').add(box(0.012, 0.07, 0.008), 0xc23b2e, [0.375, 1.38, 0.578], [0, 0, -0.6]);
      for (const a of [0.95, 2.25, -2.25]) {
        k.use('iron').add(cyl(0.06, 0.075, 0.8, 10), 0x6c7689, [Math.sin(a) * 0.9, 0.55, Math.cos(a) * 0.9], [-Math.cos(a) * 0.45, 0, Math.sin(a) * 0.45]).add(cyl(0.12, 0.12, 0.05, 10), 0x6c7689, [Math.sin(a) * 1.02, 0.3, Math.cos(a) * 1.02]);
      }
      k.use('coal').add(rock(0.1, 2, 4, 0.3), 0x33373f, [0.55, 0.36, 1.02]).add(rock(0.075, 1, 7, 0.3), 0x3d424c, [0.7, 0.34, 0.95]).add(rock(0.06, 1, 9, 0.3), 0x33373f, [0.45, 0.34, 1.1]);
      g.add(k.mesh());
      glow
        .add(new THREE.BoxGeometry(0.52, 0.48, 0.06), 0xff6a14, [0, 0.8, 0.7], [0, 0, 0], 1, 0)
        .add(ball(0.2, 12, 8), 0xffd45e, [0, 0.68, 0.7], [0, 0, 0], [1.05, 0.8, 0.25], 0.3)
        .add(ball(0.1, 10, 7), 0xfff3b0, [0, 0.65, 0.72], [0, 0, 0], [1.1, 0.8, 0.4], 0)
        .add(cyl(0.21, 0.21, 0.03, 14), 0xff9a2e, [0.12, 3.02, -0.12], [0, 0, 0], 1, 0);
      for (let i = -2; i <= 2; i++) glow.add(cyl(0.013, 0.013, 0.5, 6), 0x3a221c, [i * 0.1, 0.8, 0.745], [0, 0, 0], 1, 0);
      g.scale.setScalar(0.86 * s);
      break;
    }
    case 'workshop': {
      const k = hut(1.55, 1.25, 0.95, 0x3f8890, 5);
      door(k, 0.32, 0.72, 0.44, 0.66, 0x7a5136);
      // Saw blade on the wall.
      const teeth = 22;
      k.use('iron').add(cyl(0.33, 0.33, 0.02, teeth), 0xb9c4cf, [-0.42, 0.6, 0.76], [Math.PI / 2, 0, 0], 1, 0);
      for (let i = 0; i < teeth; i++) {
        const a = (i / teeth) * TAU;
        k.add(cone(0.034, 0.07, 4), 0xc6d0da, [-0.42 + Math.cos(a) * 0.345, 0.6 + Math.sin(a) * 0.345, 0.76], [0, 0, a - 0.5], [1, 1, 0.4], 0);
      }
      k.use('copper').add(cyl(0.07, 0.07, 0.045, 14), COPPER, [-0.42, 0.6, 0.765], [Math.PI / 2, 0, 0]).use('iron').add(cyl(0.028, 0.028, 0.07, 6), IRON, [-0.42, 0.6, 0.77], [Math.PI / 2, 0, 0]);
      // Stove pipe.
      k.use('iron', 0.1).add(cyl(0.1, 0.11, 0.9, 12), 0x5a6478, [0.5, 1.75, -0.3]).add(cyl(0.17, 0.17, 0.03, 12), 0x6c7689, [0.5, 2.24, -0.3]).add(cone(0.18, 0.1, 12), 0x5a6478, [0.5, 2.31, -0.3]);
      k.use('copper').add(ring(0.112, 0.022, 14), COPPER, [0.5, 1.95, -0.3], [Math.PI / 2, 0, 0]);
      // Anvil on a stump, hammer leaning, planks stacked by the wall.
      k.use('bark', 0.2).add(cyl(0.15, 0.18, 0.26, 11), BARK, [1.08, 0.13, 0.5]).use('end').add(cyl(0.148, 0.148, 0.012, 11), WOOD_CUT, [1.08, 0.262, 0.5]);
      k.use('iron').add(box(0.2, 0.06, 0.16), 0x535d70, [1.08, 0.3, 0.5]).add(box(0.11, 0.09, 0.1), 0x535d70, [1.08, 0.37, 0.5]).add(box(0.3, 0.09, 0.15), 0x78839a, [1.08, 0.45, 0.5]).add(cone(0.055, 0.2, 9), 0x78839a, [1.31, 0.455, 0.5], [0, 0, -Math.PI / 2]);
      for (let i = 0; i < 6; i++) k.use('wood', i > 3 ? 0.55 : 0).add(box(0.13, 0.045, 0.85), i % 2 ? WOOD_PALE : WOOD, [1.0 + (i % 2) * 0.15, 0.05 + Math.floor(i / 2) * 0.05, -0.28], [0, (hash(i) - 0.5) * 0.12, 0]);
      pane(k, glow, 0.86, 0.6, -0.15, 0.36, 0.28, true);
      g.add(k.mesh());
      break;
    }
    case 'shelter': {
      const k = hut(1.75, 1.45, 0.85, 0xb5483a, 11);
      door(k, 0, 0.81, 0.42, 0.66, 0x8b3f30);
      chimney(k, -0.55, 1.05, -0.35, 1.0, 0.13, 3);
      pane(k, glow, -0.53, 0.5, 0.82, 0.3, 0.28);
      pane(k, glow, 0.53, 0.5, 0.82, 0.3, 0.28);
      // Porch boards, a round gable light, firewood stacked by the side.
      for (let i = 0; i < 4; i++) k.use('wood', 0.1).add(box(0.72, 0.05, 0.12), i % 2 ? WOOD : WOOD_PALE, [0, 0.045, 0.93 + i * 0.13], [0, (hash(i + 3) - 0.5) * 0.04, 0]);
      k.use('wood').add(ring(0.13, 0.03, 18, 6), WOOD_PALE, [0, 1.2, 0.75]);
      glow.add(cyl(0.115, 0.115, 0.03, 16), 0xffd97a, [0, 1.2, 0.75], [Math.PI / 2, 0, 0], 1, 0);
      for (let i = 0; i < 9; i++) log(k, 0.062, 0.42, [1.1, 0.07 + Math.floor(i / 3) * 0.11, -0.35 + (i % 3) * 0.13 + (Math.floor(i / 3) % 2) * 0.05], [0, (hash(i) - 0.5) * 0.12, 0], i, i > 5 ? 0.6 : 0, 0x8f6549, 8);
      g.add(k.mesh());
      break;
    }
    case 'kitchen': {
      // Cookhouse: striped canvas awning, a pot on a tripod and crates of food.
      const k = hut(1.6, 1.15, 0.9, 0xc9853a, 17);
      door(k, -0.45, 0.66, 0.38, 0.62, 0x7a5136);
      chimney(k, 0.5, 1.15, -0.25, 1.0, 0.12, 8);
      pane(k, glow, 0.36, 0.55, 0.67, 0.46, 0.28);
      for (let i = 0; i < 7; i++) {
        k.use('cloth', 0.12).add(sheet(0.115, 0.02, 0.56, 1, 6, (p, _u, v) => { p.y -= Math.sin(v * Math.PI) * 0.035 + (v > 0.95 ? 0.05 : 0); }), i % 2 ? 0xf4ede0 : 0xcf4746, [0.02 + i * 0.115, 0.92, 0.88], [0.4, 0, 0], 1, 0.05);
      }
      for (const x of [0.0, 0.73]) k.use('wood').add(cyl(0.022, 0.026, 0.82, 7), WOOD_DARK, [x, 0.41, 1.12]);
      const [px, pz] = [0.42, 1.42];
      k.use('iron').add(loft([[0.12, 0, 0], [0.13, 0.12, 0.12], [0.22, 0.24, 0.24], [0.36, 0.255, 0.255], [0.46, 0.215, 0.215], [0.49, 0.245, 0.245], [0.5, 0.235, 0.235], [0.46, 0.2, 0.2]], 18, 2), 0x515b6e, [px, 0, pz]);
      k.use('gloss').add(cyl(0.21, 0.21, 0.02, 16), 0xd07a34, [px, 0.46, pz], [0, 0, 0], 1, 0);
      for (let i = 0; i < 6; i++) k.use('plain').add(ball(0.035, 6, 4), [0xe9b44a, 0xd9542e, 0x86b356][i % 3]!, [px + Math.cos(i * 2.2) * 0.12, 0.468, pz + Math.sin(i * 2.2) * 0.12], [0, 0, 0], [1, 0.6, 1], 0);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * TAU + 0.5;
        k.use('bark').add(cyl(0.022, 0.03, 1.2, 7), BARK, [px + Math.cos(a) * 0.21, 0.55, pz + Math.sin(a) * 0.21], [-Math.sin(a) * 0.36, 0, Math.cos(a) * 0.36]);
      }
      k.use('rope').add(ring(0.035, 0.016, 10, 5), 0xc9a66c, [px, 1.07, pz], [Math.PI / 2, 0, 0]).use('iron').add(cyl(0.008, 0.008, 0.42, 5), IRON, [px, 0.86, pz]).add(new THREE.TorusGeometry(0.23, 0.01, 5, 16, Math.PI), IRON, [px, 0.48, pz], [0, 0.4, 0]);
      for (let i = 0; i < 6; i++) k.use('stone', 0.3).add(rock(0.075, 1, i + 2), STONE, [px + Math.cos(i * 1.047) * 0.3, 0.04, pz + Math.sin(i * 1.047) * 0.3]);
      // Food by the door.
      const crate = (x: number, z: number, turn: number): void => {
        for (const y of [0.05, 0.13, 0.21]) for (const s of [-1, 1]) {
          k.use('wood').add(box(0.36, 0.065, 0.02, 0), y > 0.1 ? WOOD_PALE : WOOD, [x + Math.sin(turn) * s * 0.14, y, z + Math.cos(turn) * s * 0.14], [0, turn, 0]).add(box(0.02, 0.065, 0.28, 0), WOOD, [x + Math.cos(turn) * s * 0.17, y, z - Math.sin(turn) * s * 0.17], [0, turn, 0]);
        }
        k.use('gloss');
        for (let i = 0; i < 6; i++) k.add(ball(0.068, 8, 5), [0xd23a2c, 0x86b356, 0xe5a63c][i % 3]!, [x + ((i % 3) - 1) * 0.1, 0.21 + (i % 2) * 0.02, z + (i < 3 ? -0.06 : 0.06)]);
      };
      crate(-1.02, 0.55, 0.3);
      g.add(k.mesh());
      glow.add(ball(0.1, 8, 6), 0xff8a2e, [px, 0.05, pz], [0, 0, 0], [1.6, 0.7, 1.6], 0);
      break;
    }
    case 'signalTower': {
      // Tapering lattice mast with a cabin, ladder, dish and a beacon that sweeps.
      const k = new Kit();
      k.use('stone', 0.75).add(box(1.4, 0.16, 1.4, 0.04), STONE, [0, 0.08, 0]);
      const at = (y: number): number => 0.55 - (y / 3.1) * 0.33;
      const RUST = 0xb4573f;
      const PALE = 0xe9e6de;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const rot: V3 = [-sz * 0.106, 0, sx * 0.106];
        const mid = (at(0) + at(3.1)) / 2;
        // Painted angle iron: two thin faces meeting at the corner.
        k.use('plain', 0.12).add(box(0.1, 3.15, 0.028), RUST, [sx * (mid - 0.03), 1.6, sz * mid], rot).add(box(0.028, 3.15, 0.1), RUST, [sx * mid, 1.6, sz * (mid - 0.03)], rot);
        k.use('stone').add(box(0.24, 0.12, 0.24), 0x7f8798, [sx * 0.55, 0.2, sz * 0.55]);
        k.use('iron').add(ball(0.035, 6, 5), 0x9aa4b6, [sx * 0.6, 0.28, sz * 0.55]).add(ball(0.035, 6, 5), 0x9aa4b6, [sx * 0.5, 0.28, sz * 0.55]);
      }
      for (let i = 0; i < 5; i++) {
        const y = 0.45 + i * 0.6;
        const r = at(y);
        for (const s2 of [-1, 1]) {
          const c = i % 2 ? PALE : RUST;
          k.use('plain', 0.62).add(box(r * 2 + 0.06, 0.055, 0.04), c, [0, y, s2 * r]).add(box(0.04, 0.055, r * 2 + 0.06), c, [s2 * r, y, 0]);
          for (const lean of [-1, 1]) {
            k.use('iron').add(cyl(0.014, 0.014, Math.hypot(r * 2, 0.6), 5), 0x7a8498, [0, y + 0.3, s2 * r * 0.95], [0, 0, lean * Math.atan2(r * 1.9, 0.6)]).add(cyl(0.014, 0.014, Math.hypot(r * 2, 0.6), 5), 0x7a8498, [s2 * r * 0.95, y + 0.3, 0], [lean * Math.atan2(r * 1.9, 0.6), 0, 0]);
          }
        }
      }
      for (const s2 of [-1, 1]) k.use('iron').add(cyl(0.016, 0.016, 3, 6), 0x9aa4b6, [s2 * 0.1, 1.62, 0.44], [-0.106, 0, 0]);
      for (let i = 0; i < 13; i++) k.add(cyl(0.012, 0.012, 0.2, 5), 0x9aa4b6, [0, 0.3 + i * 0.22, 0.44 + (1.32 - i * 0.22) * 0.106], [0, 0, Math.PI / 2]);
      // Deck with a railing, lamp house and roof.
      for (let i = 0; i < 6; i++) k.use('wood', 0.12).add(box(0.96 * Math.sqrt(1 - ((i - 2.5) / 3.2) ** 2), 0.05, 0.145), i % 2 ? WOOD : WOOD_PALE, [0, 3.18, (i - 2.5) * 0.152]);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + 0.2;
        k.use('iron').add(cyl(0.012, 0.012, 0.3, 5), 0x7a8498, [Math.cos(a) * 0.45, 3.35, Math.sin(a) * 0.45]);
      }
      k.use('plain', 0.4).add(ring(0.45, 0.016, 22, 5), RUST, [0, 3.5, 0], [Math.PI / 2, 0, 0]);
      k.use('iron').add(cyl(0.2, 0.24, 0.34, 14), 0x5a6478, [0, 3.4, 0]).use('copper').add(ring(0.215, 0.022, 16), COPPER, [0, 3.56, 0], [Math.PI / 2, 0, 0]);
      for (let i = 0; i < 4; i++) k.use('iron').add(cyl(0.012, 0.012, 0.3, 5), 0x3c4350, [Math.cos(i * 1.571) * 0.19, 3.72, Math.sin(i * 1.571) * 0.19]);
      k.use('plain', 0.7).add(loft([[3.84, 0.36, 0.36], [3.88, 0.35, 0.35], [3.98, 0.2, 0.2], [4.1, 0.06, 0.06], [4.13, 0, 0]], 16, 2), 0xb5483a).use('copper').add(ball(0.045, 9, 7), COPPER, [0, 4.15, 0]);
      // Dish.
      k.use('plain', 0.2).add(sculpt(new THREE.CylinderGeometry(0.3, 0.02, 0.1, 18, 3), (p) => { const r = Math.hypot(p.x, p.z); p.y = r * r * 1.1 + (p.y > 0 ? 0.012 : 0); }), 0xe3e8ee, [0.42, 2.35, 0.3], [1.2, 0.6, 0]);
      k.use('iron').add(cyl(0.01, 0.01, 0.24, 5), IRON, [0.47, 2.42, 0.44], [1.2, 0.6, 0]).add(ball(0.03, 7, 5), IRON, [0.51, 2.46, 0.54]).add(cyl(0.025, 0.025, 0.26, 7), IRON, [0.33, 2.3, 0.2], [1.2, 0.6, 0]);
      // Radio cabinet with louvres and a cable.
      k.use('plain', 0.75).add(box(0.5, 0.5, 0.35, 0.025), 0x4a8a90, [-0.32, 0.41, 0.62]);
      for (let i = 0; i < 4; i++) k.use('iron').add(box(0.16, 0.014, 0.02), 0x2d5a60, [-0.18, 0.3 + i * 0.04, 0.8]);
      k.use('leather').add(cyl(0.014, 0.014, 2.6, 5), 0x2b2f38, [-0.34, 1.9, 0.3], [-0.1, 0, -0.1]);
      k.use('snow').add(snowPad(0.52, 0.12, 0.36, 5, 6, 5), SNOW, [-0.32, 0.7, 0.62]).add(drift(0.45, 0.14, 3), SNOW, [0.5, 0.12, -0.5]).add(drift(0.35, 0.12, 7), SNOW, [0.62, 0.02, 0.62]);
      g.add(k.mesh());
      glow.add(cyl(0.15, 0.15, 0.24, 14), 0xffe27a, [0, 3.7, 0], [0, 0, 0], 1, 0).add(new THREE.BoxGeometry(0.2, 0.12, 0.03), 0x7dffb0, [-0.38, 0.5, 0.79], [0, 0, 0], 1, 0);
      break;
    }
  }
  const lit = glow.mesh(GLOW_MATERIAL, false);
  lit.name = 'glow';
  g.add(lit);
  return g;
}

export const BEACON_HEIGHT = 3.7;

/** Canvas ridge tent and lantern that appears for every person brought home. */
export function tent(index: number): THREE.Group {
  const cloth = [0x7a68b4, 0x4d8f72, 0xb8587a, 0xc79a48][index % 4] as number;
  const g = new THREE.Group();
  const k = new Kit();
  const H = 0.96;
  const W = 0.6;
  // Each side hangs from the ridge and sags between the pegs.
  const side = (s: number): THREE.BufferGeometry => sheet(1, 0.018, 1.12, 9, 8, (p, u, v) => {
    const lift = p.y > 0 ? 0.018 : 0;
    const sag = Math.sin(u * Math.PI) * (0.07 + 0.035 * Math.sin(v * Math.PI));
    const crease = Math.sin(v * 21) * 0.008 * u;
    const hem = u > 0.95 ? Math.abs(Math.sin(v * Math.PI * 3)) * 0.05 : 0;
    p.set(s * (u * W - sag * 0.75 + lift * 0.8), H * (1 - u) - sag * 0.55 + lift * 0.55 + crease + hem - Math.sin(v * Math.PI) * 0.03 * (1 - u), (v - 0.5) * 1.12);
  });
  for (const s of [-1, 1]) {
    const q = side(s);
    if (s < 0) { const ix = q.index!; for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i + 1); ix.setX(i + 1, ix.getX(i + 2)); ix.setX(i + 2, a); } sculpt(q, () => undefined); }
    k.use('cloth', 0.62).add(q, cloth, [0, 0, 0], [0, 0, 0], 1, 0.2);
  }
  // End walls: closed at the back, tied back in front.
  const wall = (z: number, open: boolean): void => {
    for (const s of [-1, 1]) k.use('cloth').add(sheet(1, 0.016, 1, 6, 5, (p, u, v) => {
      const y = (1 - v) * (H - 0.06);
      const half = (1 - y / H) * W * 0.95;
      const inner = open ? half * (0.52 + 0.4 * Math.sin((1 - v) * 2.1)) * Math.min(1, v * 2.2) : 0;
      p.set(s * (inner + (half - inner) * u), y, z + (p.y > 0 ? 0.01 : -0.01) + (open ? Math.sin(u * 9) * 0.018 * v : 0));
    }), new THREE.Color(cloth).multiplyScalar(0.82).getHex(), [0, 0, 0], [0, 0, 0], 1, 0.15);
  };
  wall(0.5, true);
  wall(-0.5, false);
  k.use('wood').add(cyl(0.022, 0.026, 1.08, 7), WOOD_PALE, [0, 0.54, 0.54]).add(cyl(0.022, 0.026, 1.08, 7), WOOD_PALE, [0, 0.54, -0.54]).add(cyl(0.02, 0.02, 1.2, 7), WOOD_PALE, [0, 0.985, 0], [Math.PI / 2, 0, 0]);
  for (const sx of [-1, 1]) for (const z of [-0.54, 0.54]) {
    k.use('rope').add(cyl(0.007, 0.007, 0.62, 4), 0xd9c08c, [sx * 0.72, 0.24, z * 1.06], [0, 0, sx * 0.93]).use('wood').add(cyl(0.012, 0.016, 0.13, 5), WOOD_DARK, [sx * 0.96, 0.05, z * 1.1], [0, 0, -sx * 0.3]);
  }
  k.use('cloth').add(box(0.42, 0.05, 0.6), 0x8a5a48, [0, 0.03, 0.12]);
  k.use('snow').add(snowPad(0.2, 0.09, 1.02, index + 2, 5, 8), SNOW, [0, 0.99, 0]).add(drift(0.3, 0.13, index), SNOW, [-0.62, 0, -0.2]).add(drift(0.26, 0.1, index + 4), SNOW, [0.6, 0, -0.35]);
  k.use('bark', 0.5).add(cyl(0.026, 0.034, 1.12, 7), BARK, [0.78, 0.55, 0.62]).add(cyl(0.016, 0.02, 0.32, 6), BARK, [0.66, 1.05, 0.62], [0, 0, Math.PI / 2 + 0.12]);
  k.use('iron').add(cone(0.075, 0.05, 8), 0x3c4350, [0.55, 0.96, 0.62]).add(cyl(0.06, 0.066, 0.02, 8), 0x3c4350, [0.55, 0.8, 0.62]);
  for (let i = 0; i < 4; i++) k.add(cyl(0.006, 0.006, 0.14, 4), 0x3c4350, [0.55 + Math.cos(i * 1.571) * 0.052, 0.87, 0.62 + Math.sin(i * 1.571) * 0.052]);
  g.add(k.mesh());
  const lit = new Kit()
    .add(cyl(0.045, 0.045, 0.12, 9), 0xffe27a, [0.55, 0.87, 0.62], [0, 0, 0], 1, 0)
    .mesh(GLOW_MATERIAL, false);
  lit.name = 'glow';
  g.add(lit);
  return g;
}

export function campfire(): THREE.Mesh {
  const k = new Kit().use('stone').add(cyl(0.5, 0.54, 0.05, 16), 0x3b3633, [0, 0.025, 0], [0, 0, 0], 1, 0);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    const c = new THREE.Color(i % 3 ? STONE : 0x7d8493).multiplyScalar(0.8 + hash(i) * 0.3).getHex();
    k.use('stone', 0.35).add(rock(0.15 + hash(i * 2) * 0.03, 2, i * 3 + 1), c, [Math.cos(a) * 0.53, 0.07, Math.sin(a) * 0.53], [0, i, 0], [1, 0.85, 1], 0.3);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.3;
    // Burnt at the tips, where they lean together.
    log(k, 0.058, 0.56, [Math.cos(a) * 0.17, 0.2, Math.sin(a) * 0.17], [0, -a, -0.82], i, 0, i % 2 ? 0x6e4c38 : 0x7d5740, 8);
    k.use('coal').add(rock(0.062, 1, i, 0.3), 0x26262b, [Math.cos(a) * 0.03, 0.36, Math.sin(a) * 0.03]);
  }
  return k.mesh();
}

export function ropePost(): THREE.Mesh {
  const k = new Kit();
  log(k, 0.125, 0.98, [0, 0.47, 0], [0, 0, Math.PI / 2], 3, 0, 0x99704f, 14);
  for (let i = 0; i < 5; i++) k.use('rope').add(ring(0.142, 0.026, 20, 7), i % 2 ? 0xe0a53c : 0xd4952c, [0, 0.5 + i * 0.043, 0], [Math.PI / 2 + (i % 2 ? 0.05 : -0.04), 0, 0]);
  return k.add(cyl(0.024, 0.02, 0.22, 7), 0xd4952c, [0.14, 0.44, 0.08], [0.1, 0, 0.12])
    .use('iron').add(ring(0.045, 0.012, 12, 5), IRON, [0, 0.8, 0.15])
    .use('snow').add(snowPad(0.24, 0.1, 0.24, 2, 6, 6), SNOW, [0, 1.0, 0]).add(drift(0.3, 0.1, 2), SNOW, [0.03, 0, -0.03])
    .mesh();
}

export function signpost(): THREE.Mesh {
  const k = new Kit().use('bark', 0.3).add(cyl(0.045, 0.06, 1.5, 9), BARK, [0, 0.75, 0]).use('wood', 0.2);
  // An arrow board of two planks, nailed on.
  for (const s of [0, 1]) k.add(sheet(0.66, 0.045, 0.125, 6, 1, (p, u) => { if (u > 0.85) { if (s ? p.z > 0 : p.z < 0) p.x -= 0.1; } }), s ? WOOD : WOOD_PALE, [0.13, 1.25 + s * 0.13, 0.055], [Math.PI / 2, 0.02, 0.2 * 0], 1, 0.08);
  return k.use('iron').add(ball(0.014, 6, 4), IRON, [0, 1.38, 0.085]).add(ball(0.014, 6, 4), IRON, [0, 1.25, 0.085])
    .use('leather').add(box(0.3, 0.022, 0.006, 0), 0x5a3d2a, [0.14, 1.33, 0.08]).add(box(0.2, 0.022, 0.006, 0), 0x5a3d2a, [0.1, 1.24, 0.08])
    .use('snow').add(snowPad(0.6, 0.09, 0.09, 4, 7, 3), SNOW, [0.1, 1.47, 0.05]).add(snowPad(0.13, 0.09, 0.13, 7, 4, 4), SNOW, [0, 1.53, 0]).add(drift(0.25, 0.12, 5), SNOW, [0, 0, 0])
    .mesh();
}

export function wreck(): THREE.Mesh {
  // Broken cart: snapped frame, a spoked wheel and a torn sail of canvas.
  const k = new Kit().use('wood', 0.6)
    .add(box(1.1, 0.1, 0.14), WOOD_DARK, [0, 1.08, 0], [0.2, 0.4, 0.5])
    .add(box(0.11, 1.5, 0.11), WOOD, [-0.3, 0.75, 0.1], [0.12, 0, 0.2])
    .add(box(0.11, 1.3, 0.11), WOOD, [0.32, 0.65, -0.1], [-0.15, 0, -0.25])
    .add(box(0.9, 0.05, 0.16), WOOD_PALE, [0.1, 0.12, 0.35], [0.1, 0.5, 0.12]).add(box(0.7, 0.05, 0.14), WOOD, [-0.25, 0.1, -0.3], [0, -0.7, -0.1]);
  const wheel = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.35, 0.3, 0));
  const c = new THREE.Vector3(0.38, 0.36, 0.42);
  k.use('wood').add(ring(0.33, 0.035, 20, 6), WOOD, [c.x, c.y, c.z], [-0.35, 0.3, 0]).use('iron').add(ring(0.366, 0.012, 20, 4), IRON, [c.x, c.y, c.z], [-0.35, 0.3, 0]);
  for (let i = 0; i < 4; i++) {
    const q = new THREE.Euler().setFromRotationMatrix(wheel.clone().multiply(new THREE.Matrix4().makeRotationZ((i / 4) * Math.PI)));
    k.use('wood').add(cyl(0.02, 0.02, 0.64, 6), WOOD_PALE, [c.x, c.y, c.z], [q.x, q.y, q.z]);
  }
  k.use('iron').add(cyl(0.06, 0.06, 0.12, 10), IRON, [c.x, c.y, c.z], [Math.PI / 2 - 0.35, 0, -0.3]);
  k.use('cloth', 0.5).add(sheet(0.6, 0.02, 0.75, 6, 6, (p, u, v) => { p.y += Math.sin(u * 7 + v * 3) * 0.05 - v * v * 0.35; p.x += v * 0.12; if (v > 0.9) p.z -= hash(Math.round(u * 6)) * 0.2; }), 0xb9a88a, [-0.12, 1.08, 0.3], [0.5, 0.2, 0.35]);
  return k.use('snow').add(drift(0.55, 0.16, 6), SNOW, [-0.1, 0, 0]).mesh();
}

/** Snowy conifer: drooping, ragged skirts of branches. Planted by the hundred, so it stays light. */
export function pineGeometry(): THREE.BufferGeometry {
  const k = new Kit().use('bark').add(cyl(0.07, 0.13, 0.75, 7), 0x7a5640, [0, 0.35, 0]);
  const tiers = [[0.92, 0.74, 0.42], [0.8, 0.72, 0.84], [0.66, 0.68, 1.27], [0.5, 0.62, 1.7], [0.33, 0.56, 2.12]] as const;
  const points = 9;
  tiers.forEach(([r, h, y], i) => {
    // Alternate long and short points; the long ones hang lower, like loaded boughs.
    const g = new THREE.ConeGeometry(1, 1, points * 2, 2, true);
    g.userData = { wrap: [r * 5, h] };
    sculpt(g, (p) => {
      const d = Math.hypot(p.x, p.z);
      const t = 0.5 - p.y;
      if (d < 1e-4) {
        p.set(0, y + h, 0);
        return;
      }
      const a = Math.atan2(p.x, p.z);
      const j = Math.round((a / TAU) * points * 2 + points * 2) % (points * 2);
      const out = t > 0.75 ? (j % 2 ? 0.66 : 0.98 + hash(j + i * 7) * 0.2) : 0.62 + (j % 2 ? -0.05 : 0.05);
      const reach = r * out * (t > 0.75 ? 1 : 0.88);
      const top = t > 0.75 ? (j % 2 ? 0.12 : -0.08 - hash(j * 3 + i) * 0.1) : h * 0.52;
      p.set(Math.sin(a + i * 1.13) * reach, y + top, Math.cos(a + i * 1.13) * reach);
    });
    k.use('needles', 0.64).add(g, [0x4b7a66, 0x437260, 0x4f8069][i % 3]!, [0, 0, 0], [0, 0, 0], 1, 0.5);
  });
  return k.use('snow').add(cone(0.09, 0.2, 6), SNOW, [0, 2.68, 0], [0, 0, 0], 1, 0).add(drift(0.4, 0.12, 3), SNOW).geometry(0.45);
}

export function boulder(seed: number): THREE.Mesh {
  const r = 0.6 + hash(seed) * 0.12;
  return new Kit()
    .use('stone', 0.66).add(rock(r, 4, seed, 0.3), 0x98a1b5, [0, 0.4, 0], [0, seed, 0], [1, 1.12, 1], 0.35)
    .add(rock(r * 0.4, 3, seed + 3, 0.3), 0x8c95a9, [Math.cos(seed) * r * 0.85, 0.12, Math.sin(seed) * r * 0.85], [0, seed * 2, 0], 1, 0.3)
    .add(rock(r * 0.26, 2, seed + 5, 0.3), 0xa3abbd, [Math.cos(seed + 1.1) * r, 0.08, Math.sin(seed + 1.1) * r], [0, seed * 3, 0], 1, 0.3)
    .use('snow').add(drift(r * 1.25, 0.16, seed), SNOW)
    .mesh();
}

export function debris(): THREE.Mesh {
  const k = new Kit();
  for (let i = 0; i < 6; i++) {
    const row = i < 3 ? 0 : i < 5 ? 1 : 2;
    const col = i < 3 ? i - 1 : i < 5 ? i - 3.5 : 0;
    log(k, 0.115 + hash(i) * 0.02, 0.92 + hash(i * 3) * 0.16, [(hash(i * 5) - 0.5) * 0.1, 0.12 + row * 0.2, col * 0.25], [0, (hash(i * 7) - 0.5) * 0.35, (hash(i * 9) - 0.5) * 0.08], i + 4, row === 2 ? 0.72 : row === 1 ? 0.5 : 0.3, i % 2 ? 0x8f6549 : 0x7d5740, 10);
  }
  return k.use('bark').add(cyl(0.02, 0.035, 0.4, 6), 0x7d5740, [0.3, 0.42, 0.3], [0.9, 0, -0.4]).add(cyl(0.012, 0.02, 0.24, 5), 0x7d5740, [0.37, 0.58, 0.43], [0.3, 0, -0.9])
    .use('snow').add(snowPad(0.8, 0.12, 0.3, 3, 8, 5), SNOW, [-0.05, 0.68, 0], [0, 0.1, 0]).add(drift(0.56, 0.12, 9), SNOW)
    .mesh();
}

export function lanternString(): THREE.Group {
  const g = new THREE.Group();
  const k = new Kit();
  const lit = new Kit();
  for (const x of [-1, 1]) k.use('bark', 0.6).add(cyl(0.032, 0.045, 1.75, 8), BARK, [x, 0.87, 0]).use('rope').add(ring(0.045, 0.012, 10, 5), 0xc9a66c, [x, 1.6, 0], [Math.PI / 2, 0, 0]);
  const sag = (t: number): number => 1.62 - Math.sin(t * Math.PI) * 0.35;
  for (let i = 0; i < 12; i++) {
    const a = i / 12;
    const b = (i + 1) / 12;
    k.use('rope').add(cyl(0.007, 0.007, Math.hypot(2 / 12, sag(b) - sag(a)), 4), 0x6b5a44, [-1 + a + b, (sag(a) + sag(b)) / 2, 0], [0, 0, -Math.atan2(2 / 12, sag(b) - sag(a))]);
  }
  for (let i = 0; i < 6; i++) {
    const t = (i + 0.5) / 6;
    const y = sag(t) - 0.09;
    k.use('iron').add(cone(0.055, 0.035, 8), 0x3c4350, [-1 + t * 2, y + 0.075, 0]).add(cyl(0.04, 0.044, 0.014, 8), 0x3c4350, [-1 + t * 2, y - 0.055, 0]);
    lit.add(loft([[-0.05, 0.03, 0.03], [0, 0.056, 0.056], [0.055, 0.03, 0.03]], 9, 2), [0xffe27a, 0xff9a5c, 0x9fe8ff][i % 3] as number, [-1 + t * 2, y, 0], [0, 0, 0], 1, 0);
  }
  g.add(k.mesh(), lit.mesh(GLOW_MATERIAL, false));
  return g;
}

export function snowman(): THREE.Mesh {
  const lump = (r: number, s: number): THREE.BufferGeometry => sculpt(ball(r, 18, 12), (p) => p.multiplyScalar(0.92 + wobble(p.x * 7 + s, p.y * 7, p.z * 7) * 0.16));
  const k = new Kit().use('snow')
    .add(lump(0.37, 1), SNOW, [0, 0.32, 0]).add(lump(0.27, 5), SNOW, [0.01, 0.79, 0]).add(lump(0.2, 9), SNOW, [0, 1.16, 0.01]).add(drift(0.5, 0.12, 3), SNOW)
    .use('leather').add(cone(0.035, 0.24, 8), 0xe0762a, [0, 1.15, 0.29], [Math.PI / 2, 0, 0])
    .use('coal');
  for (const [x, y, z] of [[-0.07, 1.22, 0.18], [0.07, 1.22, 0.18], [0, 0.9, 0.265], [0, 0.78, 0.275], [0, 0.66, 0.265]] as const) k.add(rock(0.026, 1, x * 90 + y * 9), 0x2c2f38, [x, y, z]);
  k.use('knit').add(ring(0.18, 0.05, 18, 8), 0xc9434e, [0, 1.0, 0], [Math.PI / 2, 0, 0]).add(box(0.1, 0.28, 0.035), 0xc9434e, [0.1, 0.86, 0.23], [-0.15, 0.2, 0.1]);
  for (const s of [-1, 1]) k.use('bark').add(cyl(0.012, 0.02, 0.42, 5), 0x6e4c38, [s * 0.4, 0.92, 0.02], [0, 0, -s * 1.0]).add(cyl(0.008, 0.011, 0.13, 4), 0x6e4c38, [s * 0.56, 1.06, 0.02], [0, 0, -s * 0.3]);
  // An old bucket for a hat.
  return k.use('iron').add(cyl(0.13, 0.165, 0.2, 14), 0x7a8498, [0, 1.41, 0], [0.05, 0, 0.12]).add(ring(0.168, 0.012, 16, 5), 0x9aa4b6, [0.012, 1.315, 0], [Math.PI / 2, 0.12, 0]).mesh();
}

/** Grey, salt-bleached log with stubby branches (coast scenery). */
export function driftwoodGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  k.use('wood', 0.55).add(loft([[-0.98, 0.03, 0.03, 0.03], [-0.92, 0.12, 0.11, 0.02], [-0.4, 0.15, 0.14, -0.02], [0.2, 0.14, 0.15, 0.03], [0.8, 0.18, 0.17, 0], [0.95, 0.21, 0.18, 0], [0.97, 0.05, 0.05, 0]], 9, 1, (a, t) => 0.9 + 0.12 * Math.sin(a * 3 + t * 5) + wobble(a * 2, t * 9, 1) * 0.12), 0xb8ab9c, [0, 0.17, 0], [0, 0, Math.PI / 2 + 0.05]);
  k.add(cyl(0.03, 0.07, 0.6, 7), 0xa89c8c, [0.35, 0.4, 0.1], [0.5, 0, -0.6]).add(cyl(0.02, 0.055, 0.45, 7), 0xa89c8c, [-0.4, 0.36, -0.05], [-0.6, 0, 0.5]).add(cyl(0.015, 0.035, 0.3, 6), 0xa89c8c, [-0.92, 0.18, 0.18], [1.2, 0, 0.4]);
  return k.use('snow').add(snowPad(1.1, 0.08, 0.2, 8, 7, 2), SNOW, [0.05, 0.33, 0], [0, 0, 0.05]).geometry(0.4);
}

/** A fishing boat frozen in at the shore. */
export function boat(): THREE.Mesh {
  const k = new Kit();
  // Hull stations from stern to bow: half width at the rail, keel height.
  const half = (t: number): number => 0.62 * Math.pow(Math.max(0, 1 - Math.pow(Math.max(0, t - 0.25) / 0.75, 2.4)), 0.8) * (0.86 + 0.14 * Math.min(1, t * 4));
  const hull = new THREE.PlaneGeometry(1, 1, 14, 18);
  sculpt(hull, (p) => {
    const a = p.x * Math.PI; // across: rail to rail under the keel
    const t = p.y + 0.5;
    const w = half(t);
    const sheer = 0.52 + 0.24 * t * t;
    p.set(Math.sin(a) * w * (0.9 + 0.1 * Math.abs(Math.sin(a))), sheer - Math.pow(Math.cos(a), 0.7) * (sheer - 0.02 - 0.1 * t * t), -1.3 + t * 2.95 + (1 - Math.cos(a)) * 0.12 * t);
  });
  hull.userData = { wrap: [2, 2.9] };
  const ix = hull.index!;
  for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i + 1); ix.setX(i + 1, ix.getX(i + 2)); ix.setX(i + 2, a); }
  sculpt(hull, () => undefined);
  const flip = hull.getAttribute('normal').getY(9) > 0;
  if (flip) { for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i + 1); ix.setX(i + 1, ix.getX(i + 2)); ix.setX(i + 2, a); } sculpt(hull, () => undefined); }
  k.use('wood').add(hull, 0x3f79ad, [0, 0, 0], [0, 0, 0], 1, 0.25);
  k.add(box(1.02, 0.5, 0.06), 0x376c9c, [0, 0.3, -1.3]);
  // Deck, rail and rubbing strake.
  const n = 14;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const next = Math.min(1, (i + 1) / n);
    k.use('wood', 0.5).add(box(half(t) * 1.8 + 0.02, 0.03, 0.2), i % 2 ? WOOD : WOOD_PALE, [0, 0.46 + 0.22 * t * t, -1.3 + t * 2.95]);
    for (const s of [-1, 1]) {
      const x0 = half(i / n);
      const x1 = half(next);
      const y0 = 0.53 + 0.24 * (i / n) ** 2;
      const y1 = 0.53 + 0.24 * next ** 2;
      const v = new THREE.Vector3(s * (x1 - x0), y1 - y0, 2.95 / n);
      const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), v.clone().normalize()));
      k.use('plain', 0.75).add(box(0.065, 0.075, v.length() * 1.06), 0xefe9dc, [(s * (x0 + x1)) / 2, (y0 + y1) / 2, -1.3 + ((i + 0.5) / n) * 2.95], [e.x, e.y, e.z]);
    }
  }
  // Wheelhouse with real window openings, roof, lifebuoy, mast and rigging.
  k.use('wood').add(box(0.7, 0.62, 0.72), 0xefe9dc, [0, 0.84, -0.45]);
  for (const s of [-1, 1]) k.use('gloss').add(box(0.012, 0.2, 0.5), 0x35566e, [s * 0.35, 0.98, -0.45]).use('wood').add(box(0.03, 0.22, 0.03), 0xefe9dc, [s * 0.352, 0.98, -0.45]);
  k.use('gloss').add(box(0.54, 0.2, 0.012), 0x35566e, [0, 0.98, -0.086]).use('wood').add(box(0.03, 0.22, 0.03), 0xefe9dc, [0, 0.98, -0.085]);
  k.use('plain').add(box(0.88, 0.07, 0.92), 0xc5503f, [0, 1.18, -0.45]).use('snow').add(snowPad(0.84, 0.16, 0.88, 6, 7, 7), SNOW, [0, 1.28, -0.45]);
  icicles(k, -0.4, 0.4, 1.15, 0.0, 4, 'x', 6);
  k.use('plain').add(ring(0.12, 0.036, 18, 8), 0xe2603a, [0.37, 0.72, -0.45], [0, Math.PI / 2, 0]);
  for (let i = 0; i < 4; i++) k.add(box(0.08, 0.05, 0.085), 0xf4f1ea, [0.37, 0.72 + Math.sin(i * 1.571 + 0.78) * 0.12, -0.45 + Math.cos(i * 1.571 + 0.78) * 0.12], [i * -1.571 - 0.78, 0, 0]);
  k.use('wood').add(cyl(0.025, 0.04, 1.7, 8), WOOD_PALE, [0, 1.35, 0.35]).add(cyl(0.016, 0.022, 0.9, 7), WOOD_PALE, [0, 1.15, 0.72], [1.25, 0, 0]);
  for (const s of [-1, 1]) k.use('rope').add(cyl(0.006, 0.006, 1.65, 4), 0x6b5a44, [s * 0.26, 1.35, 0.33], [0, 0, s * 0.33]);
  k.use('cloth').add(sheet(0.34, 0.012, 0.2, 7, 2, (p, u) => { p.y += Math.sin(u * 7) * 0.025 * u; }), 0xe5b045, [0.19, 2.05, 0.35], [Math.PI / 2, 0, 0]);
  k.use('rope').add(ring(0.14, 0.028, 18, 6), 0xc9a66c, [-0.18, 0.62, 0.7], [Math.PI / 2, 0, 0]).add(ring(0.1, 0.028, 16, 6), 0xc9a66c, [-0.17, 0.66, 0.71], [Math.PI / 2, 0, 0]);
  return k.use('snow').add(drift(0.4, 0.1, 6), SNOW, [0.1, 0.58, 1.0]).add(drift(0.3, 0.08, 9), SNOW, [-0.2, 0.47, -1.05]).mesh();
}
