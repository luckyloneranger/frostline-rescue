// Jointed characters animated in code: run, shovel, shiver, wave for help, follow, warm up, cheer and
// collapse. Bodies are sculpted skins with knees and elbows; every limb section is one draw call.
import * as THREE from 'three';
import type { WorkerRole } from '../contracts';
import { strokeAt, strokePose, type StrokePose } from './dig';
import { Gait, HIP, KNEE, runShare, solveLeg, Spring, wrapAngle, type LegPose } from './gait';
import { ball, box, clamp01, cyl, ease, furRing, hash, Kit, loft, paint, ring, sculpt, wobble } from './kit';
import { heaveCurve, RopeHands } from './heave';
import { peoplePose, type PeoplePose } from './people';
import { surfaceMaterial } from './surfaces';

export type Pose = 'idle' | 'run' | 'dig' | 'help' | 'warm' | 'work' | 'stir' | 'cheer' | 'down' | 'ride' | 'sit' | PeoplePose;

export interface Outfit {
  readonly coat: number;
  readonly trim: number;
  readonly trousers: number;
  readonly scarf: number;
  readonly mitts: number;
  /** Who wears it. Left out: the hero's face. */
  readonly skin?: number;
  readonly hair?: number;
  readonly beard?: 'full' | 'moustache';
  readonly longHair?: boolean;
  readonly hat?: 'hood' | 'beanie' | 'trapper';
}

export const HERO_OUTFIT: Outfit = { coat: 0xe8792a, trim: 0x9a7350, trousers: 0x3f5674, scarf: 0x1fa596, mitts: 0x8a5a38 };
/** Colours for the equipped outfit cosmetics (keys from src/cosmetics/catalogue.ts). */
export const OUTFITS: Readonly<Record<string, Outfit>> = {
  'cos-outfit-glacier': { coat: 0x3f97c8, trim: 0xeaf3f8, trousers: 0x35506e, scarf: 0xf4f4f2, mitts: 0x5b7f9c },
  'cos-outfit-aurora': { coat: 0x2fa583, trim: 0xe4efe0, trousers: 0x443d6b, scarf: 0xa76bd8, mitts: 0x4d6e5c },
  'cos-outfit-midnight': { coat: 0x3d3f74, trim: 0xc3c9e6, trousers: 0x2a2b48, scarf: 0xf0a746, mitts: 0x55568a },
};
export const SURVIVOR_OUTFITS: readonly Outfit[] = [
  { coat: 0x7560b8, trim: 0xe9e1ee, trousers: 0x453e5a, scarf: 0xe8b84e, mitts: 0x9c86c8, skin: 0xe9b18c, hair: 0x6b3d24, longHair: true, hat: 'beanie' },
  { coat: 0x3d8c66, trim: 0xb59a78, trousers: 0x4d4238, scarf: 0xe07b50, mitts: 0x7a5638, skin: 0xd99f78, hair: 0x5a3b26, beard: 'full', hat: 'trapper' },
  { coat: 0xc24a72, trim: 0xf3e8e6, trousers: 0x423c56, scarf: 0x63bcdc, mitts: 0xe0a9ba, skin: 0xf1c09c, hair: 0xc98a45, longHair: true, hat: 'hood' },
  { coat: 0xcf9a34, trim: 0xe9dec6, trousers: 0x48536a, scarf: 0x4c68b8, mitts: 0x6d5136, skin: 0xa8714c, hair: 0x2c211d, beard: 'moustache', hat: 'beanie' },
];

const SKIN = 0xeeb790;
const HAIR = 0x5b3822;
const BOOT = 0x5a3f2e;
const INK = 0x2a2226;
const LEATHER = 0x6b4630;
const BRASS = 0xe0a850;
const STEEL = 0xaab6c4;
const shadeOf = (c: number, k: number): number => new THREE.Color(c).multiplyScalar(k).getHex();

/** Hat and hand tool for each job, so a worker's role reads at a glance. */
function jobHat(role: WorkerRole): Kit {
  const k = new Kit();
  // Crown of a cap that fits the skull.
  const cap = (h: number, r = 0.185): THREE.BufferGeometry => loft([[0.2, r, r * 1.06], [0.26, r * 1.02, r * 1.08], [0.2 + h * 0.7, r * 0.86, r * 0.92], [0.2 + h * 0.95, r * 0.45, r * 0.5], [0.2 + h, 0, 0]], 16, 2);
  switch (role) {
    case 'stoker': // leather cap with goggles pushed up
      k.use('leather').add(cap(0.19), 0x6a4632, [0, 0, -0.01], [-0.06, 0, 0])
        .add(sculpt(new THREE.CylinderGeometry(0.15, 0.17, 0.02, 18, 1), (p) => { p.z = p.z * 0.75 + 0.02; p.y -= Math.max(0, p.z) * 0.25; }), 0x55382a, [0, 0.25, 0.15])
        .add(ring(0.192, 0.014, 20), INK, [0, 0.285, -0.005], [Math.PI / 2 - 0.12, 0, 0]);
      goggles(k, 0.315, 0.165);
      return k;
    case 'cook': // tall pleated white hat
      return k.use('cloth').add(cyl(0.18, 0.175, 0.13, 20), 0xf6f3ec, [0, 0.28, -0.01], [-0.06, 0, 0], 1, 0.05)
        .add(loft([[0.33, 0.175, 0.175], [0.4, 0.23, 0.23], [0.5, 0.25, 0.24], [0.57, 0.17, 0.16], [0.59, 0, 0]], 24, 2, (a, t) => 1 + 0.07 * Math.sin(a * 9) * (1 - t * 0.6) + wobble(a, t * 3, 2) * 0.12), 0xffffff, [0.015, 0, -0.03], [-0.1, 0, -0.08], 1, 0.12);
    case 'builder': // yellow hard hat with ridges and a lamp
      return k.use('gloss').add(cap(0.21, 0.2), 0xf2b41c, [0, 0.015, -0.01], [-0.06, 0, 0])
        .add(sculpt(new THREE.CylinderGeometry(0.235, 0.24, 0.018, 24, 1), (p) => { if (p.z > 0) p.z *= 1.2; }), 0xe0a010, [0, 0.225, -0.005], [-0.04, 0, 0])
        .add(new THREE.TorusGeometry(0.196, 0.024, 6, 14, Math.PI), 0xffcb4a, [0, 0.222, -0.012], [0, Math.PI / 2, 0], [1.05, 1.0, 1.3]).add(new THREE.TorusGeometry(0.178, 0.014, 5, 12, Math.PI), 0xffcb4a, [0.07, 0.222, -0.012], [0, Math.PI / 2, 0], [1.05, 1.02, 1.3]).add(new THREE.TorusGeometry(0.178, 0.014, 5, 12, Math.PI), 0xffcb4a, [-0.07, 0.222, -0.012], [0, Math.PI / 2, 0], [1.05, 1.02, 1.3])
        .use('leather').add(ring(0.185, 0.01, 18), 0x4a3a30, [0, 0.12, 0.0], [0.25, 0, 0], [0.95, 1.05, 1]);
    case 'gatherer': // green wool cap with a lamp on a strap
      return k.use('knit').add(cap(0.2, 0.19), 0x4b8a52, [0, 0, -0.01], [-0.06, 0, 0]).add(ring(0.186, 0.03, 20, 8), 0x3a6e42, [0, 0.225, -0.005], [Math.PI / 2 - 0.06, 0, 0])
        .use('leather').add(ring(0.176, 0.012, 20), INK, [0, 0.3, -0.008], [Math.PI / 2 - 0.08, 0, 0])
        .use('iron').add(cyl(0.045, 0.04, 0.05, 14), 0x4a5262, [0, 0.31, 0.175], [Math.PI / 2 - 0.1, 0, 0])
        .use('gloss').add(cyl(0.036, 0.036, 0.054, 14), 0xfff4b8, [0, 0.31, 0.177], [Math.PI / 2 - 0.1, 0, 0], 1, 0);
  }
}

