// Things Levels 2 to 4 add to the camp: the sled, station and portable heaters, and the bridge.
import * as THREE from 'three';
import type { BuildPadDef } from '../contracts';
import { ball, box, clamp01, cyl, ease, GLOW_MATERIAL, hash, Kit, loft, popOut, ring, rock, sculpt } from './kit';
import { log } from './props';

const WOOD = 0xb07a4c;
const WOOD_PALE = 0xc9996a;
const WOOD_DARK = 0x7d5336;
const SNOW = 0xf4f9ff;
const IRON = 0x5a6478;
const COPPER = 0xd98a50;
const STONE = 0x9aa2b2;

/** Rounded cap of snow on top of a post. */
const cap = (r: number): THREE.BufferGeometry => sculpt(ball(r, 12, 7), (p) => { p.y = p.y < 0 ? p.y * 0.25 : p.y * 0.62; });

const SLED_SKINS: Readonly<Record<string, readonly [number, number]>> = {
  'cos-sled-frost': [0x4aa3d8, 0xe6f6ff],
  'cos-sled-ember': [0xe0554a, 0x5a2a22],
  'cos-sled-aurora': [0x25b58a, 0xb56cf0],
};

/** Freight sled facing +z: steel-shod runners that curl up in front, slatted deck, rails and lashings. */
export function sledMesh(skin: string | null): THREE.Mesh {
  const [deck, rail] = (skin && SLED_SKINS[skin]) || [0xb9824f, WOOD_DARK];
  const k = new Kit();
  // Runner path from tail to curled nose (z, y).
  const path = [[-0.66, 0.05], [-0.3, 0.04], [0.1, 0.04], [0.42, 0.05], [0.6, 0.1], [0.71, 0.2], [0.72, 0.32], [0.65, 0.4]] as const;
  for (const s of [-1, 1]) {
    for (let i = 0; i + 1 < path.length; i++) {
      const [z0, y0] = path[i]!;
      const [z1, y1] = path[i + 1]!;
      const len = Math.hypot(z1 - z0, y1 - y0) + 0.02;
      const tilt = -Math.atan2(y1 - y0, z1 - z0);
      k.use('wood').add(box(0.05, 0.055, len), rail, [s * 0.3, (y0 + y1) / 2 + 0.012, (z0 + z1) / 2], [tilt, 0, 0], 1, 0);
      k.use('iron').add(box(0.058, 0.016, len), 0x9aa4b6, [s * 0.3, (y0 + y1) / 2 - 0.022, (z0 + z1) / 2], [tilt, 0, 0], 1, 0);
    }
    for (const z of [-0.45, -0.05, 0.35]) k.use('wood').add(box(0.05, 0.2, 0.055), rail, [s * 0.3, 0.15, z]).use('iron').add(ball(0.013, 6, 4), 0xaab6c4, [s * 0.328, 0.21, z]);
    k.use('wood').add(cyl(0.022, 0.022, 1.08, 8), rail, [s * 0.35, 0.42, -0.05], [Math.PI / 2, 0, 0]);
    for (const z of [-0.5, -0.05, 0.4]) k.add(cyl(0.016, 0.018, 0.16, 6), rail, [s * 0.35, 0.34, z]);
    k.use('rope');
    for (const z of [-0.28, 0.18]) k.add(ring(0.031, 0.01, 10, 5), 0xc9a66c, [s * 0.35, 0.42, z]);
  }
  for (const z of [-0.45, -0.05, 0.35]) k.use('wood').add(box(0.68, 0.045, 0.06), rail, [0, 0.235, z]);
  for (let i = 0; i < 6; i++) k.use('wood').add(box(0.112, 0.032, 1.08, 0.008), i % 2 ? deck : shade(deck, 1.18), [-0.29 + i * 0.116, 0.274, -0.05 + (hash(i) - 0.5) * 0.03]);
  for (let i = 0; i < 3; i++) k.add(box(0.7, 0.085, 0.03), i % 2 ? shade(deck, 1.18) : deck, [0, 0.33 + i * 0.095, -0.58], [-0.12, 0, 0]);
  for (const s of [-1, 1]) k.add(box(0.045, 0.36, 0.045), rail, [s * 0.29, 0.4, -0.61], [-0.12, 0, 0]);
  k.add(cyl(0.024, 0.024, 0.66, 8), rail, [0, 0.36, 0.68], [0, 0, Math.PI / 2]);
  return k.use('rope').add(ring(0.034, 0.012, 12, 6), 0xc9a66c, [0, 0.36, 0.68], [0, Math.PI / 2, 0]).add(ring(0.034, 0.012, 12, 6), 0xc9a66c, [0.03, 0.36, 0.68], [0, Math.PI / 2, 0]).mesh();
}
const shade = (c: number, k: number): number => new THREE.Color(c).multiplyScalar(k).getHex();

