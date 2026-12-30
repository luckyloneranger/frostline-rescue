// Fragile ice and avalanche zones in 3D. Meaning never rests on colour alone: ice shows a growing
// crack pattern and then a hole, a zone shows hatching, a border and a countdown label.
import * as THREE from 'three';
import type { AvalancheSnapshot, FragileIceSnapshot, HazardsSnapshot } from '../contracts';
import { box, clamp01, hash, Kit, KIT_MATERIAL, rock } from './kit';
import { surfaceMaterial } from './surfaces';

const ICE_MATERIAL = surfaceMaterial(0xe4f6ff, 0.5);
ICE_MATERIAL.emissive.setHex(0x143a55);
ICE_MATERIAL.transparent = true;
ICE_MATERIAL.opacity = 0.9;
const ICE = 0xa9def2;
const CRACK_MATERIAL = new THREE.MeshBasicMaterial({ color: 0x1b4668 });
const ALERT_MATERIAL = new THREE.MeshBasicMaterial({ color: 0xff4b3e });

/** Clear ice to look through, for a block round someone who froze. */
export function clearIce(): THREE.MeshPhongMaterial {
  const m = surfaceMaterial(0xe4f6ff, 0.9);
  m.emissive.setHex(0x123f63);
  m.transparent = true;
  m.opacity = 0.6;
  m.depthWrite = false;
  return m;
}

/** A person-sized block of ice with smaller spikes growing round its foot. */
export function iceBlock(): THREE.BufferGeometry {
  const crystal = (r: number, h: number): THREE.BufferGeometry => {
    const g = new THREE.CylinderGeometry(r * 0.55, r, h, 6, 1).toNonIndexed();
    g.computeVertexNormals();
    return g;
  };
  const k = new Kit().use('ice').add(crystal(0.6, 1.5), 0x9fdcff, [0, 0, 0], [0.03, 0, -0.04], 1, 0);
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05 + 0.3;
    const h = 0.4 + hash(i * 3) * 0.45;
    k.add(crystal(0.15 + hash(i) * 0.07, h), 0xb8e8ff, [Math.sin(a) * 0.55, -0.75 + h / 2, Math.cos(a) * 0.55], [Math.cos(a) * 0.4, a, -Math.sin(a) * 0.4], 1, 0);
  }
  return k.geometry(0);
}

function cracks(count: number, seed: number): THREE.Mesh {
  const k = new Kit();
  for (let i = 0; i < count; i++) {
    // Zigzag rays from a point near the middle to the rim.
    let a = (i / count) * Math.PI * 2 + hash(seed + i) * 0.7;
    let x = 0;
    let z = 0;
    for (let j = 0; j < 3; j++) {
      const len = 0.16 + hash(seed + i * 5 + j) * 0.05;
      const nx = x + Math.cos(a) * len;
      const nz = z + Math.sin(a) * len;
      k.add(box(len + 0.02, 0.012, 0.035 - j * 0.008), 0xffffff, [(x + nx) / 2, 0.062, (z + nz) / 2], [0, -a, 0], 1, 0);
      x = nx;
      z = nz;
      a += (hash(seed + i * 3 + j * 11) - 0.5) * 1.4;
    }
  }
  const m = k.mesh(CRACK_MATERIAL, false);
  return m;
}

interface IceTile {
  readonly group: THREE.Group;
  readonly slab: THREE.Mesh;
  readonly few: THREE.Mesh;
  readonly many: THREE.Mesh;
  readonly alert: THREE.Mesh;
  readonly chunks: THREE.Group;
  sink: number;
}

interface Roller {
  readonly mesh: THREE.Mesh;
  x: number;
  z: number;
  vx: number;
  readonly r: number;
  readonly end: number;
  wait: number;
}

export class Hazards {
  readonly root = new THREE.Group();
  private readonly ice = new Map<string, IceTile>();
  private readonly zones = new Map<string, { mesh: THREE.Mesh; mat: THREE.ShaderMaterial }>();
  private rollers: Roller[] = [];
  private time = 0;

  private tile(i: FragileIceSnapshot): IceTile {
    const seed = i.position.x * 3.1 + i.position.y * 7.7;
    const group = new THREE.Group();
    group.position.set(i.position.x, 0, i.position.y);
    const slab = new Kit().use('ice').add(box(1.04, 0.06, 1.04, 0.015), ICE, [0, 0, 0], [0, 0, 0], 1, 0).mesh(ICE_MATERIAL);
    slab.castShadow = false;
    slab.position.y = 0.03;
    slab.receiveShadow = true;
    const few = cracks(3, seed);
    const many = cracks(8, seed + 2);
    const edge = new Kit();
    for (const [x, z, w, d] of [[0, -0.47, 1, 0.07], [0, 0.47, 1, 0.07], [-0.47, 0, 0.07, 1], [0.47, 0, 0.07, 1]] as const) edge.add(box(w, 0.02, d), 0xffffff, [x, 0.07, z], [0, 0, 0], 1, 0);
    const alert = edge.mesh(ALERT_MATERIAL, false);
    const chunks = new THREE.Group();
    for (let c = 0; c < 4; c++) {
      const m = new Kit().use('ice').add(rock(0.2 + hash(seed + c) * 0.08, 2, seed + c, 0.1), ICE, [0, 0, 0], [0, 0, 0], [1, 0.3, 1]).mesh(ICE_MATERIAL);
      m.position.set((hash(seed + c * 2) - 0.5) * 0.65, 0.02, (hash(seed + c * 3) - 0.5) * 0.65);
      m.rotation.y = c;
      chunks.add(m);
    }
    group.add(slab, few, many, alert, chunks);
    this.root.add(group);
    const t = { group, slab, few, many, alert, chunks, sink: i.stage === 'broken' ? 1 : 0 };
    this.ice.set(i.id, t);
    return t;
  }