/** Brass goggles pushed up on the forehead. */
function goggles(k: Kit, y: number, z: number): void {
  for (const s of [-1, 1]) {
    k.use('copper').add(ring(0.05, 0.014, 18, 7), BRASS, [s * 0.062, y, z], [-0.5, s * 0.25, 0]);
    k.use('gloss').add(ball(0.049, 14, 8), 0x3fa9c8, [s * 0.06, y - 0.002, z - 0.006], [-0.5, s * 0.25, 0], [1, 1, 0.45], 0);
  }
  k.use('leather').add(box(0.03, 0.022, 0.02), INK, [0, y + 0.002, z + 0.012], [-0.5, 0, 0]);
}

/** Tools sit in the right hand: the grip is at (0, -0.17, 0.02) below the elbow. Shovels are held apart from it. */
function jobTool(role: WorkerRole): Kit | null {
  switch (role) {
    case 'stoker': {
      const k = new Kit();
      shovel(k, 0x6b7688, 0.8);
      return k;
    }
    case 'cook':
      return new Kit().use('wood').add(cyl(0.012, 0.014, 0.46, 8), 0xc79a68, [0.01, -0.36, 0.04], [0.1, 0, 0])
        .use('copper').add(loft([[-0.03, 0, 0], [-0.025, 0.035, 0.035], [0, 0.058, 0.058], [0.022, 0.064, 0.064], [0.02, 0.055, 0.055], [-0.01, 0.03, 0.03]], 14, 2), 0xd98a50, [0.01, -0.6, 0.06]);
    case 'builder':
      return new Kit().use('wood').add(loft([[-0.2, 0.018, 0.022], [-0.1, 0.015, 0.02], [0.1, 0.017, 0.022], [0.22, 0.02, 0.025]], 9, 2), 0xb98a58, [0.01, -0.17, 0.13], [Math.PI / 2, 0, 0])
        .use('iron').add(box(0.075, 0.16, 0.08), 0x8c97a8, [0.01, -0.17, 0.33]).add(cyl(0.045, 0.045, 0.05, 12), STEEL, [0.01, -0.27, 0.33]).add(cyl(0.03, 0.045, 0.04, 12), 0x8c97a8, [0.01, -0.235, 0.33]);
    default:
      return null;
  }
}

/** Snow shovel: ash shaft, D-grip and a curved steel blade. Lies along +z from the grip, scoop side up. */
function shovel(k: Kit, blade: number, size = 1): void {
  const tilt = Math.PI / 2;
  const along = (d: number): readonly [number, number, number] => [0, 0, d];
  k.use('wood').add(cyl(0.018, 0.018, 0.68, 9), 0xc0905c, along(0.12), [Math.PI - tilt, 0, 0]);
  k.use('leather').add(cyl(0.021, 0.021, 0.1, 9), INK, along(0.0), [Math.PI - tilt, 0, 0]);
  k.use('wood').add(ring(0.045, 0.012, 14, 6), 0x9c6d42, along(-0.26), [tilt, 0, 0]);
  k.use('iron').add(cyl(0.024, 0.021, 0.12, 9), 0x6b7688, along(0.42), [Math.PI - tilt, 0, 0]);
  const w = 0.36 * size;
  const g = sculpt(new THREE.BoxGeometry(w, 0.34 * size, 0.014, 8, 6, 1), (p) => {
    const u = (p.x / w) * 2;
    p.z -= u * u * 0.05 + Math.pow(Math.max(0, p.y / 0.17 + 0.1), 2) * 0.04;
    if (p.y < 0) p.y += u * u * 0.015;
  });
  k.use('iron').add(g, blade, along(0.62), [Math.PI - tilt, 0, 0], 1, 0);
  k.add(box(0.37 * size, 0.03, 0.02), 0xe2a33a, along(0.62 - 0.165 * size), [Math.PI - tilt, 0, 0]);
}

