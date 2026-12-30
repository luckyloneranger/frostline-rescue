// The hero's part of the rope: one hand holds it while walking, and both hands yank when a loop
// closes. Laid over whatever the body is already doing and taken off again before the next frame, so
// it needs to know nothing about the gait and never blocks control.
import * as THREE from 'three';
import { clamp01, ease } from './kit';

export interface Joints {
  readonly body: THREE.Object3D;
  readonly head: THREE.Object3D;
  readonly armL: THREE.Object3D;
  readonly armR: THREE.Object3D;
  readonly foreL: THREE.Object3D;
  readonly foreR: THREE.Object3D;
  readonly legL: THREE.Object3D;
  readonly legR: THREE.Object3D;
  readonly shinL: THREE.Object3D;
  readonly shinR: THREE.Object3D;
}

const smooth = (a: number, b: number, v: number): number => {
  const k = clamp01((v - a) / (b - a));
  return k * k * (3 - 2 * k);
};

/** The yank over its length 0..1: how much it takes over, and the pull from reaching out (0) to hauled in (1). */
export function heaveCurve(k: number): { readonly weight: number; readonly pull: number } {
  if (k <= 0 || k >= 1) return { weight: 0, pull: 0 };
  // Reach, throw the weight back, one small bounce, let go.
  return { weight: smooth(0, 0.1, k) * (1 - smooth(0.78, 1, k)), pull: smooth(0.12, 0.6, k) * (1 + 0.18 * Math.sin(clamp01((k - 0.6) / 0.25) * Math.PI)) };
}

/** Where the rope sits: in the left mitten, or on the belt while both hands are on the shovel. */
const PALM = new THREE.Vector3(0, -0.2, 0.02);
const BELT = new THREE.Vector3(-0.2, 0.47, -0.08);

export class RopeHands {
  /** 0..1 through a yank; 0 = none. */
  heave = 0;
  /** 1 while the rope is in the hand, easing to 0 when it hangs from the belt. */
  private held = 0;
  /** Turn from the way the hero faces to the loop. */
  private turn = 0;
  private readonly undo: [o: THREE.Object3D, x: number, y: number, z: number, down: number][] = [];
  private readonly v = new THREE.Vector3();

  constructor(private readonly j: Joints) {
    // Turn first, then lean, so the hero leans away from the loop and not from where the feet point.
    j.body.rotation.order = 'YXZ';
  }

  /** Start of a yank toward world direction (x, z). */
  aim(x: number, z: number, yaw: number): void {
    const a = Math.atan2(x, z) - yaw;
    this.turn = Math.max(-1.15, Math.min(1.15, Math.atan2(Math.sin(a), Math.cos(a))));
  }

  /** Take last frame's overlay off again. Call before the pose is worked out. */
  off(): void {
    for (const [o, x, y, z, down] of this.undo) {
      o.rotation.x -= x;
      o.rotation.y -= y;
      o.rotation.z -= z;
      o.position.y -= down;
    }
    this.undo.length = 0;
  }

  /** Lay the overlay on. `carry`: the free hand has the rope. `still`: 0 while walking, 1 standing. */
  on(carry: boolean, still: number, dt: number): void {
    this.held = ease(this.held, carry ? 1 : 0, 12, dt);
    const { j } = this;
    const { weight: w, pull: p } = heaveCurve(this.heave);
    const hold = this.held * (1 - w);
    // Arm trailing behind, so the rope reads as towed.
    if (hold > 0.01) {
      this.to(j.armL, 0.62 + (j.armL.rotation.x - 0.62) * 0.25, 0, -0.3, hold);
      this.to(j.foreL, -0.3, 0, 0, hold);
    }
    if (w <= 0) return;
    const arm = -1.35 + p * 1.75;
    const elbow = -0.12 - p * 1.75;
    this.to(j.body, 0.3 - p * 0.78, this.turn, 0, w);
    this.add(j.body, 0, 0, 0, -0.05 * w);
    this.to(j.head, 0.05 + p * 0.3, 0, 0, w);
    this.to(j.armL, arm, 0, 0.3 - p * 0.35, w);
    this.to(j.armR, arm + 0.12, 0, -0.3 + p * 0.35, w);
    this.to(j.foreL, elbow, 0, 0, w);
    this.to(j.foreR, elbow, 0, 0, w);
    // Feet planted wide, only when they are not busy walking.
    const plant = w * still;
    if (plant <= 0.01) return;
    this.to(j.legL, -0.62, 0, -0.1, plant);
    this.to(j.legR, 0.42, 0, 0.1, plant);
    this.to(j.shinL, 0.5, 0, 0, plant);
    this.to(j.shinR, 0.25, 0, 0, plant);
  }

  /** The point the rope is tied to, in world space. */
  grip(out: THREE.Vector3): THREE.Vector3 {
    const k = Math.max(this.held, heaveCurve(this.heave).weight);
    this.j.body.updateWorldMatrix(true, true);
    this.j.body.localToWorld(out.copy(BELT));
    return out.lerp(this.j.foreL.localToWorld(this.v.copy(PALM)), k);
  }

  private to(o: THREE.Object3D, x: number, y: number, z: number, w: number): void {
    this.add(o, (x - o.rotation.x) * w, (y - o.rotation.y) * w, (z - o.rotation.z) * w, 0);
  }

  private add(o: THREE.Object3D, x: number, y: number, z: number, down: number): void {
    o.rotation.x += x;
    o.rotation.y += y;
    o.rotation.z += z;
    o.position.y += down;
    this.undo.push([o, x, y, z, down]);
  }
}
