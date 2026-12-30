// A wolf built from the modelling kit: low grey body, big head, bushy tail. Poses follow the sim's mode.
import * as THREE from 'three';
import type { WolfSnapshot } from '../contracts';
import { ball, box, clamp01, cyl, ease, Kit, rimMaterial, ring } from './kit';

const FUR = 0x5f7391;
const DARK = 0x33435e;
const PALE = 0xdfe9f5;
const EYE = 0xffc93c;

export class Wolf {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly tail = new THREE.Group();
  private readonly legs: THREE.Group[] = [];
  private readonly knots: THREE.Mesh;
  private readonly material = rimMaterial(0xdcecff, 0.8);
  private readonly geos: THREE.BufferGeometry[] = [];
  private t = 0;
  private gait = 0;
  private speed = 0;
  private tie = 0;
  private started = false;

  constructor() {
    const mk = (parent: THREE.Object3D, kit: Kit): THREE.Mesh => {
      const m = kit.mesh(this.material);
      this.geos.push(m.geometry);
      parent.add(m);
      return m;
    };
    this.root.add(this.body);
    this.body.add(this.head, this.tail);
    // Facing +z, like the people.
    mk(this.body, new Kit()
      .add(ball(0.25, 14, 10), FUR, [0, 0.5, 0.2], [0, 0, 0], [0.95, 1, 1.05])
      .add(ball(0.21, 14, 10), FUR, [0, 0.47, -0.2], [0, 0, 0], [0.9, 0.95, 1.3])
      .add(ball(0.17, 12, 8), PALE, [0, 0.41, 0.31], [0, 0, 0], [0.95, 1, 0.8], 0.05)
      .add(ball(0.17, 12, 8), DARK, [0, 0.63, 0], [0, 0, 0], [0.7, 0.5, 2]));
    this.head.position.set(0, 0.68, 0.42);
    const h = new Kit()
      .add(ball(0.2, 14, 10), FUR, [0, 0, 0], [0, 0, 0], [1.05, 0.95, 1])
      .add(ball(0.11, 12, 8), PALE, [0, -0.05, 0.19], [0, 0, 0], [0.85, 0.75, 1.35], 0.05)
      .add(ball(0.045, 8, 6), 0x1a2233, [0, -0.01, 0.345], [0, 0, 0], 1, 0);
    for (const s of [-1, 1]) {
      h.add(new THREE.ConeGeometry(0.075, 0.2, 5), DARK, [s * 0.115, 0.2, -0.03], [-0.1, 0, s * -0.18])
        .add(ball(0.035, 8, 6), EYE, [s * 0.085, 0.045, 0.165], [0, 0, 0], [1, 0.8, 0.7], 0)
        .add(ball(0.015, 6, 5), 0x1a2233, [s * 0.085, 0.045, 0.19], [0, 0, 0], 1, 0)
        .add(box(0.095, 0.025, 0.03), DARK, [s * 0.085, 0.09, 0.165], [0, 0, s * 0.35]);
    }
    mk(this.head, h);
    this.tail.position.set(0, 0.55, -0.42);
    mk(this.tail, new Kit().add(ball(0.11, 10, 8), FUR, [0, 0, -0.16], [0, 0, 0], [0.8, 0.8, 1.9]).add(ball(0.075, 8, 6), PALE, [0, 0, -0.36], [0, 0, 0], [0.8, 0.8, 1.3]));
    for (const [x, z] of [[-0.13, 0.27], [0.13, 0.27], [-0.12, -0.3], [0.12, -0.3]] as const) {
      const g = new THREE.Group();
      g.position.set(x, 0.38, z);
      mk(g, new Kit().add(cyl(0.065, 0.05, 0.34, 8), FUR, [0, -0.17, 0]).add(ball(0.065, 8, 6), PALE, [0, -0.34, 0.025], [0, 0, 0], [1, 0.6, 1.3]));
      this.body.add(g);
      this.legs.push(g);
    }
    // Rope wound round it once it is caught.
    const r = new Kit();
    for (const [z, y] of [[0.16, 0], [0, 0.4], [-0.16, -0.3]] as const) r.add(ring(0.27, 0.04, 18), 0xffa51f, [0, 0.48, z], [y * 0.4, 0, y]);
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