/** The bare head: face, ears, hair and beard. Looks along +z, sits on the neck at the origin. */
function headKit(o: Outfit): Kit {
  const skin = o.skin ?? SKIN;
  const hair = o.hair ?? HAIR;
  const k = new Kit();
  const face = sculpt(ball(0.155, 20, 14), (p) => {
    const y = p.y / 0.155;
    // Narrower jaw, fuller cheeks, flatter face, soft eye sockets.
    const jaw = y < 0 ? 1 - 0.24 * y * y : 1 - 0.04 * y;
    p.x *= jaw * 0.96;
    p.y *= y < 0 ? 1.16 : 1.04;
    if (p.z > 0) {
      p.z *= 0.98 - 0.05 * Math.max(0, y);
      const ex = Math.abs(Math.abs(p.x) - 0.055) / 0.04;
      const ey = Math.abs(p.y - 0.012) / 0.035;
      p.z -= 0.012 * Math.max(0, 1 - Math.hypot(ex, ey));
      const cx = Math.abs(Math.abs(p.x) - 0.075) / 0.05;
      const cy = Math.abs(p.y + 0.045) / 0.05;
      p.z += 0.008 * Math.max(0, 1 - Math.hypot(cx, cy));
      // Chin.
      p.z += 0.014 * Math.max(0, 1 - Math.hypot(p.x / 0.05, (p.y + 0.15) / 0.05));
    }
  });
  // Cold-flushed cheeks and a little shade under the brow.
  paint(face, (p) => {
    const cheek = p.z > 0 ? Math.max(0, 1 - Math.hypot((Math.abs(p.x) - 0.08) / 0.055, (p.y + 0.045) / 0.045)) : 0;
    return [1, 1 - cheek * 0.24, 1 - cheek * 0.22];
  });
  k.use('skin').add(face, skin, [0, 0.17, 0.01], [0, 0, 0], 1, 0.06);
  k.add(loft([[-0.03, 0.05, 0.05], [0.02, 0.055, 0.055], [0.07, 0.06, 0.055]], 12, 1), skin, [0, 0, 0]);
  // Nose.
  k.add(loft([[0.035, 0.009, 0.008, 0, 0], [0.01, 0.014, 0.018, 0, 0.006], [-0.015, 0.023, 0.024, 0, 0.014], [-0.027, 0.016, 0.014, 0, 0.01], [-0.031, 0, 0, 0, 0.004]], 10, 2), new THREE.Color(skin).lerp(new THREE.Color(0xd9705a), 0.22).getHex(), [0, 0.16, 0.152], [0, 0, 0], 1, 0);
  for (const s of [-1, 1]) {
    k.use('gloss').add(ball(0.027, 10, 7), 0xf7f3ee, [s * 0.054, 0.184, 0.136], [0, 0, 0], [1.08, 1.08, 0.7], 0)
      .add(ball(0.0185, 9, 7), 0x3a241b, [s * 0.052, 0.184, 0.1465], [0, 0, 0], [1, 1.12, 0.6], 0)
      .add(ball(0.0058, 5, 4), 0xffffff, [s * 0.052 + 0.007, 0.192, 0.1572], [0, 0, 0], 1, 0);
    // Upper lid and brow.
    k.use('skin').add(new THREE.SphereGeometry(0.0295, 10, 4, 0, Math.PI * 2, 0, Math.PI * 0.36), shadeOf(skin, 0.84), [s * 0.054, 0.187, 0.1345], [0.2, 0, -s * 0.06], [1.12, 1, 0.8], 0);
    k.use('fur').add(loft([[-0.03, 0.002, 0.004], [-0.012, 0.0075, 0.008], [0.012, 0.0085, 0.008], [0.03, 0.004, 0.004]], 7, 1), shadeOf(hair, 0.85), [s * 0.055, 0.229, 0.143], [0, s * 0.35, Math.PI / 2 + s * 0.1], 1, 0);
    k.use('skin').add(ball(0.03, 9, 7), shadeOf(skin, 0.95), [s * 0.148, 0.165, -0.005], [0, 0, 0], [0.45, 1.15, 0.8], 0);
  }
  // Mouth: a soft lower lip under a dark line.
  k.use('skin').add(ball(0.02, 9, 5), shadeOf(skin, 0.42), [0, 0.094, 0.141], [0, 0, 0], [1.35, 0.22, 0.5], 0).add(ball(0.017, 9, 5), 0xc9705f, [0, 0.086, 0.141], [0, 0, 0], [1.3, 0.38, 0.5], 0);
  // Hair hugs the skull and leaves the face free.
  k.use('fur').add(sculpt(ball(0.166, 15, 11), (p) => {
    if (p.z > 0.03 && p.y < 0.075) p.multiplyScalar(0.86);
    else p.multiplyScalar(0.98 + wobble(p.x * 26, p.y * 9, p.z * 26) * 0.09);
    if (p.y < -0.08) p.multiplyScalar(0.9);
  }), hair, [0, 0.185, -0.012]);
  if (o.longHair) for (const s of [-1, 1]) {
    k.add(loft([[0.17, 0.02, 0.03, s * 0.135, 0.03], [0.09, 0.034, 0.04, s * 0.148, 0.035], [0.0, 0.036, 0.036, s * 0.142, 0.055], [-0.08, 0.026, 0.026, s * 0.12, 0.085], [-0.13, 0.006, 0.006, s * 0.11, 0.09]], 9, 2, (a, t) => 1 + 0.12 * Math.sin(t * 24 + a)), hair);
  }
  if (o.beard === 'full') {
    k.add(sculpt(ball(0.13, 18, 12), (p) => {
      const rag = 0.94 + hash(Math.round(p.x * 60) + Math.round(p.y * 60) * 7) * 0.14;
      if (p.y > 0.02) p.y = 0.02 + (p.y - 0.02) * 0.25;
      // Leave room for the mouth.
      if (p.z > 0.06 && p.y > -0.045 && Math.abs(p.x) < 0.04) p.z -= 0.03;
      p.multiplyScalar(rag);
      p.y *= 1.22;
    }), hair, [0, 0.1, 0.042], [0, 0, 0], [1.04, 1, 0.94], 0.2);
  }
  if (o.beard) for (const s of [-1, 1]) {
    k.add(loft([[0, 0.012, 0.012], [0.025, 0.018, 0.016], [0.055, 0.012, 0.011, 0, -0.008], [0.075, 0.002, 0.002, 0, -0.016]], 8, 2), hair, [s * 0.002, 0.113, 0.155], [0, s * 0.25, -s * 1.95], 1, 0);
  }
  return k;
}

/** Own headgear, taken off while a job hat is worn. */
function hatKit(o: Outfit, hero: boolean): Kit {
  const k = new Kit();
  switch (o.hat ?? 'hood') {
    case 'beanie':
      k.use('knit').add(loft([[0.2, 0.18, 0.187], [0.27, 0.182, 0.19], [0.34, 0.15, 0.158], [0.385, 0.085, 0.09], [0.4, 0, 0]], 16, 2, (a) => 1 + 0.018 * Math.sin(a * 8)), o.scarf, [0, 0.02, 0.0], [-0.24, 0, 0])
        .add(ring(0.178, 0.032, 18, 7), shadeOf(o.scarf, 0.85), [0, 0.235, -0.045], [Math.PI / 2 - 0.24, 0, 0], [1, 1.04, 1.2])
        .use('fur').add(sculpt(ball(0.062, 12, 9), (p) => p.multiplyScalar(0.84 + hash(Math.round(p.x * 90) + Math.round(p.y * 90) * 3 + Math.round(p.z * 90) * 7) * 0.4)), o.trim, [0, 0.435, -0.11]);
      break;
    case 'trapper': {
      k.use('leather').add(loft([[0.2, 0.182, 0.19], [0.27, 0.186, 0.194], [0.35, 0.145, 0.152], [0.385, 0.06, 0.06], [0.39, 0, 0]], 18, 2), LEATHER, [0, 0.01, 0.01], [-0.2, 0, 0]);
      const tuft = (r: number, s: number): THREE.BufferGeometry => sculpt(ball(r, 14, 10), (p) => p.multiplyScalar(0.86 + hash(Math.round(p.x * 70) + Math.round(p.y * 70) * 3 + Math.round(p.z * 70) * 7 + s) * 0.3));
      k.use('fur').add(tuft(0.1, 1), o.trim, [0, 0.3, 0.12], [-0.3, 0, 0], [1.45, 0.7, 0.5]);
      for (const s of [-1, 1]) k.add(tuft(0.1, 3 + s), o.trim, [s * 0.165, 0.135, -0.005], [0, 0, s * 0.12], [0.42, 1.3, 0.85]);
      k.add(tuft(0.1, 8), o.trim, [0, 0.16, -0.165], [0, 0, 0], [1.4, 1.1, 0.4]);
      break;
    }
    default: {
      // Hood drawn up, with a deep ruff of fur round the face.
      k.use('cloth').add(sculpt(ball(0.212, 22, 15), (p) => {
        if (p.z > 0.075) p.z = 0.075 + (p.z - 0.075) * 0.1;
        if (p.z < -0.05) p.y += (p.z + 0.05) * -0.12;
        p.multiplyScalar(1 + (wobble(p.x * 13, p.y * 8, p.z * 13) - 0.5) * 0.06);
        if (p.y < -0.1) { p.x *= 0.84; p.z *= 0.9; }
      }), o.coat, [0, 0.185, -0.03], [0, 0, 0], [0.98, 1.06, 1.02]);
      // Hollow it: the dark lining shows round the face.
      k.use('fur').add(furRing(0.166, 0.05, 20, 3, 0.95), o.trim, [0, 0.172, 0.062], [Math.PI / 2 - 0.1, 0, 0], [0.98, 1, 1.12]);
      if (hero) {
        goggles(k, 0.352, 0.105);
        k.use('leather').add(ring(0.218, 0.013, 24), INK, [0, 0.265, -0.045], [Math.PI / 2 - 0.62, 0, 0]);
      }
    }
  }
  return k;
}

