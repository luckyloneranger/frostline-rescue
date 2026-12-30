// Things Levels 2 to 4 add to the camp: the sled, station and portable heaters, and the bridge.
import * as THREE from 'three';
import type { BuildPadDef } from '../contracts';
import { ball, box, clamp01, cyl, ease, GLOW_MATERIAL, hash, Kit, popOut, ring } from './kit';

const WOOD = 0xa9683a;
const WOOD_DARK = 0x74442a;
const SNOW = 0xf4faff;
const IRON = 0x4c566b;
const COPPER = 0xd98245;

const SLED_SKINS: Readonly<Record<string, readonly [number, number]>> = {
  'cos-sled-frost': [0x4aa3d8, 0xe6f6ff],
  'cos-sled-ember': [0xe0554a, 0x5a2a22],
  'cos-sled-aurora': [0x25b58a, 0xb56cf0],
};

/** Sled facing +z, runners on the ground. */
export function sledMesh(skin: string | null): THREE.Mesh {
  const [deck, rail] = (skin && SLED_SKINS[skin]) || [0xc8743a, WOOD_DARK];
  const k = new Kit();
  for (const s of [-1, 1]) {
    k.add(box(0.07, 0.06, 1.15), IRON, [s * 0.3, 0.04, -0.05])
      .add(cyl(0.035, 0.035, 0.36, 7), IRON, [s * 0.3, 0.17, 0.62], [0.75, 0, 0])
      .add(box(0.06, 0.2, 0.06), rail, [s * 0.3, 0.15, 0.3])
      .add(box(0.06, 0.2, 0.06), rail, [s * 0.3, 0.15, -0.4])
      .add(box(0.05, 0.09, 1.0), rail, [s * 0.36, 0.36, -0.05]);
  }
  for (let i = 0; i < 5; i++) k.add(box(0.72, 0.055, 0.18), i % 2 ? deck : 0xe0914f, [0, 0.27, -0.46 + i * 0.205]);
  k.add(box(0.72, 0.3, 0.06), deck, [0, 0.42, -0.56]).add(cyl(0.03, 0.03, 0.62, 7), rail, [0, 0.3, 0.72], [0, 0, Math.PI / 2]);
  return k.mesh();
}

/** Iron brazier. `small` is the portable one with a carrying handle. */
export function heaterModel(small: boolean): THREE.Group {
  const g = new THREE.Group();
  const k = new Kit()
    .add(cyl(0.42, 0.5, 0.12, 12), 0x8a93a8, [0, 0.06, 0])
    .add(cyl(0.3, 0.24, 0.62, 12), IRON, [0, 0.52, 0])
    .add(ring(0.31, 0.045, 18), COPPER, [0, 0.8, 0], [Math.PI / 2, 0, 0])
    .add(ring(0.27, 0.035, 18), COPPER, [0, 0.36, 0], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    k.add(cyl(0.035, 0.035, 0.5, 7), WOOD_DARK, [Math.cos(a) * 0.36, 0.25, Math.sin(a) * 0.36], [Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35]);
  }
  if (small) k.add(new THREE.TorusGeometry(0.3, 0.025, 6, 16, Math.PI), COPPER, [0, 0.84, 0]);
  else k.add(cyl(0.1, 0.1, 1.3, 9), IRON, [0, 1.25, -0.24]).add(cyl(0.2, 0.12, 0.14, 9), COPPER, [0, 1.92, -0.24]).add(cyl(0.24, 0.24, 0.05, 9), SNOW, [0, 2.02, -0.24], [0, 0, 0], 1, 0);
  g.add(k.mesh());
  const lit = new Kit()
    .add(cyl(0.25, 0.25, 0.05, 12), 0xff8a2e, [0, 0.8, 0], [0, 0, 0], 1, 0)
    .add(ball(0.13, 9, 7), 0xffe27a, [0, 0.82, 0], [0, 0, 0], [1, 0.5, 1], 0);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    lit.add(box(0.07, 0.2, 0.02), 0xffa63a, [Math.sin(a) * 0.285, 0.56, Math.cos(a) * 0.285], [0, a, 0], 1, 0);
  }
  const glow = lit.mesh(GLOW_MATERIAL, false);
  glow.name = 'glow';
  g.add(glow);
  if (small) g.scale.setScalar(0.78);
  return g;
}

