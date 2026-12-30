// A grey wolf: sculpted body with a dark saddle, a thick ruff of fur, jointed legs and a bushy tail.
// Poses follow the sim's mode.
import * as THREE from 'three';
import type { WolfSnapshot } from '../contracts';
import { ball, clamp01, cone, ease, hash, Kit, loft, paint, ring, sculpt } from './kit';
import { surfaceMaterial } from './surfaces';

const FUR = 0x8d97a6;
const DARK = 0x4a5261;
const PALE = 0xe6e8ea;
const EYE = 0xf0b32c;
const NOSE = 0x23262e;

const mix = (a: number, b: number, k: number): readonly [number, number, number] => {
  const c = new THREE.Color(a).lerp(new THREE.Color(b), clamp01(k));
  return [c.r, c.g, c.b];
};
/** Coat colours: pale belly, grey flanks, dark back. `y` is height above the belly line, 0..1. */
const coat = (y: number, seed: number): readonly [number, number, number] => {
  const n = (hash(seed) - 0.5) * 0.22;
  return y + n < 0.4 ? mix(PALE, FUR, (y + n) / 0.4) : mix(FUR, DARK, (y + n - 0.45) / 0.4);
};

/** Locks of longer fur combed back along the body (-z), so the outline is ragged like a real pelt. */
function locks(k: Kit, n: number, at: (i: number) => { p: THREE.Vector3; out: THREE.Vector3; len: number; color: readonly [number, number, number] }): void {
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < n; i++) {
    const { p, out, len, color } = at(i);
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(up, out.normalize()));
    k.add(paint(cone(len * 0.3, len, 4), () => color), 0xffffff, [p.x, p.y, p.z], [e.x, e.y, e.z], [1, 1, 0.8], 0.2);
  }
}

export class Wolf {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly tail = new THREE.Group();
  private readonly legs: THREE.Group[] = [];
  private readonly knots: THREE.Mesh;
  private readonly material = surfaceMaterial(0xdcecff, 0.5);
  private readonly geos: THREE.BufferGeometry[] = [];
  private t = 0;
  private gait = 0;
  private speed = 0;
  private tie = 0;
  private started = false;