/** Padded parka to mid-thigh: stitched panels, zip, pockets, belt, scarf and fur hem. */
function torsoKit(o: Outfit, hero: boolean): Kit {
  const k = new Kit();
  const puff = (a: number, t: number): number => 1 + 0.028 * Math.abs(Math.sin(t * Math.PI * 6)) - 0.02 + 0.014 * Math.sin(a * 7 + t * 9) * (1 - t);
  k.use('cloth').add(loft([[0.3, 0.215, 0.185], [0.38, 0.205, 0.175], [0.5, 0.178, 0.152], [0.6, 0.188, 0.158], [0.7, 0.198, 0.152], [0.78, 0.165, 0.128], [0.83, 0.09, 0.085], [0.85, 0, 0]], 18, 2, puff), o.coat, [0, 0, 0], [0, 0, 0], 1, 0.16);
  k.use('fur').add(furRing(0.196, 0.038, 17, 5), o.trim, [0, 0.31, 0], [0, 0, 0], [1.06, 1, 0.93]);
  // Zip flap, pockets with flaps, shoulder patches.
  k.use('cloth').add(loft([[0.33, 0.026, 0.01, 0, 0.187], [0.5, 0.026, 0.01, 0, 0.157], [0.6, 0.026, 0.01, 0, 0.162], [0.7, 0.026, 0.01, 0, 0.158], [0.77, 0.02, 0.01, 0, 0.14]], 8, 2), shadeOf(o.coat, 0.78), [0, 0, 0], [0, 0, 0], 1, 0);
  for (const y of [0.42, 0.58, 0.68]) k.use('copper').add(cyl(0.011, 0.011, 0.012, 8), BRASS, [0, y, y < 0.5 ? 0.184 : 0.174], [Math.PI / 2, 0, 0], 1, 0);
  for (const s of [-1, 1]) {
    k.use('cloth').add(box(0.085, 0.085, 0.03), shadeOf(o.coat, 0.9), [s * 0.115, 0.4, 0.15], [-0.12, s * 0.5, 0]).add(box(0.095, 0.032, 0.036), shadeOf(o.coat, 0.76), [s * 0.116, 0.442, 0.149], [-0.12, s * 0.5, 0]);
  }
  k.use('leather').add(ring(0.176, 0.017, 20, 5), LEATHER, [0, 0.5, 0], [Math.PI / 2, 0, 0], [1.03, 0.88, 1.3]).use('copper').add(ring(0.024, 0.007, 4, 5), BRASS, [0, 0.5, 0.166], [0, 0, Math.PI / 4]);
  // Scarf: two loose turns and two hanging ends with fringes.
  k.use('knit').add(ring(0.112, 0.043, 18, 7), o.scarf, [0, 0.815, 0.005], [Math.PI / 2 + 0.1, 0.05, 0], [1.08, 1, 1.05]).add(ring(0.104, 0.036, 18, 6), shadeOf(o.scarf, 0.88), [0, 0.855, 0.006], [Math.PI / 2 - 0.06, -0.08, 0], [1.05, 1, 1]);
  for (const [x, len, tilt] of [[0.055, 0.2, 0.12], [0.095, 0.15, 0.24]] as const) {
    k.use('knit').add(loft([[0, 0.032, 0.02, 0, 0], [-len * 0.4, 0.036, 0.016, 0, 0.014], [-len, 0.04, 0.012, 0, 0.004]], 10, 2), x < 0.08 ? o.scarf : shadeOf(o.scarf, 0.9), [x, 0.8, 0.142], [-0.06, 0.1, tilt], 1, 0.1);
    for (let i = 0; i < 4; i++) k.use('rope').add(cyl(0.006, 0.004, 0.035, 4), o.scarf, [x + tilt * len + (i - 1.5) * 0.018, 0.8 - len - 0.014, 0.152], [0, 0, tilt], 1, 0);
  }
  if (hero) {
    // Pack frame on the back: straps over the shoulders and a bedroll under the load.
    for (const s of [-1, 1]) k.use('leather').add(loft([[0.52, 0.018, 0.008, s * 0.12, 0.142], [0.64, 0.018, 0.008, s * 0.112, 0.168], [0.75, 0.018, 0.009, s * 0.104, 0.152], [0.808, 0.018, 0.012, s * 0.1, 0.07], [0.81, 0.018, 0.012, s * 0.1, -0.04], [0.74, 0.018, 0.009, s * 0.1, -0.148]], 7, 2), LEATHER, [0, 0, 0], [0, 0, 0], 1, 0);
    k.use('cloth').add(cyl(0.062, 0.062, 0.36, 14), 0x71806a, [0, 0.42, -0.215], [0, 0, Math.PI / 2]);
    for (const s of [-1, 1]) k.use('leather').add(ring(0.065, 0.009, 14, 5), LEATHER, [s * 0.1, 0.42, -0.215], [0, Math.PI / 2, 0]).use('wood').add(cyl(0.012, 0.012, 0.44, 6), 0x9c6d42, [s * 0.13, 0.6, -0.19]);
    k.use('wood').add(box(0.3, 0.03, 0.02), 0x9c6d42, [0, 0.55, -0.195]).add(box(0.3, 0.03, 0.02), 0x9c6d42, [0, 0.72, -0.195]);
  }
  return k;
}

const ELBOW = 0.17;
/** Elbow to palm, where the two hands hold a shovel while digging, and how it lies in one hand. */
const PALM = 0.175;
const FRONT_HAND = 0.14;
const REAR_HAND = -0.23;
const CARRY = Math.PI / 2 - 1.15;
/** The body leans from the hips, not from the feet. */
const PIVOT = 0.34;
/** In these poses the legs are swung freely; in all others the feet stand on the ground. */
const LOOSE: ReadonlySet<Pose> = new Set<Pose>(['help', 'cheer', 'down', 'ride', 'sit', 'buried', 'scramble', 'thanks', 'huzzah']);
/** Jumps: the feet leave the ground with the body. */
const JUMPS: ReadonlySet<Pose> = new Set<Pose>(['cheer', 'thanks', 'huzzah']);

const V = new THREE.Vector3();
const HAND = new THREE.Vector3();
const POLE = new THREE.Vector3();
const AX = new THREE.Vector3();
const AY = new THREE.Vector3();
const M = new THREE.Matrix4();
const M2 = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const STROKE = strokePose();
const LEG: LegPose = { hipZ: 0, side: 0, thigh: 0, knee: 0 };

