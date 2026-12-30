// Looks of the endings other than the storm (levels with `LevelData.finale`): the avalanche rolling up the
// valley, the gate it has to be beaten to, the team that pulls the sled, and flares over lost people.
// Reads snapshots only, like the rest of the view.
import * as THREE from 'three';
import type { LevelData, SimSnapshot, SurvivorSnapshot } from '../contracts';
import { Halo, Rope, type Particles } from './effects';
import { box, clamp01, cyl, ease, GLOW_MATERIAL, hash, Kit, KIT_MATERIAL, loft, ring, rock, sculpt, wobble } from './kit';
import { drift, snowPad } from './props';
import { snowMaterial } from './surfaces';
import { Wolf } from './wolf';

/** The sled carries the whole crew, so it is drawn longer and with the hero standing on its front. */
export const RUN_SLED = { back: 0.62, deck: 0.34, sit: 0.02, scale: [1.25, 1.1, 1.85] as const };
const LUMPS = 150;
const DOGS = [[-0.36, 1.75], [0.36, 1.9]] as const;

/** Where person `i` sits on the sled: across, and along it (tiles, before the sled's own scale). */
export const seatOf = (i: number): readonly [number, number] => [(i % 2 === 0 ? -1 : 1) * 0.17, 0.12 - Math.floor(i / 2) * 0.2];

export const isParty = (sv: SurvivorSnapshot): boolean => sv.id.startsWith('finale-');

/** Two timber posts and a beam with a banner, lanterns and snow on top. */
export function gate(): THREE.Group {
  const k = new Kit();
  const lit = new Kit();
  for (const s of [-1, 1]) {
    k.use('bark', 0.3).add(cyl(0.12, 0.16, 2.7, 12), 0x8a6446, [s * 1.35, 1.35, 0]);
    k.use('rope').add(ring(0.145, 0.026, 18, 6), 0xd4952c, [s * 1.35, 2.2, 0], [Math.PI / 2, 0, 0]).add(ring(0.147, 0.026, 18, 6), 0xe0a53c, [s * 1.35, 2.26, 0], [Math.PI / 2, 0, 0]);
    k.use('snow').add(snowPad(0.36, 0.14, 0.36, 3, 6, 6), 0xf4f9ff, [s * 1.35, 2.72, 0]).add(drift(0.42, 0.2, 4), 0xf4f9ff, [s * 1.35, 0, 0]);
    k.use('iron').add(cyl(0.012, 0.012, 0.2, 5), 0x3c4350, [s * 0.98, 2.18, 0.1]).add(cyl(0.07, 0.04, 0.05, 8), 0x3c4350, [s * 0.98, 2.09, 0.1]).add(cyl(0.05, 0.055, 0.02, 8), 0x3c4350, [s * 0.98, 1.87, 0.1]);
    lit.add(loft([[-0.09, 0.045, 0.045], [0, 0.08, 0.08], [0.09, 0.045, 0.045]], 10, 2), 0xffd77a, [s * 0.98, 1.98, 0.1], [0, 0, 0], 1, 0);
  }
  k.use('wood', 0.3).add(box(3.3, 0.2, 0.2), 0xa9794f, [0, 2.38, 0]);
  k.use('snow').add(snowPad(3.2, 0.14, 0.26, 8, 14, 4), 0xf4f9ff, [0, 2.48, 0]);
  // Banner: cloth with a wavy lower edge and a flame sewn on.
  const cloth = sculpt(new THREE.PlaneGeometry(1.5, 0.75, 14, 6), (p) => {
    p.z = Math.sin(p.x * 5) * 0.035 * (0.5 - p.y);
    if (p.y < -0.3) p.y += Math.abs(Math.sin(p.x * 6.28)) * 0.14;
  });
  const back = cloth.clone().rotateY(Math.PI);
  k.use('cloth').add(cloth, 0xd8412f, [0, 1.93, 0.13], [0, 0, 0], 1, 0.1).add(back, 0xb43527, [0, 1.93, 0.12], [0, 0, 0], 1, 0.1);
  lit.add(loft([[-0.2, 0.05, 0.01], [-0.1, 0.13, 0.014], [0.02, 0.1, 0.014], [0.14, 0.045, 0.01], [0.24, 0, 0]], 12, 2), 0xffcf5a, [0, 1.97, 0.19], [0, 0, 0], 1, 0);
  const g = new THREE.Group();
  g.add(k.mesh(), lit.mesh(GLOW_MATERIAL, false));
  return g;
}

