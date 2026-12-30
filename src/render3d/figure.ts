// Jointed cartoon characters animated in code: run, shovel, shiver, wave for help, follow, warm up,
// cheer and collapse. Limbs are separate meshes on pivots; every limb is one draw call.
import * as THREE from 'three';
import { ball, box, capsule, clamp01, cyl, ease, Kit, rimMaterial, ring } from './kit';

export type Pose = 'idle' | 'run' | 'dig' | 'help' | 'warm' | 'work' | 'cheer' | 'down';

export interface Outfit {
  readonly coat: number;
  readonly trim: number;
  readonly trousers: number;
  readonly scarf: number;
  readonly mitts: number;
}

export const HERO_OUTFIT: Outfit = { coat: 0xff8a1f, trim: 0x8a5a3a, trousers: 0x34507a, scarf: 0x18b7a6, mitts: 0xffc94d };
/** Colours for the equipped outfit cosmetics (keys from src/cosmetics/catalogue.ts). */
export const OUTFITS: Readonly<Record<string, Outfit>> = {
  'cos-outfit-glacier': { coat: 0x3aa0d8, trim: 0xf2fbff, trousers: 0x2d4a6b, scarf: 0xffffff, mitts: 0x9fe0ff },
  'cos-outfit-aurora': { coat: 0x25b58a, trim: 0xe9ffe8, trousers: 0x3b3466, scarf: 0xb56cf0, mitts: 0x8ff0c4 },
  'cos-outfit-midnight': { coat: 0x33336b, trim: 0xcfd6ff, trousers: 0x1d1d3a, scarf: 0xffb347, mitts: 0x7a7ad8 },
};
export const SURVIVOR_OUTFITS: readonly Outfit[] = [
  { coat: 0x7b5bd1, trim: 0xf4ecff, trousers: 0x3d3557, scarf: 0xffc94d, mitts: 0xe7dcff },
  { coat: 0x2f9e6e, trim: 0xf1ffe9, trousers: 0x43382f, scarf: 0xff8a5c, mitts: 0xd8f5dc },
  { coat: 0xd9437a, trim: 0xfff0f5, trousers: 0x3a3550, scarf: 0x6fd6ff, mitts: 0xffd6e4 },
  { coat: 0xe0a021, trim: 0xfff7e0, trousers: 0x3f4a5e, scarf: 0x4a6fe0, mitts: 0xfff0c2 },
];

const SKIN = 0xffc9a0;
const BOOT = 0x4a3226;
const INK = 0x2a1f2d;

export class Figure {
  readonly root = new THREE.Group();
  /** Where carried goods are stacked (on the back). */
  readonly pack = new THREE.Group();
  pose: Pose = 'idle';
  /** 0 = healthy colours, 1 = frozen blue. */
  frost = 0;
  private readonly body = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly armL = new THREE.Group();
  private readonly armR = new THREE.Group();
  private readonly legL = new THREE.Group();
  private readonly legR = new THREE.Group();
  private readonly tool: THREE.Mesh | null;
  private readonly material = rimMaterial(0xdcecff, 0.85);
  private readonly owned: THREE.BufferGeometry[] = [];
  private phase = Math.random() * 6;
  private yaw = 0;
  private readonly white = new THREE.Color(0xffffff);
  private readonly ice = new THREE.Color(0xa9d4ff);