/** Bend an arm so its palm reaches `hand` (in body space), elbow toward `pole`; `w` blends from the pose it has. */
function reach(arm: THREE.Object3D, fore: THREE.Object3D, hand: THREE.Vector3, pole: THREE.Vector3, w: number): void {
  AY.copy(hand).sub(arm.position);
  const d = Math.min(ELBOW + PALM - 1e-3, Math.max(0.1, AY.length()));
  AY.normalize();
  const bend = Math.acos(Math.max(-1, Math.min(1, (d * d - ELBOW * ELBOW - PALM * PALM) / (2 * ELBOW * PALM))));
  // Axes of the bent arm: along shoulder to hand, and out toward the elbow.
  AX.copy(pole).addScaledVector(AY, -pole.dot(AY)).normalize();
  V.crossVectors(AY, AX);
  M.makeBasis(V, AY, AX);
  // The same axes for an arm hanging down and bent forward by `bend`.
  const off = Math.atan2(PALM * Math.sin(bend), ELBOW + PALM * Math.cos(bend));
  M2.makeBasis(V.set(1, 0, 0), AY.set(0, -Math.cos(off), Math.sin(off)), AX.set(0, -Math.sin(off), -Math.cos(off))).transpose();
  Q.setFromRotationMatrix(M.multiply(M2));
  arm.quaternion.slerp(Q, w);
  fore.rotation.x += (-bend - fore.rotation.x) * w;
}

function sleeve(o: Outfit): Kit {
  return new Kit().use('cloth').add(loft([[0.055, 0, 0], [0.045, 0.045, 0.045], [0.0, 0.079, 0.077], [-0.09, 0.073, 0.073], [-0.17, 0.067, 0.067], [-0.21, 0.045, 0.045], [-0.225, 0, 0]], 11, 2, (_a, t) => 1 + 0.045 * Math.abs(Math.sin(t * Math.PI * 4))), o.coat);
}

/** Forearm, fur cuff and a mitten with a thumb. `s` is -1 for the left. */
function forearm(o: Outfit, s: number): Kit {
  return new Kit().use('cloth').add(loft([[0.04, 0, 0], [0.03, 0.045, 0.045], [-0.02, 0.066, 0.066], [-0.08, 0.062, 0.064], [-0.125, 0.054, 0.056]], 11, 2, (_a, t) => 1 + 0.035 * Math.abs(Math.sin(t * Math.PI * 3))), o.coat)
    .use('fur').add(furRing(0.047, 0.026, 8, s + 4), o.trim, [0, -0.122, 0])
    .use('leather').add(loft([[-0.12, 0.034, 0.038], [-0.16, 0.041, 0.05], [-0.2, 0.039, 0.052], [-0.235, 0.028, 0.04], [-0.25, 0, 0]], 12, 2), o.mitts)
    .add(loft([[0, 0.014, 0.014], [0.03, 0.018, 0.018], [0.058, 0.013, 0.013], [0.066, 0, 0]], 8, 2), o.mitts, [-s * 0.022, -0.165, 0.034], [2.3, 0, 0]);
}

function thigh(o: Outfit): Kit {
  return new Kit().use('cloth').add(loft([[0.04, 0.085, 0.09], [-0.06, 0.09, 0.094], [-0.15, 0.074, 0.08], [-0.21, 0.066, 0.07], [-0.24, 0.03, 0.03]], 13, 2, (a, t) => 1 + 0.03 * Math.sin(a * 4 + t * 14)), o.trousers);
}

/** Shin tucked into a laced winter boot. */
function shin(o: Outfit): Kit {
  const k = new Kit().use('cloth').add(loft([[0.03, 0.05, 0.055], [-0.02, 0.07, 0.072], [-0.07, 0.066, 0.068], [-0.1, 0.06, 0.06]], 12, 2, (a, t) => 1 + 0.04 * Math.sin(a * 3 + t * 12)), o.trousers);
  k.use('leather').add(loft([[-0.075, 0.067, 0.07], [-0.12, 0.062, 0.068, 0, 0.002], [-0.155, 0.06, 0.08, 0, 0.014], [-0.18, 0.064, 0.112, 0, 0.036], [-0.205, 0.068, 0.124, 0, 0.042], [-0.215, 0.066, 0.12, 0, 0.042]], 12, 2), BOOT);
  k.use('plain').add(sculpt(new THREE.CylinderGeometry(1, 0.98, 0.026, 16, 1), (p) => { p.x *= 0.072 * (p.z > 0 ? 1.05 : 0.92); p.z = p.z * 0.128 + 0.042; }), 0x2f2724, [0, -0.222, 0], [0, 0, 0], 1, 0);
  k.use('fur').add(furRing(0.062, 0.024, 8, 6), o.trim, [0, -0.074, 0]);
  for (let i = 0; i < 3; i++) k.use('rope').add(cyl(0.005, 0.005, 0.05, 4), 0xd8c08e, [0, -0.115 - i * 0.022, 0.078 + i * 0.016], [0, 0, Math.PI / 2 + (i % 2 ? 0.3 : -0.3)], 1, 0);
  return k;
}

export class Figure {
  readonly root = new THREE.Group();
  /** Where carried goods are stacked (on the back). */
  readonly pack = new THREE.Group();
  /** Goods carried in both arms, in front of the body. */
  readonly hands = new THREE.Group();
  private job: WorkerRole | null = null;
  private jobParts: THREE.Mesh[] = [];
  pose: Pose = 'idle';
  /** 0 = healthy colours, 1 = frozen blue. */
  frost = 0;
  /** Clock (seconds) and amount 0..1 for the poses in people.ts. */
  readonly act = { t: 0, k: 0 };
  /** Turn of the head on top of the pose, for looking at someone (radians). */
  look = 0;
  readonly body = new THREE.Group();
  readonly head = new THREE.Group();
  readonly armL = new THREE.Group();
  readonly armR = new THREE.Group();
  readonly legL = new THREE.Group();
  readonly legR = new THREE.Group();
  readonly foreL = new THREE.Group();
  readonly foreR = new THREE.Group();
  readonly shinL = new THREE.Group();
  readonly shinR = new THREE.Group();
  private readonly hat: THREE.Mesh;
  private readonly tool: THREE.Mesh | null;
  private readonly material = surfaceMaterial(0xdcecff, 0.62);
  private readonly owned: THREE.BufferGeometry[] = [];
  /** Holding and yanking the rope, laid over the pose. */
  readonly ropeHands = new RopeHands(this);
  /** The rope is out: the free hand has it unless both are on the shovel. */
  roped = false;
  private phase = Math.random() * 6;
  private yaw = 0;
  /** How far it still has to turn: the head looks there first. */
  private turn = 0;
  private readonly gait = new Gait();
  /** Shovel, held apart from the arms so that both hands can work it. */
  private readonly wield = new THREE.Group();
  private readonly clod: THREE.Mesh | null = null;
  /** Position in the shovel stroke 0..1 (0 = strike) and the side of the hero to strike at; null runs at its own pace. */
  stroke: number | null = null;
  aim = 0;
  /** Bend of the load on the back, for goods stacked on it. */
  readonly sway = { x: 0, z: 0 };
  private u = 0.7;
  private digging = 0;
  private resting = 0;
  private still = 0;
  private loose = 0;
  private aimed = 0;
  private bent = 0;
  private tilted = 0;
  private lifted = 0;
  private readonly rock = new Spring(140, 8.5);
  private readonly tip = new Spring(140, 11);
  private readonly jar = new Spring(420, 17);
  private readonly loadX = new Spring(110, 8);
  private readonly loadZ = new Spring(110, 8);
  /** Eased joint angles of the plain poses: upper arms (x, z), elbows, legs, knees. */
  private readonly fk = new Float32Array(10);
  private readonly white = new THREE.Color(0xffffff);
  private readonly ice = new THREE.Color(0xa9d4ff);