  private zone(a: AvalancheSnapshot): { mesh: THREE.Mesh; mat: THREE.ShaderMaterial } {
    const { x, y, width, height } = a.rect;
    const g = new THREE.PlaneGeometry(width, height);
    g.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false,
      uniforms: { uT: { value: 0 }, uS: { value: new THREE.Vector2(width, height) } },
      vertexShader: 'varying vec2 vP; void main(){ vP = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform float uT; uniform vec2 uS; varying vec2 vP;
void main(){ vec2 p = vP * uS; vec2 e = min(p, uS - p); float edge = step(min(e.x, e.y), .13);
float hatch = step(.5, fract((p.x + p.y) * .9 - uT * .8));
vec3 c = mix(vec3(1., .23, .17), vec3(1.), edge * step(.5, fract((p.x - p.y) * 1.2 + uT)));
gl_FragColor = vec4(c, max(edge * .95, .16 + hatch * .34));
#include <colorspace_fragment>
}`,
    });
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(x + width / 2, 0.06, y + height / 2);
    mesh.renderOrder = 4;
    this.root.add(mesh);
    const z = { mesh, mat };
    this.zones.set(a.id, z);
    return z;
  }

  /** Send snow boulders across a zone from the nearer side wall. */
  fall(a: AvalancheSnapshot, width: number, motion: boolean): void {
    if (!motion) return;
    const { rect } = a;
    const right = rect.x + rect.width / 2 > width / 2;
    for (let i = 0; i < 22; i++) {
      const r = 0.2 + hash(i * 1.7) * 0.32;
      const mesh = new Kit().use('snow').add(rock(r, 2, i, 0.25), 0xf4f9ff, [0, 0, 0], [i, i * 2, 0], 1, 0.12).mesh(KIT_MATERIAL);
      const x = right ? rect.x + rect.width + 0.6 : rect.x - 0.6;
      const reach = 0.3 + hash(i * 5.3) * rect.width;
      this.rollers.push({ mesh, x, z: rect.y + 0.2 + hash(i * 3.9) * (rect.height - 0.4), vx: right ? -1 : 1, r, end: right ? x - reach : x + reach, wait: hash(i * 9.1) * 0.35 });
      mesh.visible = false;
      this.root.add(mesh);
    }
  }

  /** Rollers that reached their spot this frame, for puffs of snow. */
  update(h: HazardsSnapshot | undefined, dt: number, motion: boolean): { x: number; z: number }[] {
    this.time += motion ? dt : 0;
    for (const i of h?.ice ?? []) {
      const t = this.ice.get(i.id) ?? this.tile(i);
      const broken = i.stage === 'broken';
      t.slab.visible = !broken;
      t.few.visible = i.stage === 'cracked';
      t.many.visible = i.stage === 'critical';
      t.alert.visible = i.stage === 'critical';
      t.chunks.visible = broken;
      t.sink = broken ? Math.min(1, t.sink + dt * 1.5) : 0;
      if (broken) t.chunks.children.forEach((c, n) => {
        c.position.y = (motion ? Math.sin(this.time * 1.8 + n * 1.7) * 0.03 : 0) + (1 - t.sink) * 0.3 * Math.sin(t.sink * Math.PI);
        c.rotation.x = motion ? Math.sin(this.time * 1.3 + n) * 0.12 : 0;
      });
    }
    for (const a of h?.avalanches ?? []) {
      const z = this.zones.get(a.id) ?? this.zone(a);
      z.mesh.visible = a.phase === 'warning';
      z.mat.uniforms.uT!.value = this.time;
    }
    const landed: { x: number; z: number }[] = [];
    this.rollers = this.rollers.filter((b) => {
      b.wait -= dt;
      if (b.wait > 0) return true;
      b.mesh.visible = true;
      b.x += b.vx * dt * 7.5;
      const k = clamp01(Math.abs(b.end - b.x) / 4);
      b.mesh.position.set(b.x, b.r + k * 0.9 + Math.abs(Math.sin(b.x * 3)) * 0.25, b.z);
      b.mesh.rotation.z -= b.vx * dt * 14;
      if ((b.end - b.x) * b.vx > 0) return true;
      landed.push({ x: b.x, z: b.z });
      this.root.remove(b.mesh);
      b.mesh.geometry.dispose();
      return false;
    });
    return landed;
  }

  clear(): void {
    for (const b of this.rollers) {
      this.root.remove(b.mesh);
      b.mesh.geometry.dispose();
    }
    this.rollers = [];
  }

  dispose(): void {
    this.clear();
    for (const z of this.zones.values()) z.mat.dispose();
  }
}