  constructor(outfit: Outfit, hero: boolean) {
    this.root.add(this.body);
    this.body.add(this.head, this.armL, this.armR, this.pack);
    this.root.add(this.legL, this.legR);
    const mk = (parent: THREE.Object3D, kit: Kit): THREE.Mesh => {
      const m = kit.mesh(this.material);
      this.owned.push(m.geometry);
      parent.add(m);
      return m;
    };

    // Padded coat with a fur hem, belt and scarf.
    mk(this.body, new Kit()
      .add(cyl(0.19, 0.285, 0.4, 14), outfit.coat, [0, 0.47, 0])
      .add(ball(0.2, 14, 8), outfit.coat, [0, 0.66, 0], [0, 0, 0], [1, 0.62, 0.95])
      .add(ring(0.27, 0.055, 18), outfit.trim, [0, 0.29, 0], [Math.PI / 2, 0, 0])
      .add(ring(0.235, 0.027, 18), INK, [0, 0.43, 0], [Math.PI / 2, 0, 0])
      .add(box(0.09, 0.075, 0.03), 0xffd166, [0, 0.43, 0.255])
      .add(ring(0.165, 0.06, 16), outfit.scarf, [0, 0.735, 0], [Math.PI / 2, 0, 0])
      .add(box(0.09, 0.2, 0.04), outfit.scarf, [0.09, 0.62, 0.215], [-0.25, 0, 0.12])
      .add(box(0.03, 0.3, 0.02), outfit.trim, [0, 0.58, 0.225], [-0.2, 0, 0]));

    this.head.position.set(0, 0.79, 0);
    const head = new Kit()
      .add(ball(0.225, 16, 12), outfit.coat, [0, 0.17, -0.035], [0, 0, 0], [1.05, 1.05, 1])
      .add(ball(0.2, 16, 12), SKIN, [0, 0.155, 0.045], [0, 0, 0], [0.98, 0.98, 0.95], 0.08)
      .add(ring(0.19, 0.06, 18), outfit.trim, [0, 0.165, 0.09], [-0.08, 0, 0], [1, 1.04, 1])
      .add(ball(0.03, 8, 6), INK, [-0.075, 0.175, 0.226], [0, 0, 0], [1, 1.35, 0.7], 0)
      .add(ball(0.03, 8, 6), INK, [0.075, 0.175, 0.226], [0, 0, 0], [1, 1.35, 0.7], 0)
      .add(ball(0.011, 6, 5), 0xffffff, [-0.066, 0.192, 0.246], [0, 0, 0], 1, 0)
      .add(ball(0.011, 6, 5), 0xffffff, [0.084, 0.192, 0.246], [0, 0, 0], 1, 0)
      .add(ball(0.034, 8, 6), 0xff9d7a, [0, 0.13, 0.245], [0, 0, 0], 1, 0)
      .add(ball(0.03, 8, 6), 0xff8f86, [-0.118, 0.115, 0.2], [0, 0, 0], [1, 0.7, 0.4], 0)
      .add(ball(0.03, 8, 6), 0xff8f86, [0.118, 0.115, 0.2], [0, 0, 0], [1, 0.7, 0.4], 0)
      .add(ball(0.075, 10, 8), outfit.trim, [0, 0.42, -0.09]);
    if (hero) {
      head
        .add(ring(0.232, 0.028, 18), INK, [0, 0.27, -0.02], [Math.PI / 2 - 0.35, 0, 0])
        .add(cyl(0.075, 0.075, 0.06, 12), 0xffd166, [-0.082, 0.31, 0.19], [Math.PI / 2 - 0.45, 0, 0])
        .add(cyl(0.075, 0.075, 0.06, 12), 0xffd166, [0.082, 0.31, 0.19], [Math.PI / 2 - 0.45, 0, 0])
        .add(cyl(0.055, 0.055, 0.07, 12), 0x3fc7e8, [-0.082, 0.314, 0.198], [Math.PI / 2 - 0.45, 0, 0], 1, 0)
        .add(cyl(0.055, 0.055, 0.07, 12), 0x3fc7e8, [0.082, 0.314, 0.198], [Math.PI / 2 - 0.45, 0, 0], 1, 0);
    }
    mk(this.head, head);

    for (const [arm, side] of [[this.armL, -1], [this.armR, 1]] as const) {
      arm.position.set(side * 0.225, 0.67, 0);
      mk(arm, new Kit()
        .add(capsule(0.078, 0.17), outfit.coat, [side * 0.02, -0.12, 0], [0, 0, side * 0.12])
        .add(ring(0.07, 0.035, 12), outfit.trim, [side * 0.035, -0.225, 0], [Math.PI / 2, 0, 0])
        .add(ball(0.082, 10, 8), outfit.mitts, [side * 0.04, -0.295, 0.01]));
    }
    for (const [leg, side] of [[this.legL, -1], [this.legR, 1]] as const) {
      leg.position.set(side * 0.115, 0.31, 0);
      mk(leg, new Kit()
        .add(cyl(0.095, 0.085, 0.2, 10), outfit.trousers, [0, -0.09, 0])
        .add(ring(0.085, 0.03, 12), outfit.trim, [0, -0.17, 0], [Math.PI / 2, 0, 0])
        .add(ball(0.105, 10, 8), BOOT, [0, -0.235, 0.04], [0, 0, 0], [0.95, 0.72, 1.3]));
    }
    this.tool = hero
      ? mk(this.armR, new Kit()
        .add(cyl(0.022, 0.022, 0.72, 8), 0x9a6236, [0.02, -0.34, 0.28], [1.15, 0, 0])
        .add(box(0.4, 0.04, 0.3), 0xd7e3ee, [0.02, -0.5, 0.66], [0.32, 0, 0])
        .add(box(0.42, 0.12, 0.035), 0xffb020, [0.02, -0.47, 0.5], [0.32, 0, 0]))
      : null;
    this.pack.position.set(0, 0.4, -0.3);
  }

  /** Turn smoothly toward a world direction (x, z). */
  face(x: number, z: number, dt: number, rate = 14): void {
    if (Math.hypot(x, z) < 1e-4) return;
    const diff = Math.atan2(Math.sin(Math.atan2(x, z) - this.yaw), Math.cos(Math.atan2(x, z) - this.yaw));
    this.yaw += diff * (1 - Math.exp(-rate * dt));
    this.root.rotation.y = this.yaw;
  }