  constructor(outfit: Outfit, hero: boolean) {
    this.root.add(this.body, this.wield);
    this.body.add(this.head, this.armL, this.armR, this.pack, this.hands);
    this.hands.position.set(0, 0.55, 0.34);
    this.root.add(this.legL, this.legR);
    const mk = (parent: THREE.Object3D, kit: Kit): THREE.Mesh => {
      const m = kit.mesh(this.material);
      this.owned.push(m.geometry);
      parent.add(m);
      return m;
    };

    mk(this.body, torsoKit(outfit, hero));
    this.head.position.set(0, 0.845, 0.005);
    mk(this.head, headKit(outfit));
    this.hat = mk(this.head, hatKit(outfit, hero));
    for (const [arm, fore, side] of [[this.armL, this.foreL, -1], [this.armR, this.foreR, 1]] as const) {
      arm.position.set(side * 0.19, 0.735, 0);
      mk(arm, sleeve(outfit));
      fore.position.set(0, -ELBOW, 0);
      arm.add(fore);
      mk(fore, forearm(outfit, side));
    }
    for (const [leg, low, side] of [[this.legL, this.shinL, -1], [this.legR, this.shinR, 1]] as const) {
      leg.position.set(side * 0.098, HIP, 0);
      leg.rotation.order = 'ZXY';
      mk(leg, thigh(outfit));
      low.position.set(0, -KNEE, 0);
      leg.add(low);
      mk(low, shin(outfit));
    }
    if (hero) {
      const k = new Kit();
      // Painted red: bare steel is lost against the snow.
      shovel(k, 0xd5402f, 1.15);
      this.tool = mk(this.wield, k);
      // Snow lifted on the blade.
      this.clod = mk(this.wield, new Kit().use('plain').add(sculpt(ball(0.17, 9, 6), (p) => p.multiplyScalar(0.82 + hash(Math.round(p.x * 40) + Math.round(p.z * 40) * 3 + Math.round(p.y * 40) * 7) * 0.4)), 0xf6fbff, [0, 0.07, 0.62], [0, 0, 0], [1.15, 0.62, 1.05], 0));
      this.clod.visible = false;
    } else this.tool = null;
    this.pack.position.set(0, 0.52, -0.29);
  }

  /** Dress for a job: hat and tool. */
  setJob(role: WorkerRole | null): void {
    if (role === this.job) return;
    this.job = role;
    for (const m of this.jobParts) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    this.jobParts = [];
    this.hat.visible = !role;
    if (!role) return;
    const hat = jobHat(role).mesh(this.material);
    // Pushed back off the brow, so the face still shows.
    hat.position.set(0, 0.022, 0.02);
    hat.rotation.x = -0.16;
    this.head.add(hat);
    this.jobParts.push(hat);
    const tool = jobTool(role)?.mesh(this.material);
    if (tool) {
      (role === 'stoker' ? this.wield : this.foreR).add(tool);
      this.jobParts.push(tool);
    }
  }

  /** Turn smoothly toward a world direction (x, z). About-turns are quicker. */
  face(x: number, z: number, dt: number, rate = 14): void {
    if (Math.hypot(x, z) < 1e-4) return;
    const diff = wrapAngle(Math.atan2(x, z) - this.yaw);
    this.yaw += diff * (1 - Math.exp(-(rate + Math.max(0, Math.abs(diff) - 1.6) * 5) * dt));
    this.turn = wrapAngle(Math.atan2(x, z) - this.yaw);
    this.root.rotation.y = this.yaw;
  }

  /** Something jars the whole body (the blade hits, snow gives way): 1 = a full strike. */
  jolt(k: number): void {
    this.jar.v += k * 2.2;
  }

  /** How hard it is slowing down (tiles/s shed in the last moment). */
  get braking(): number {
    return Math.max(0, -this.gait.surge);
  }

  /** Middle of the shovel blade in world space. */
  bladePoint(out: THREE.Vector3): THREE.Vector3 {
    return this.wield.localToWorld(out.set(0, 0.03, 0.66));
  }

  /** Local point on the back in world space, `up` tiles above the pack. */
  packPoint(up: number, out: THREE.Vector3): THREE.Vector3 {
    return this.pack.localToWorld(out.set(0, up, 0));
  }