/** The repaired bridge over the tiles a pad opens; planks drop into place as it is built. */
export class Bridge {
  readonly group = new THREE.Group();
  private readonly planks: { mesh: THREE.Mesh; y: number }[] = [];
  private readonly ruin: THREE.Mesh;
  private shown = 0;
  constructor(pad: BuildPadDef) {
    const t = pad.opensTiles ?? [];
    const x0 = Math.min(...t.map((q) => q.x));
    const x1 = Math.max(...t.map((q) => q.x)) + 1;
    const y0 = Math.min(...t.map((q) => q.y));
    const y1 = Math.max(...t.map((q) => q.y)) + 1;
    const w = x1 - x0;
    const d = y1 - y0 + 0.7;
    this.group.position.set((x0 + x1) / 2, 0, (y0 + y1) / 2);
    // Always there: stone feet, two leaning posts and drifting planks of the old bridge.
    const ruin = new Kit();
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      ruin.add(cyl(0.2, 0.26, 0.3, 9), 0x8a93a8, [sx * (w / 2 - 0.08), 0.1, sz * (d / 2 - 0.1)])
        .add(cyl(0.075, 0.09, 0.95, 8), WOOD_DARK, [sx * (w / 2 - 0.08), 0.6, sz * (d / 2 - 0.1)], [0.08 * sz, 0, 0.1 * sx])
        .add(ball(0.12, 8, 6), SNOW, [sx * (w / 2 - 0.08) - 0.08 * sx, 1.06, sz * (d / 2 - 0.1)], [0, 0, 0], [1, 0.6, 1], 0);
    }
    this.group.add(ruin.mesh());
    const float = new Kit();
    for (let i = 0; i < 6; i++) float.add(box(0.8, 0.07, 0.2), i % 2 ? WOOD : WOOD_DARK, [(hash(i) - 0.5) * (w - 0.8), 0.04, (hash(i + 7) - 0.5) * (d - 1)], [0.08, hash(i + 3) * 3, 0.1]);
    this.ruin = float.mesh();
    this.group.add(this.ruin);
    const n = Math.round(d / 0.21);
    for (let i = 0; i < n; i++) {
      const mesh = new Kit().add(box(w - 0.12, 0.07, 0.185), i % 3 ? WOOD : 0xc07c46, [0, 0, 0], [0, (hash(i) - 0.5) * 0.05, 0]).mesh();
      const y = 0.035;
      mesh.position.set(0, y, -d / 2 + (i + 0.5) * (d / n));
      mesh.visible = false;
      this.group.add(mesh);
      this.planks.push({ mesh, y });
    }
    const rails = new Kit();
    for (const sx of [-1, 1]) rails.add(cyl(0.045, 0.045, d, 7), 0xc07c46, [sx * (w / 2 - 0.08), 0.82, 0], [Math.PI / 2, 0, 0]);
    const mesh = rails.mesh();
    mesh.visible = false;
    this.group.add(mesh);
    this.planks.push({ mesh, y: 0 });
  }
  /** `k` 0..1 how much of the bridge stands. */
  update(k: number, dt: number, motion: boolean): void {
    this.shown = motion ? ease(this.shown, k, 5, dt) : k;
    const n = this.planks.length;
    this.ruin.visible = k < 0.5;
    this.planks.forEach((p, i) => {
      const t = clamp01(this.shown * (n + 5) - i) ;
      p.mesh.visible = t > 0;
      p.mesh.position.y = p.y + (1 - Math.min(1, popOut(t))) * 1.4;
    });
  }
}