  /** `tint` recolours the coat (sled dogs). */
  constructor(tint = 0xffffff) {
    this.material.color.setHex(tint);
    const mk = (parent: THREE.Object3D, kit: Kit): THREE.Mesh => {
      const m = kit.mesh(this.material);
      this.geos.push(m.geometry);
      parent.add(m);
      return m;
    };
    this.root.add(this.body);
    this.body.add(this.head, this.tail);
    // Facing +z, like the people. Sections run from rump to neck and are laid down along z.
    const flat = [Math.PI / 2, 0, 0] as const;
    const trunk = loft([[-0.42, 0.03, 0.03, 0, -0.52], [-0.38, 0.1, 0.12, 0, -0.51], [-0.24, 0.125, 0.155, 0, -0.5], [-0.05, 0.118, 0.14, 0, -0.51], [0.12, 0.145, 0.185, 0, -0.49], [0.26, 0.14, 0.185, 0, -0.51], [0.36, 0.11, 0.14, 0, -0.56], [0.44, 0.08, 0.1, 0, -0.62]], 16, 2);
    // Before it is laid down, -z is up.
    const pelt = new Kit().use('fur').add(paint(trunk, (p) => coat((-p.z - 0.34) / 0.34, p.x * 91 + p.y * 37 + p.z * 53)), 0xffffff, [0, 0, 0], flat, 1, 0);
    locks(pelt, 74, (i) => {
      const t = (i % 37) / 37;
      const a = (hash(i * 1.7) - 0.5) * 4.2;
      const ruff = i < 48;
      const z = ruff ? 0.18 + t * 0.24 : -0.34 + t * 0.5;
      const r = ruff ? 0.15 - t * 0.035 : 0.115;
      const cy = ruff ? 0.5 + t * 0.09 : 0.5;
      const y = Math.cos(a) * r * 1.18;
      return {
        p: new THREE.Vector3(Math.sin(a) * r, cy + y, z),
        out: new THREE.Vector3(Math.sin(a) * 0.5, Math.cos(a) * 0.5, -1),
        len: ruff ? 0.12 + hash(i) * 0.06 : 0.09 + hash(i) * 0.04,
        color: coat((cy + y - 0.34) / 0.34, i),
      };
    });
    mk(this.body, pelt);

    this.head.position.set(0, 0.68, 0.42);
    const h = new Kit().use('fur');
    const skull = loft([[-0.1, 0.05, 0.06], [-0.05, 0.098, 0.095], [0.03, 0.108, 0.1], [0.1, 0.085, 0.082, 0, 0.01], [0.15, 0.052, 0.055, 0, 0.028], [0.23, 0.043, 0.044, 0, 0.034], [0.28, 0.034, 0.034, 0, 0.032], [0.3, 0, 0, 0, 0.03]], 16, 2);
    h.add(paint(skull, (p) => {
      // Dark crown, pale cheeks and muzzle sides, dark bridge of the nose.
      const top = -p.z / 0.1;
      const n = (hash(p.x * 71 + p.y * 33) - 0.5) * 0.2;
      return top + n > 0.25 ? mix(FUR, DARK, (top + n - 0.25) * 1.3 * (p.y > 0.12 ? 0.8 : 1)) : mix(PALE, FUR, top + n + (p.y < 0.02 ? 0.6 : 0.1));
    }), 0xffffff, [0, 0.01, 0], flat, 1, 0);
    h.use('skin').add(loft([[0.08, 0.05, 0.02], [0.18, 0.036, 0.017], [0.255, 0.024, 0.012], [0.265, 0, 0]], 9, 1), 0x5a4a4c, [0, -0.052, 0], [Math.PI / 2 + 0.05, 0, 0]);
    h.use('gloss').add(ball(0.026, 9, 7), NOSE, [0, 0.0, 0.295], [0, 0, 0], [1.1, 0.85, 0.8], 0);
    for (const s of [-1, 1]) {
      const ear = sculpt(new THREE.ConeGeometry(0.052, 0.15, 9, 2), (p) => { p.z *= p.z > 0 ? 0.15 : 0.6; });
      h.use('fur').add(ear, DARK, [s * 0.066, 0.135, -0.03], [-0.12, s * 0.35, s * -0.2]).add(new THREE.ConeGeometry(0.032, 0.11, 6), 0xb59a92, [s * 0.066, 0.125, -0.022], [-0.12, s * 0.35, s * -0.2], [1, 1, 0.3], 0);
      h.use('gloss').add(ball(0.0215, 9, 7), NOSE, [s * 0.054, 0.045, 0.108], [0, s * 0.5, -s * 0.35], [1.25, 0.72, 0.7], 0)
        .add(ball(0.017, 9, 7), EYE, [s * 0.055, 0.046, 0.1135], [0, s * 0.5, -s * 0.35], [1.1, 0.8, 0.7], 0).add(ball(0.0075, 6, 5), 0x14161c, [s * 0.056, 0.046, 0.1245], [0, 0, 0], 1, 0);
      h.use('fur').add(loft([[-0.035, 0.004, 0.006], [0, 0.012, 0.014], [0.035, 0.005, 0.006]], 7, 1), DARK, [s * 0.055, 0.068, 0.108], [0, s * 0.45, Math.PI / 2 + s * 0.42], 1, 0);
      locks(h, 9, (i) => ({
        p: new THREE.Vector3(s * (0.09 - (i % 3) * 0.012), -0.055 + i * 0.013, 0.02 - (i % 3) * 0.03),
        out: new THREE.Vector3(s * 0.8, -0.35, -1),
        len: 0.09 + hash(i) * 0.03,
        color: mix(PALE, FUR, i / 10),
      }));
    }
    mk(this.head, h);
    this.tail.position.set(0, 0.55, -0.4);
    const brush = new Kit().use('fur').add(paint(loft([[0.03, 0.03, 0.03], [-0.06, 0.045, 0.045], [-0.18, 0.075, 0.075, 0, 0.02], [-0.3, 0.07, 0.07, 0, 0.03], [-0.4, 0.035, 0.035, 0, 0.02], [-0.45, 0, 0, 0, 0.01]], 11, 2), (p) => (p.y < -0.34 ? mix(DARK, DARK, 0) : coat(0.55 - p.z * 3, p.x * 80 + p.y * 31))), 0xffffff, [0, 0, 0], flat, 1, 0);
    locks(brush, 16, (i) => ({
      p: new THREE.Vector3(Math.sin(i * 2.4) * 0.05, Math.cos(i * 2.4) * 0.05 - 0.02, -0.12 - (i / 16) * 0.24),
      out: new THREE.Vector3(Math.sin(i * 2.4) * 0.35, Math.cos(i * 2.4) * 0.35, -1),
      len: 0.11,
      color: coat(0.6 + Math.cos(i * 2.4) * 0.35, i),
    }));
    mk(this.tail, brush);
    for (const [x, z] of [[-0.09, 0.27], [0.09, 0.27], [-0.085, -0.27], [0.085, -0.27]] as const) {
      const g = new THREE.Group();
      g.position.set(x, 0.42, z);
      // Straight forelegs; hind legs with a strong thigh and a hock that bends back.
      const leg = z > 0
        ? loft([[0.09, 0.02, 0.03], [0.04, 0.062, 0.085], [-0.08, 0.05, 0.062], [-0.2, 0.034, 0.038, 0, 0.004], [-0.31, 0.029, 0.032], [-0.375, 0.034, 0.045, 0, 0.018], [-0.41, 0.038, 0.058, 0, 0.032], [-0.42, 0.034, 0.052, 0, 0.032]], 11, 2)
        : loft([[0.1, 0.02, 0.03], [0.04, 0.07, 0.11, 0, 0.01], [-0.08, 0.058, 0.09, 0, 0.022], [-0.18, 0.036, 0.045, 0, -0.03], [-0.25, 0.027, 0.032, 0, -0.062], [-0.35, 0.027, 0.031, 0, -0.03], [-0.41, 0.037, 0.056, 0, -0.002], [-0.42, 0.033, 0.05, 0, -0.002]], 11, 2);
      const kit = new Kit().use('fur').add(paint(leg, (p) => mix(FUR, PALE, -p.y * 2.4 + (hash(p.x * 63 + p.y * 41) - 0.5) * 0.25)), 0xffffff, [0, 0, 0], [0, 0, 0], 1, 0);
      for (let i = -1; i <= 1; i++) kit.use('gloss').add(cone(0.007, 0.026, 4), NOSE, [i * 0.018, -0.412, (z > 0 ? 0.088 : 0.054)], [1.9, 0, 0], 1, 0);
      mk(g, kit);
      this.body.add(g);
      this.legs.push(g);
    }
    // Rope wound round it once it is caught.
    const r = new Kit().use('rope');
    for (const [z, y] of [[0.18, 0], [0.13, 0.12], [0, 0.4], [-0.04, 0.3], [-0.17, -0.3], [-0.22, -0.2]] as const) r.add(ring(0.2, 0.024, 20, 7), 0xe0a53c, [0, 0.49, z], [y * 0.4, 0, y], [0.92, 1.08, 1]);
    this.knots = mk(this.body, r);
    this.knots.visible = false;
    this.root.scale.setScalar(1.3);
  }