  update(dt: number, speed: number, loaded: number, motion: boolean): void {
    this.ropeHands.off();
    const pace = this.pose === 'run' || this.pose === 'dig' ? 6 + speed * 3.4 : this.pose === 'work' ? 9 : this.pose === 'stir' ? 4.5 : 2.4;
    this.phase += dt * pace;
    const s = Math.sin(this.phase);
    const c = Math.cos(this.phase);
    const amp = motion ? 1 : 0.35;
    const digs = this.pose === 'dig';
    const gait = this.gait;
    this.digging = ease(this.digging, digs ? 1 : 0, digs ? 16 : 9, dt);
    gait.update(dt, this.root.position.x, this.root.position.z, this.yaw, this.root.scale.x, digs ? 1 : 0);
    // g: left foot ahead of the right (-1..1). r: how much it is a run.
    const g = gait.scissor * amp;
    const r = runShare(gait.speed) * gait.go;
    let legs = 0;
    let bodyY = 0;
    let lean = 0;
    let roll = 0;
    let aLx = 0;
    let aRx = 0;
    let aLz = -0.16;
    let aRz = 0.16;
    let twist = 0;
    let drop = 0;
    let shift = 0;
    let push = 0;
    let headX = 0;
    let headY = 0;
    let fall = 0;
    let sit = 0;
    /** Reaching poses keep their reach with reduced motion. */
    let full = this.pose === 'help' || this.pose === 'cheer';
    // Elbows (negative bends the hand up and forward) and knees.
    let eL = -0.3;
    let eR = -0.3;
    let kL = 0.06;
    let kR = 0.06;
    switch (this.pose) {
      case 'run':
        // The arms answer the legs, so they slow down and settle with them.
        eL = -0.75 - r * 0.4 - Math.max(0, -g) * 0.4;
        eR = this.tool ? -0.55 : -0.75 - r * 0.4 - Math.max(0, g) * 0.4;
        lean = 0.05 + r * (0.15 - loaded * 0.05);
        roll = g * 0.05;
        twist = g * (0.1 + r * 0.12);
        aLx = g * (0.45 + r * 0.6);
        aRx = this.tool ? -0.35 - g * 0.32 : -g * (0.45 + r * 0.6);
        break;
      case 'dig': {
        // Both hands work the shovel; see dig.ts for the stroke. Until they have hold of it, reach for it.
        eL = -0.75;
        eR = -0.6;
        aLx = -0.9;
        aRx = -0.5;
        break;
      }
      case 'help':
        // Both arms up, waving, with a hop.
        eL = eR = -0.12;
        kL = kR = 0.1 + Math.abs(s) * 0.2;
        aLx = Math.PI - 0.3;
        aRx = Math.PI - 0.3;
        aLz = -0.35 - s * 0.45;
        aRz = 0.35 - s * 0.45;
        bodyY = Math.abs(c) * 0.09;
        roll = s * 0.06;
        break;
      case 'warm':
        eL = eR = -0.75;
        lean = 0.1;
        aLx = -1.15 + Math.sin(this.phase * 2.2) * 0.06;
        aRx = -1.15 - Math.sin(this.phase * 2.2) * 0.06;
        aLz = 0.15;
        aRz = -0.15;
        bodyY = Math.abs(s) * 0.015;
        break;
      case 'work':
        // Hammer: slow lift, quick strike.
        eR = -0.35 - Math.max(0, s) * 0.5;
        eL = -0.9;
        aRx = -1.55 - Math.max(0, s) * 0.95 + Math.max(0, -s) * 0.35;
        aLx = -0.75;
        lean = 0.14 + s * 0.09;
        bodyY = Math.abs(s) * 0.02;
        break;
      case 'stir':
        eR = -0.25;
        eL = -0.9;
        aRx = -0.95 + s * 0.16;
        aRz = -0.1 + c * 0.3;
        aLx = -0.35;
        lean = 0.16;
        bodyY = (s + 1) * 0.008;
        break;
      case 'cheer':
        eL = eR = -0.1;
        kL = kR = Math.abs(Math.cos(this.phase * 1.7)) * 0.35;
        aLx = Math.PI;
        aRx = Math.PI;
        aLz = -0.4;
        aRz = 0.4;
        bodyY = Math.abs(Math.sin(this.phase * 1.7)) * 0.3;
        break;
      case 'ride':
        // Standing on the runners, knees soft, both hands on the reins.
        kL = 0.55 + s * 0.08;
        kR = 0.55 - s * 0.08;
        eL = eR = -0.45;
        aLx = aRx = -1.05 + s * 0.07;
        aLz = 0.12;
        aRz = -0.12;
        lean = 0.2;
        bodyY = Math.abs(s) * 0.03;
        break;
      case 'sit':
        sit = 1.05;
        kL = kR = 1.15;
        eL = eR = -0.8;
        aLx = -0.95 + s * 0.05;
        aRx = -0.95 - s * 0.05;
        bodyY = Math.abs(s) * 0.035;
        roll = s * 0.05;
        break;
      case 'buried':
      case 'scramble':
      case 'hug':
      case 'offer':
      case 'thanks':
      case 'greet':
      case 'huzzah':
        ({ legs, kL, kR, sit, aLx, aRx, aLz, aRz, eL, eR, bodyY, lean, roll, headY } = peoplePose(this.pose, this.act.t, this.act.k));
        full = true;
        break;
      case 'down':
        fall = 1;
        aLz = -1.1;
        aRz = 1.1;
        break;
      default: {
        // Breathing, weight from one leg to the other, and a look round now and then.
        const slow = Math.sin(this.phase * 0.27);
        const easy = gait.go < 0.5 ? 1 : 0;
        bodyY = s * 0.007;
        lean = 0.015 - s * 0.018;
        shift = clamp01(0.5 + slow * 1.6) * 0.06 - 0.03;
        roll = -shift * 1.1;
        drop = Math.abs(shift) * 0.25;
        aLx = s * 0.04 + g * 0.3;
        aRx = this.tool ? -0.3 : -s * 0.04 - g * 0.3;
        aLz -= 0.03 + s * 0.02;
        aRz += 0.03 + s * 0.02;
        headY = easy * (clamp01(Math.sin(this.phase * 0.43) * 3) - clamp01(Math.sin(this.phase * 0.37 + 2) * 3)) * 0.5;
        if (this.frost > 0.35 && motion) {
          // Cold: hunched, rubbing the hands together, stamping the feet.
          const rub = Math.sin(this.phase * 7);
          lean += 0.1;
          aLx = -0.95 + rub * 0.12;
          aLz = 0.42;
          eL = -1.25;
          if (!this.tool) {
            aRx = -0.95 - rub * 0.12;
            aRz = -0.42;
            eR = -1.25;
          }
          headY *= 0.4;
          if (Math.sin(this.phase * 1.3) > 0.2 && Math.sin((this.phase - dt * pace) * 1.3) <= 0.2) gait.stamp();
          if (Math.sin(this.phase * 1.3 + 2.6) > 0.2 && Math.sin((this.phase - dt * pace) * 1.3 + 2.6) <= 0.2) gait.stamp();
        }
      }
    }
    const holding = this.hands.children.length > 0;
    if (holding) {
      aLx = aRx = -1.15 + s * 0.05;
      aLz = 0.2;
      aRz = -0.2;
      eL = eR = -0.7;
    }
    if (this.jobParts[1]) this.jobParts[1].visible = !holding && this.pose !== 'cheer' && this.pose !== 'greet' && this.pose !== 'down';
    if (this.frost > 0.3 && this.pose !== 'down') roll += Math.sin(this.phase * 16) * 0.02 * amp;
    // Shovelling: the stroke is timed from outside for the hero; others keep their own steady beat.
    if (this.stroke !== null) this.u = this.stroke;
    else {
      const next = this.u + (digs ? dt / 0.95 : 0);
      if (next >= 1) this.jolt(1);
      this.u = next % 1;
    }
    const dug = strokeAt(this.u, STROKE);
    const w = this.digging;
    this.aimed = ease(this.aimed, this.aim, 9, dt);
    lean += (dug.lean * (0.55 + 0.45 * amp) - lean) * w;
    twist += (dug.twist * (1 - loaded * 0.45) * amp + this.aimed * 0.5 - twist) * w;
    roll += (g * 0.05 - roll) * w;
    drop += dug.drop * w;
    push = dug.push * w * amp;
    // Lean into a start and into bends, brace against a stop; the spring carries it a little past.
    const lunge = this.rock.step(Math.max(-0.34, Math.min(0.26, gait.surge * 0.13)) * amp, dt);
    const bank = this.tip.step(Math.max(-0.24, Math.min(0.24, gait.swerve * 0.1)) * amp, dt);
    const jar = this.jar.step(0, dt) * amp;
    // Hips: lowest over the planted foot, with a squash when braking or striking.
    drop += (0.012 + r * 0.03 + w * 0.02 + gait.weight * (0.012 + r * 0.022) * amp + Math.max(0, -lunge) * 0.22) + jar * 0.6;
    const hipY = HIP - drop + bodyY * amp;
    // Chin up a little, so faces show from the high camera.
    headX = -lean * 0.7 - (this.pose === 'down' ? 0 : 0.16) + lunge * 0.4 + jar * 1.2;
    headY += Math.max(-0.7, Math.min(0.7, this.turn * 0.8)) - twist * 0.8;
    const fk = this.fk;
    const flex = full ? 1 : 0.4 + 0.6 * amp;
    const set = (i: number, v: number): number => (fk[i] = ease(fk[i]!, v, 22, dt));
    // The upper arm gives way by half of what the elbow bends, so hands stay where the pose puts them.
    this.armL.rotation.set(set(0, (aLx - eL * 0.5) * flex), 0, set(1, aLz));
    this.armR.rotation.set(set(2, (aRx - eR * 0.5) * flex), 0, set(3, aRz));
    this.foreL.rotation.x = set(4, eL * flex);
    this.foreR.rotation.x = set(5, eR * flex);
    // Legs: a bent knee swings the thigh forward a little.
    set(6, (legs - kL * 0.4 - sit) * flex);
    set(7, (-legs - kR * 0.4 - sit) * flex);
    set(8, kL * flex);
    set(9, kR * flex);
    this.loose = ease(this.loose, LOOSE.has(this.pose) ? 1 : 0, 14, dt);
    // Jumping for joy takes the feet off the ground.
    const hop = JUMPS.has(this.pose) ? bodyY * amp : 0;
    for (const i of [0, 1] as const) {
      const leg = i ? this.legR : this.legL;
      const x = (i ? 0.098 : -0.098) + shift * 0.8;
      const free = this.loose;
      const p = solveLeg(gait.feet[i], x, hipY, push, 1 - gait.go, LEG);
      leg.position.set(x, hipY + (HIP + hop - hipY) * free, p.hipZ * (1 - free));
      leg.rotation.set(p.thigh + (fk[6 + i]! - p.thigh) * free, 0, p.side * (1 - free));
      (i ? this.shinR : this.shinL).rotation.x = p.knee + (fk[8 + i]! - p.knee) * free;
    }
    // Between the strike and the throw the body follows the shovel exactly; plain poses are eased in.
    const rate = 14 + w * 40;
    const body = this.body;
    const bend = (this.bent = ease(this.bent, lean, rate, dt)) + lunge - jar * 1.2;
    body.rotation.x = bend;
    body.rotation.y = ease(body.rotation.y, twist, 20 + w * 30, dt);
    body.rotation.z = (this.tilted = ease(this.tilted, roll * amp, 20, dt)) - bank;
    this.lifted = ease(this.lifted, hipY - HIP, 40, dt);
    body.position.set(shift + Math.sin(body.rotation.z) * PIVOT, this.lifted + PIVOT * (1 - Math.cos(bend)), push - Math.sin(bend) * PIVOT);
    this.head.rotation.x = ease(this.head.rotation.x, headX, 14, dt);
    this.head.rotation.y = ease(this.head.rotation.y, headY * amp + this.look, 9, dt);
    this.root.rotation.x = ease(this.root.rotation.x, fall * -1.35, 9, dt);
    this.root.rotation.order = 'YXZ';
    // The tower of goods lags behind the movement and swings back.
    const heavy = 0.4 + 0.6 * loaded;
    this.loadX.step(motion ? -gait.surge * 0.075 * heavy - clamp01(speed / 3) * 0.05 + gait.weight * r * 0.035 - jar * 0.8 - dug.lean * w * 0.12 : 0, dt);
    this.loadZ.step(motion ? gait.swerve * 0.075 * heavy + g * 0.05 * heavy : 0, dt);
    this.pack.rotation.x = -bend + this.loadX.x;
    this.pack.rotation.z = -body.rotation.z + this.loadZ.x;
    this.sway.x = this.loadZ.x * -0.35;
    this.sway.z = this.loadX.x * 0.35;
    this.ropeHands.on(this.roped && (this.pose === 'run' || this.pose === 'idle'), this.pose === 'idle' ? 1 : 0, dt);
    // After the rope: a yank takes both hands, and the shovel goes along in the right one.
    this.holdShovel(dt, w, 1 - heaveCurve(this.ropeHands.heave).weight, digs, dug, jar);
    if (this.tool) this.tool.visible = this.pose !== 'cheer' && this.pose !== 'offer' && this.pose !== 'down';
    this.material.color.lerpColors(this.white, this.ice, clamp01(this.frost) * 0.6);
  }