/** Front of the avalanche: a curling bank of snow, higher in the middle, that is `width` long. */
function bank(width: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(width, 1, Math.round(width * 2.5), 12);
  return sculpt(g, (p) => {
    const t = 0.5 - p.y;
    const n = wobble(p.x * 0.9 + seed, t * 2, seed) - 0.5;
    const m = wobble(p.x * 2.6 + seed, t * 5, seed + 4) - 0.5;
    const high = 1.35 + n * 0.9 + m * 0.3;
    // Round nose, crest a tile back, then a long slope down to the snow it leaves behind.
    const up = t < 0.35 ? Math.sin((t / 0.35) * (Math.PI / 2)) : 1 - (t - 0.35) * 0.55;
    p.set(p.x, up * high - 0.05, t * 3.4 + n * 0.9 * (1 - t));
  });
}

export class FinaleView {
  readonly root = new THREE.Group();
  private readonly gate: THREE.Group | null = null;
  private readonly halos: Halo[] = [];
  private readonly wave = new THREE.Group();
  private readonly banks: THREE.Mesh[] = [];
  private readonly lumps: THREE.InstancedMesh | null = null;
  private readonly dogs: Wolf[] = [];
  private readonly lines: Rope[] = [];
  private readonly flares = new Map<string, { beam: THREE.Mesh; halo: Halo; t: number }>();
  private readonly beamGeo: THREE.BufferGeometry;
  private readonly beamMat = new THREE.MeshBasicMaterial({ color: 0xff4a3a, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private front = 1e3;
  private roll = 0;
  private dust = 0;

  constructor(private readonly level: LevelData, private readonly haloTex: THREE.Texture) {
    // Fades out towards the top.
    this.beamGeo = new THREE.CylinderGeometry(0.1, 0.22, 9, 10, 6, true);
    this.beamGeo.translate(0, 4.5, 0);
    const def = level.finale;
    if (def?.kind !== 'sled') return;
    this.gate = gate();
    this.gate.position.set(def.exit.x, 0, def.exit.y - 0.5);
    this.root.add(this.gate);
    for (const s of [-1, 1]) {
      const h = new Halo(haloTex, 0xffb455, 1.7, 0.7);
      h.set(def.exit.x + s * 0.98, 1.98, def.exit.y - 0.3, 1);
      this.halos.push(h);
      this.root.add(h.sprite);
    }
    const W = level.width + 18;
    const snow = snowMaterial();
    for (let i = 0; i < 2; i++) {
      const b = this.plain(bank(W, 3 + i * 7), snow);
      b.position.set(level.width / 2, 0, i * 0.7);
      b.scale.y = 1 - i * 0.12;
      b.castShadow = true;
      this.banks.push(b);
      this.wave.add(b);
    }
    const bed = new THREE.PlaneGeometry(W, 40, 1, 1);
    bed.rotateX(-Math.PI / 2);
    const flat = this.plain(bed, snow);
    flat.position.set(level.width / 2, 0.62, 22.6);
    this.wave.add(flat);
    this.lumps = new THREE.InstancedMesh(new Kit().use('snow').add(rock(0.34, 1, 5, 0.3), 0xf2f8ff, [0, 0, 0], [0, 0, 0], 1, 0.1).geometry(0), KIT_MATERIAL, LUMPS);
    this.lumps.castShadow = true;
    this.lumps.frustumCulled = false;
    this.wave.add(this.lumps);
    this.wave.visible = false;
    this.root.add(this.wave);
  }

  /** The snow material wants a colour on every point, and is written for instanced meshes. */
  private plain(g: THREE.BufferGeometry, mat: THREE.Material): THREE.InstancedMesh {
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([0.93, 0.97, 1], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.InstancedMesh(g, mat, 1);
    m.setMatrixAt(0, new THREE.Matrix4());
    m.frustumCulled = false;
    return m;
  }

  /** The dogs that pull the sled are built during the countdown, one a frame, so the start does not stutter. */
  private harness(): void {
    if (this.dogs.length >= DOGS.length) return;
    const d = new Wolf(this.dogs.length === 0 ? 0xffd9b0 : 0xf6f1ea);
    d.root.visible = false;
    d.root.scale.setScalar(1.05);
    const line = new Rope();
    line.mesh.visible = false;
    this.dogs.push(d);
    this.lines.push(line);
    this.root.add(d.root, line.mesh);
  }

  /** `heading` is the direction of travel (radians, 0 along +x); (x, z) is the drawn hero. */
  update(s: SimSnapshot, x: number, z: number, heading: number, dt: number, real: number, motion: boolean, puffs: Particles | null, smoke: Particles | null): void {
    const f = s.finale;
    if (!f) return;
    if (f.kind === 'sled') {
      if (s.weather.stage === 'forecast' || f.active) this.harness();
      const running = f.active || s.phase === 'won';
      this.team(s, running, x, z, heading, dt, motion);
      this.avalanche(s, dt, real, motion, puffs, smoke);
      this.halos.forEach((h, i) => h.set(h.sprite.position.x, 1.98, h.sprite.position.z, motion ? 0.9 + Math.sin(this.roll * 5 + i * 2) * 0.1 : 0.95));
    } else if (f.kind === 'rescue') this.signals(s, dt, motion, smoke);
  }

  private team(s: SimSnapshot, running: boolean, x: number, z: number, a: number, dt: number, motion: boolean): void {
    const hx = Math.cos(a);
    const hz = Math.sin(a);
    this.dogs.forEach((d, i) => {
      const [side, ahead] = DOGS[i]!;
      const line = this.lines[i]!;
      d.root.visible = running;
      line.mesh.visible = running;
      if (!running) return;
      const to = { x: x + hx * ahead - hz * side, z: z + hz * ahead + hx * side };
      const far = Math.hypot(to.x - d.root.position.x, to.z - d.root.position.z) > 3;
      const px = far ? to.x : ease(d.root.position.x, to.x, 13, dt);
      const pz = far ? to.z : ease(d.root.position.z, to.z, 13, dt);
      d.update({ id: 'dog', position: { x: px, y: pz }, facing: { x: hx, y: hz }, mode: s.phase === 'won' && !s.player.moving ? 'rest' : 'stalk' }, px, pz, dt, motion);
      const from = new THREE.Vector3(x + hx * 0.25, 0.42, z + hz * 0.25);
      const at = new THREE.Vector3(px - hx * 0.1, 0.55, pz - hz * 0.1);
      line.set([0, 0.33, 0.66, 1].map((k) => from.clone().lerp(at, k).add(new THREE.Vector3(0, -Math.sin(k * Math.PI) * 0.06, 0))), 0.026);
    });
  }

  private avalanche(s: SimSnapshot, dt: number, real: number, motion: boolean, puffs: Particles | null, smoke: Particles | null): void {
    const f = s.finale!;
    const front = f.front;
    this.wave.visible = front !== null && (f.active || s.phase === 'won' || s.phase === 'failed');
    if (!this.wave.visible || front === null) {
      this.front = 1e3;
      return;
    }
    // When it catches the sled it keeps going and buries everything.
    const over = s.phase === 'failed';
    const to = over ? front - 5 : front;
    const step = over ? real : dt;
    this.front = Math.abs(this.front - front) > 8 ? front : ease(this.front, to, over ? 1.6 : 16, step);
    if (s.phase !== 'won') this.roll += step;
    const t = this.roll;
    this.wave.position.z = this.front;
    // The two banks slide past each other, which reads as churning.
    this.banks.forEach((b, i) => {
      b.position.x = this.level.width / 2 + (motion ? Math.sin(t * (1.1 + i * 0.5) + i * 2) * (i ? -1.6 : 1.1) : 0);
      b.scale.y = (1 - i * 0.12) * (motion ? 1 + Math.sin(t * 3.1 + i * 1.7) * 0.07 : 1);
    });
    const W = this.level.width + 14;
    for (let i = 0; i < LUMPS; i++) {
      // Each lump tumbles over the crest and is overrun again.
      const speed = 0.55 + hash(i * 3.3) * 0.6;
      const k = motion ? (t * speed + hash(i * 7.1)) % 1 : hash(i * 7.1);
      const lane = hash(i * 1.9 + (motion ? Math.floor(t * speed + hash(i * 7.1)) : 0) * 0.37);
      const size = (0.45 + hash(i * 5.3) * 1.15) * Math.sin(Math.min(1, k * 4) * Math.PI / 2) * (1 - clamp01((k - 0.85) / 0.15) * 0.8);
      this.p.set(-7 + lane * W, 0.15 + Math.sin(clamp01(1 - k * 0.92) * Math.PI) * 1.15 + (1 - k) * 0.5, 2.5 - k * 2.75);
      this.e.set(-t * 7 * speed - i, hash(i) * 6, hash(i + 4) * 6);
      this.lumps!.setMatrixAt(i, this.m.compose(this.p, this.q.setFromEuler(this.e), this.s.setScalar(Math.max(0.02, size))));
    }
    this.lumps!.instanceMatrix.needsUpdate = true;
    if (!motion || s.phase === 'won') return;
    this.dust += step;
    if (this.dust < 0.05) return;
    this.dust = 0;
    const seed = t * 61;
    for (let i = 0; i < 4; i++) {
      const px = s.player.position.x + (hash(seed + i * 3.7) - 0.5) * 15;
      if (i < 3) smoke?.burst(px, 0.6, this.front + 0.6, { count: 1, color: 0xf3f8ff, speed: 0.9, up: 1.6, size: 0.5, life: 1.3, gravity: 0.2, drag: 1, grow: 0.7 });
      else puffs?.burst(px, 0.5, this.front, { count: 3, color: 0xffffff, speed: 2.6, up: 4.2, size: 0.13, life: 0.8, spread: 0.3 });
    }
  }

  /** A red light over each lost person, and a flare that climbs, hangs and drifts down. */
  private signals(s: SimSnapshot, dt: number, motion: boolean, smoke: Particles | null): void {
    const lost = new Set<string>();
    for (const sv of s.survivors) {
      if (!isParty(sv) || sv.status === 'resting' || sv.status === 'worker' || sv.status === 'following') continue;
      lost.add(sv.id);
      let v = this.flares.get(sv.id);
      if (!v) {
        v = { beam: new THREE.Mesh(this.beamGeo, this.beamMat), halo: new Halo(this.haloTex, 0xff4530, 3.6, 1), t: -hash(this.flares.size + 1) * 0.8 };
        this.flares.set(sv.id, v);
        this.root.add(v.beam, v.halo.sprite);
      }
      v.t += dt;
      const { x, y } = sv.position;
      const k = Math.max(0, v.t) % 6;
      const high = !motion ? 5 : k < 0.9 ? 1 + Math.sin((k / 0.9) * (Math.PI / 2)) * 5 : 6 - (k - 0.9) * 0.75;
      const glow = v.t < 0 ? 0 : !motion ? 0.8 : k < 5 ? 0.85 + Math.sin(v.t * 21) * 0.15 : 0.85 * (6 - k);
      v.beam.visible = v.t > 0;
      v.beam.position.set(x, 0, y);
      v.beam.scale.set(1, motion ? 0.94 + Math.sin(v.t * 5) * 0.06 : 1, 1);
      v.halo.set(x, high, y, clamp01(glow));
      if (motion && v.t > 0 && k < 0.9 && Math.floor(k * 16) !== Math.floor((k - dt) * 16)) smoke?.burst(x, high - 0.2, y, { count: 1, color: 0xff9a86, speed: 0.12, up: 0.2, size: 0.16, life: 1.5, gravity: 0, drag: 1, grow: 0.2 });
    }
    for (const [id, v] of this.flares) {
      if (lost.has(id)) continue;
      this.root.remove(v.beam, v.halo.sprite);
      v.halo.dispose();
      this.flares.delete(id);
    }
  }

  reset(): void {
    this.front = 1e3;
    for (const v of this.flares.values()) {
      this.root.remove(v.beam, v.halo.sprite);
      v.halo.dispose();
    }
    this.flares.clear();
  }

  dispose(): void {
    this.reset();
    for (const h of this.halos) h.dispose();
    for (const d of this.dogs) d.dispose();
    for (const l of this.lines) l.dispose();
    for (const b of this.banks) (b.material as THREE.Material).dispose();
    this.lumps?.dispose();
    this.beamGeo.dispose();
    this.beamMat.dispose();
  }
}