/** Cast-iron stove. `small` is the portable one with a carrying handle. */
export function heaterModel(small: boolean): THREE.Group {
  const g = new THREE.Group();
  const k = new Kit().use('stone').add(cyl(0.44, 0.48, 0.08, 16), 0x7f8798, [0, 0.04, 0]);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    k.use('stone', 0.4).add(rock(0.115, 2, i + 3, 0.12), shade(STONE, 0.82 + hash(i) * 0.35), [Math.sin(a) * 0.45, 0.055, Math.cos(a) * 0.45], [0, a, 0], [1, 0.7, 0.8]);
  }
  k.use('iron').add(loft([[0.2, 0.17, 0.17], [0.24, 0.235, 0.235], [0.4, 0.285, 0.285], [0.6, 0.29, 0.29], [0.74, 0.265, 0.265], [0.8, 0.3, 0.3], [0.83, 0.3, 0.3], [0.82, 0.24, 0.24]], 22, 2), IRON, [0, 0, 0], [0, 0, 0], 1, 0.15)
    .use('copper').add(ring(0.297, 0.022, 24), COPPER, [0, 0.8, 0], [Math.PI / 2, 0, 0]).add(ring(0.268, 0.018, 24), COPPER, [0, 0.33, 0], [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.6;
    k.use('iron').add(loft([[0.05, 0.05, 0.05], [0.08, 0.03, 0.03], [0.18, 0.026, 0.026, 0, -0.03], [0.3, 0.036, 0.036, 0, -0.1]], 8, 2), 0x6c7689, [Math.sin(a) * 0.35, 0, Math.cos(a) * 0.35], [0, a, 0]);
  }
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    k.add(ball(0.012, 5, 4), 0x9aa4b6, [Math.sin(a) * 0.293, 0.7, Math.cos(a) * 0.293], [0, 0, 0], 1, 0);
  }
  if (small) {
    k.use('iron').add(new THREE.TorusGeometry(0.3, 0.014, 6, 18, Math.PI), 0x9aa4b6, [0, 0.8, 0]).use('wood').add(cyl(0.026, 0.026, 0.16, 9), WOOD_PALE, [0, 1.1, 0], [0, 0, Math.PI / 2]);
  } else {
    k.use('iron', 0.1).add(cyl(0.085, 0.095, 1.25, 12), IRON, [0, 1.25, -0.2]).use('copper').add(ring(0.095, 0.018, 14), COPPER, [0, 1.35, -0.2], [Math.PI / 2, 0, 0])
      .use('iron', 0.75).add(loft([[1.93, 0.19, 0.19], [1.95, 0.18, 0.18], [2.03, 0.05, 0.05], [2.04, 0, 0]], 14, 2), 0x6c7689, [0, 0, -0.2]);
    for (let i = 0; i < 3; i++) k.use('iron').add(cyl(0.008, 0.008, 0.09, 4), 0x9aa4b6, [Math.cos(i * 2.1) * 0.08, 1.9, -0.2 + Math.sin(i * 2.1) * 0.08]);
  }
  g.add(k.mesh());
  const lit = new Kit()
    .add(cyl(0.25, 0.25, 0.05, 12), 0xff8a2e, [0, 0.8, 0], [0, 0, 0], 1, 0)
    .add(ball(0.13, 9, 7), 0xffe27a, [0, 0.82, 0], [0, 0, 0], [1, 0.5, 1], 0);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3;
    lit.add(new THREE.BoxGeometry(0.06, 0.17, 0.02), 0xffa63a, [Math.sin(a) * 0.287, 0.54, Math.cos(a) * 0.287], [0, a, 0], 1, 0);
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
      const [px, pz] = [sx * (w / 2 - 0.08), sz * (d / 2 - 0.1)];
      for (let i = 0; i < 6; i++) {
        const a = i * 1.05;
        ruin.use('stone', 0.5).add(rock(0.13, 2, i + sx * 3 + sz * 7, 0.2), shade(STONE, 0.82 + hash(i + sx) * 0.35), [px + Math.cos(a) * 0.17, 0.09, pz + Math.sin(a) * 0.17], [0, a, 0]);
      }
      log(ruin, 0.08, 0.98, [px, 0.58, pz], [0.08 * sz, 0, Math.PI / 2 + 0.1 * sx], sx + sz * 2, 0, 0x8a6248, 10);
      ruin.use('rope').add(ring(0.095, 0.018, 14, 6), 0xc9a66c, [px - 0.03 * sx, 0.83, pz], [Math.PI / 2, 0.1 * sx, 0]).add(ring(0.095, 0.018, 14, 6), 0xc9a66c, [px - 0.026 * sx, 0.79, pz], [Math.PI / 2, 0.1 * sx, 0])
        .use('snow').add(cap(0.12), SNOW, [px - 0.05 * sx, 1.08, pz], [0, 0, 0], 1, 0);
    }
    this.group.add(ruin.mesh());
    const float = new Kit();
    for (let i = 0; i < 6; i++) float.use('wood', 0.5).add(box(0.8, 0.06, 0.18), i % 2 ? WOOD : WOOD_DARK, [(hash(i) - 0.5) * (w - 0.8), 0.04, (hash(i + 7) - 0.5) * (d - 1)], [0.08, hash(i + 3) * 3, 0.1]);
    this.ruin = float.mesh();
    this.group.add(this.ruin);
    const n = Math.round(d / 0.21);
    for (let i = 0; i < n; i++) {
      const mesh = new Kit().use('wood', i % 3 === 1 ? 0.12 : 0.04).add(box(w - 0.12 + (hash(i * 3) - 0.5) * 0.12, 0.06, 0.18, 0.012), shade(i % 3 ? WOOD : WOOD_PALE, 0.86 + hash(i * 7) * 0.3), [0, 0, 0], [0, (hash(i) - 0.5) * 0.05, 0]).mesh();
      const y = 0.035;
      mesh.position.set(0, y, -d / 2 + (i + 0.5) * (d / n));
      mesh.visible = false;
      this.group.add(mesh);
      this.planks.push({ mesh, y });
    }
    const rails = new Kit();
    for (const sx of [-1, 1]) rails.use('bark', 0.55).add(cyl(0.042, 0.042, d, 9), 0x99704f, [sx * (w / 2 - 0.08), 0.82, 0], [Math.PI / 2, 0, 0]);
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