  /** Where the shovel is: carried in one hand, worked with both, or stood on while waiting. The hands follow. */
  private holdShovel(dt: number, digging: number, free: number, digs: boolean, dug: StrokePose, jar: number): void {
    const wield = this.wield;
    const w = digging * free;
    this.still = this.pose === 'idle' && this.gait.go < 0.1 && this.tool ? this.still + dt : 0;
    this.resting = ease(this.resting, this.still > 0.5 ? 1 : 0, this.still > 0 ? 7 : 16, dt);
    if (wield.children.length === 0) return;
    this.body.updateMatrix();
    this.armR.updateMatrix();
    this.foreR.updateMatrix();
    // Carried: lies in the right hand.
    M.multiplyMatrices(this.body.matrix, this.armR.matrix).multiply(this.foreR.matrix);
    wield.position.set(0.01, -0.17, 0.02).applyMatrix4(M);
    wield.quaternion.setFromRotationMatrix(M).multiply(Q.setFromEuler(E.set(CARRY, 0, 0)));
    const rest = this.resting * (1 - w) * free;
    if (rest > 0.01) {
      // Stood upright beside the boot, a hand on the shaft.
      wield.position.lerp(V.set(0.33, 0.8, 0.14), rest);
      wield.quaternion.slerp(Q.setFromEuler(E.set(Math.PI / 2 - 0.08, 0.1, 0, 'YXZ')), rest);
    }
    if (w > 0.01) {
      E.set(dug.pitch + jar * 0.6, dug.yaw + this.aimed, dug.roll, 'YXZ');
      Q.setFromEuler(E);
      // The stroke places the front hand; the shaft runs back from there.
      const c = Math.cos(this.aimed);
      const n = Math.sin(this.aimed);
      V.set(0, 0, -FRONT_HAND).applyQuaternion(Q);
      V.x += dug.x * c + dug.z * n;
      V.y += dug.y;
      V.z += dug.z * c - dug.x * n;
      wield.position.lerp(V, w);
      wield.quaternion.slerp(Q, w);
    }
    if (this.clod) {
      this.clod.visible = digs && dug.load > 0.05;
      this.clod.scale.setScalar(Math.max(0.01, dug.load));
    }
    if (w <= 0.01 && rest <= 0.01) return;
    // Hands onto the shaft, in the space of the leaning body.
    M2.copy(this.body.matrix).invert();
    wield.updateMatrix();
    wield.matrix.premultiply(M2);
    HAND.set(0, 0, REAR_HAND + (0.16 - REAR_HAND) * (1 - w)).applyMatrix4(wield.matrix);
    reach(this.armR, this.foreR, HAND, POLE.set(0.8, -0.7, -0.4), Math.max(w, rest));
    if (w <= 0.01) return;
    HAND.set(0, 0, FRONT_HAND).applyMatrix4(wield.matrix);
    reach(this.armL, this.foreL, HAND, POLE.set(-0.8, -0.8, -0.1), w);
  }

  dispose(): void {
    this.setJob(null);
    for (const g of this.owned) g.dispose();
    this.material.dispose();
  }
}