  /** x and z are already blended between steps. */
  update(w: WolfSnapshot, x: number, z: number, dt: number, motion: boolean): void {
    const p = this.root.position;
    if (dt > 0 && this.started) this.speed = ease(this.speed, Math.hypot(x - p.x, z - p.z) / dt, 10, dt);
    this.t += dt;
    this.gait += dt * Math.min(24, 5 + this.speed * 4);
    const leap = w.mode === 'leap';
    p.set(x, 0, z);
    const yaw = Math.atan2(w.facing.x, w.facing.y);
    const turn = Math.atan2(Math.sin(yaw - this.root.rotation.y), Math.cos(yaw - this.root.rotation.y));
    this.root.rotation.y = this.started ? this.root.rotation.y + turn * (1 - Math.exp(-(leap ? 30 : 9) * dt)) : yaw;
    this.started = true;
    const k = motion ? 1 : 0.3;
    const amp = clamp01(this.speed / 1.5) * k;
    const crouch = w.mode === 'crouch' ? 1 : 0;
    const down = w.mode === 'dizzy' || w.mode === 'caught' || w.mode === 'rest' ? 1 : 0;
    this.body.position.y = ease(this.body.position.y, leap ? 0.28 : down ? -0.2 : crouch ? -0.14 : Math.abs(Math.sin(this.gait)) * 0.05 * amp, 16, dt);
    this.body.rotation.x = ease(this.body.rotation.x, leap ? -0.12 : crouch ? 0.16 : 0, 14, dt);
    this.body.rotation.z = ease(this.body.rotation.z, w.mode === 'caught' ? Math.sin(this.t * 9) * 0.09 * k : 0, 14, dt);
    // Trembles before it leaps: the cue to step aside.
    this.body.position.x = crouch ? Math.sin(this.t * 55) * 0.018 * k : 0;
    this.head.rotation.x = ease(this.head.rotation.x, crouch ? 0.2 : w.mode === 'dizzy' ? 0.35 : w.mode === 'rest' ? 0.25 : 0, 10, dt);
    this.head.rotation.z = ease(this.head.rotation.z, w.mode === 'dizzy' ? Math.sin(this.t * 6) * 0.45 * k : 0, 10, dt);
    this.tail.rotation.x = ease(this.tail.rotation.x, leap ? 0.2 : crouch ? 0.7 : down ? 0.4 : 0.15, 8, dt);
    this.tail.rotation.y = Math.sin(this.t * (crouch ? 12 : 4)) * 0.3 * k;
    this.legs.forEach((g, i) => {
      const front = i < 2;
      const to = leap ? (front ? -1.1 : 1.1) : down ? (front ? -1.35 : 1.2) : crouch ? (front ? -0.55 : 0.5) : Math.sin(this.gait + (i === 1 || i === 2 ? Math.PI : 0)) * 0.7 * amp;
      g.rotation.x = ease(g.rotation.x, to, 20, dt);
    });
    this.tie = ease(this.tie, w.mode === 'caught' ? 1 : 0, 9, dt);
    this.knots.visible = this.tie > 0.02;
    this.knots.scale.setScalar(1 + (1 - this.tie) * 1.6);
  }

  dispose(): void {
    for (const g of this.geos) g.dispose();
    this.material.dispose();
  }
}