  /** Local point on the back in world space, `up` tiles above the pack. */
  packPoint(up: number, out: THREE.Vector3): THREE.Vector3 {
    return this.pack.localToWorld(out.set(0, up, 0));
  }

  update(dt: number, speed: number, loaded: number, motion: boolean): void {
    const pace = this.pose === 'run' || this.pose === 'dig' ? 6 + speed * 3.4 : 2.4;
    this.phase += dt * pace;
    const s = Math.sin(this.phase);
    const c = Math.cos(this.phase);
    const amp = motion ? 1 : 0.35;
    let legs = 0;
    let bodyY = 0;
    let lean = 0;
    let roll = 0;
    let aLx = 0;
    let aRx = 0;
    let aLz = -0.16;
    let aRz = 0.16;
    let headX = 0;
    let headY = 0;
    let fall = 0;
    switch (this.pose) {
      case 'run':
        legs = s * 0.95;
        bodyY = Math.abs(c) * 0.075;
        lean = 0.16 - loaded * 0.05;
        roll = s * 0.07;
        aLx = -s * 1.05;
        aRx = this.tool ? -0.35 + s * 0.3 : s * 1.05;
        break;
      case 'dig': {
        // Two-beat scoop: drive in low, then throw.
        const k = (Math.sin(this.phase * 1.15) + 1) / 2;
        legs = s * 0.75;
        bodyY = Math.abs(c) * 0.05;
        lean = 0.36 - k * 0.26;
        aRx = -0.3 - k * 0.95;
        aLx = -0.75 - k * 0.75;
        aLz = 0.45;
        aRz = -0.1 + k * 0.3;
        roll = (k - 0.5) * 0.22;
        break;
      }
      case 'help':
        // Both arms up, waving, with a hop.
        aLx = Math.PI - 0.3;
        aRx = Math.PI - 0.3;
        aLz = -0.35 - s * 0.45;
        aRz = 0.35 - s * 0.45;
        bodyY = Math.abs(c) * 0.09;
        roll = s * 0.06;
        break;
      case 'warm':
        lean = 0.1;
        aLx = -1.15 + Math.sin(this.phase * 2.2) * 0.06;
        aRx = -1.15 - Math.sin(this.phase * 2.2) * 0.06;
        aLz = 0.15;
        aRz = -0.15;
        bodyY = Math.abs(s) * 0.015;
        break;
      case 'work':
        aRx = -1.4 + s * 0.85;
        aLx = -0.9 + s * 0.4;
        lean = 0.14 + s * 0.09;
        bodyY = Math.abs(s) * 0.02;
        break;
      case 'cheer':
        aLx = Math.PI;
        aRx = Math.PI;
        aLz = -0.4;
        aRz = 0.4;
        bodyY = Math.abs(Math.sin(this.phase * 1.7)) * 0.3;
        break;
      case 'down':
        fall = 1;
        aLz = -1.1;
        aRz = 1.1;
        break;
      default:
        bodyY = (s + 1) * 0.012;
        aLx = s * 0.05;
        aRx = this.tool ? -0.3 : -s * 0.05;
        headY = Math.sin(this.phase * 0.31) * 0.35;
    }
    if (this.frost > 0.3 && this.pose !== 'down') roll += Math.sin(this.phase * 16) * 0.02 * amp;
    headX = -lean * 0.6;
    const set = (o: THREE.Object3D, x: number, z: number): void => {
      o.rotation.x = ease(o.rotation.x, x * (this.pose === 'help' || this.pose === 'cheer' ? 1 : 0.4 + 0.6 * amp), 22, dt);
      o.rotation.z = ease(o.rotation.z, z, 22, dt);
    };
    set(this.armL, aLx, aLz);
    set(this.armR, aRx, aRz);
    set(this.legL, legs, 0);
    set(this.legR, -legs, 0);
    this.body.position.y = ease(this.body.position.y, bodyY * amp, 30, dt);
    this.body.rotation.x = ease(this.body.rotation.x, lean, 14, dt);
    this.body.rotation.z = ease(this.body.rotation.z, roll * amp, 20, dt);
    this.head.rotation.x = ease(this.head.rotation.x, headX, 14, dt);
    this.head.rotation.y = ease(this.head.rotation.y, headY * amp, 6, dt);
    this.root.rotation.x = ease(this.root.rotation.x, fall * -1.35, 9, dt);
    this.root.rotation.order = 'YXZ';
    // The tower of goods sways behind the movement.
    this.pack.rotation.x = -this.body.rotation.x + (motion ? -clamp01(speed / 3) * 0.12 + c * 0.03 * loaded : 0);
    this.pack.rotation.z = -this.body.rotation.z + (motion ? s * 0.035 * loaded : 0);
    if (this.tool) this.tool.visible = this.pose !== 'cheer' && this.pose !== 'down';
    this.material.color.lerpColors(this.white, this.ice, clamp01(this.frost) * 0.6);
  }

  dispose(): void {
    for (const g of this.owned) g.dispose();
    this.material.dispose();
  }
}
