// Particles (snow puffs, sparks, smoke, confetti), falling snow, the rope ribbon and progress rings.
import * as THREE from 'three';
import { packSurface, surfaceMaterial } from './surfaces';
import { clamp01, hash } from './kit';

const MAX = 420;

interface Particle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  g: number; drag: number;
  size: number; grow: number;
  life: number; t: number;
  r: number; gr: number; b: number;
}

export interface Burst {
  readonly count: number;
  readonly color: number;
  readonly speed: number;
  readonly up: number;
  readonly size: number;
  readonly life: number;
  readonly gravity?: number;
  readonly drag?: number;
  readonly grow?: number;
  readonly spread?: number;
}

export class Particles {
  readonly mesh: THREE.InstancedMesh;
  private list: Particle[] = [];
  private readonly c = new THREE.Color();
  private seed = 1;
  private readonly m4 = new THREE.Matrix4();
  private readonly at = new THREE.Vector3();
  private readonly sc = new THREE.Vector3();
  constructor(unlit: boolean, soft = false) {
    const geo = soft ? new THREE.PlaneGeometry(2.6, 2.6) : new THREE.IcosahedronGeometry(1, 1);
    const mat = soft ? new THREE.MeshBasicMaterial({ map: dotTexture(), transparent: true, opacity: 0.55, depthWrite: false })
      : unlit ? new THREE.MeshBasicMaterial() : new THREE.MeshLambertMaterial({ emissive: 0x33475c });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }
  private rnd(): number {
    return hash(this.seed++ % 9973);
  }
  burst(x: number, y: number, z: number, b: Burst): void {
    this.c.setHex(b.color);
    for (let i = 0; i < b.count && this.list.length < MAX; i++) {
      const a = this.rnd() * Math.PI * 2;
      const v = b.speed * (0.35 + this.rnd() * 0.65);
      const sp = b.spread ?? 0.15;
      this.list.push({
        x: x + (this.rnd() - 0.5) * sp * 2, y: y + this.rnd() * 0.15, z: z + (this.rnd() - 0.5) * sp * 2,
        vx: Math.cos(a) * v, vy: b.up * (0.5 + this.rnd() * 0.7), vz: Math.sin(a) * v,
        g: b.gravity ?? 9, drag: b.drag ?? 1, size: b.size * (0.6 + this.rnd() * 0.7), grow: b.grow ?? 0,
        life: b.life * (0.7 + this.rnd() * 0.5), t: 0, r: this.c.r, gr: this.c.g, b: this.c.b,
      });
    }
  }
  /** `facing` turns soft puffs toward the camera. */
  update(dt: number, facing?: THREE.Quaternion): void {
    const m = this.mesh.instanceMatrix.array as Float32Array;
    const col = (this.mesh.instanceColor as THREE.InstancedBufferAttribute).array as Float32Array;
    let n = 0;
    for (const p of this.list) {
      p.t += dt;
      if (p.t >= p.life) continue;
      const d = Math.exp(-p.drag * dt);
      p.vx *= d; p.vz *= d; p.vy = p.vy * d - p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.g > 0 && p.y < 0.03) { p.y = 0.03; p.vy *= -0.2; }
      const k = p.t / p.life;
      const s = (p.size + p.grow * p.t) * (k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4);
      const o = n * 16;
      m.fill(0, o, o + 16);
      if (facing) {
        this.m4.compose(this.at.set(p.x, p.y, p.z), facing, this.sc.setScalar(Math.max(1e-4, s)));
        this.m4.toArray(m, o);
      } else m[o] = m[o + 5] = m[o + 10] = s;
      m[o + 12] = p.x; m[o + 13] = p.y; m[o + 14] = p.z; m[o + 15] = 1;
      col[n * 3] = p.r; col[n * 3 + 1] = p.gr; col[n * 3 + 2] = p.b;
      n++;
    }
    this.list = this.list.filter((p) => p.t < p.life);
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    (this.mesh.instanceColor as THREE.InstancedBufferAttribute).needsUpdate = true;
  }
  clear(): void {
    this.list = [];
    this.mesh.count = 0;
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

/** Round soft dot used by the falling snow. */
export function dotTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.5, 'rgba(255,255,255,.85)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(c);
}

const FLAKES = 900;
const BOX = 20;
const TALL = 11;

export class Snowfall {
  readonly points: THREE.Points;
  private readonly tex = dotTexture();
  private readonly pos = new Float32Array(FLAKES * 3);
  private rate = 0;
  constructor() {
    for (let i = 0; i < FLAKES; i++) {
      this.pos[i * 3] = hash(i) * BOX;
      this.pos[i * 3 + 1] = hash(i + 0.3) * TALL;
      this.pos[i * 3 + 2] = hash(i + 0.6) * BOX;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    const m = new THREE.PointsMaterial({ map: this.tex, size: 0.13, transparent: true, depthWrite: false, opacity: 0.9, fog: false });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
  }
  /** `rate` 0..1; wind grows with it. The box wraps round the camera target so snow is everywhere. */
  update(dt: number, rate: number, cx: number, cz: number, motion: boolean): void {
    this.rate += (rate - this.rate) * (1 - Math.exp(-1.5 * dt));
    const n = Math.floor(FLAKES * this.rate);
    this.points.geometry.setDrawRange(0, n);
    if (n === 0) return;
    const wind = motion ? 0.5 + this.rate * this.rate * 11 : 0.2;
    const fall = motion ? 1.1 + this.rate * 3.6 : 0.6;
    const x0 = cx - BOX / 2;
    const z0 = cz - BOX / 2;
    const p = this.pos;
    for (let i = 0; i < n; i++) {
      const k = 0.7 + (i % 7) * 0.09;
      let x = p[i * 3]! + wind * k * dt;
      let y = p[i * 3 + 1]! - fall * k * dt;
      let z = p[i * 3 + 2]! + wind * 0.35 * k * dt;
      if (y < 0) y += TALL;
      x = x0 + ((((x - x0) % BOX) + BOX) % BOX);
      z = z0 + ((((z - z0) % BOX) + BOX) % BOX);
      p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = z;
    }
    (this.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.points.material as THREE.PointsMaterial).size = 0.1 + this.rate * 0.1;
  }
  dispose(): void {
    this.tex.dispose();
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}

const ROPE_PTS = 180;
const SIDES = 5;

/** Thick rope drawn through a list of points. Buffers are reused every frame. */
export class Rope {
  readonly mesh: THREE.Mesh;
  private readonly mat = surfaceMaterial(0xfff0d0, 0.3);
  private readonly pos = new Float32Array(ROPE_PTS * SIDES * 3);
  private readonly nor = new Float32Array(ROPE_PTS * SIDES * 3);
  constructor() {
    const g = new THREE.BufferGeometry();
    const col = new Float32Array(ROPE_PTS * SIDES * 3);
    const uv = new Float32Array(ROPE_PTS * SIDES * 2);
    const a = new THREE.Color(0xf5a02a);
    const b = new THREE.Color(0xf7c56a);
    const idx: number[] = [];
    for (let i = 0; i < ROPE_PTS; i++) {
      for (let s = 0; s < SIDES; s++) {
        (i % 3 < 2 ? a : b).toArray(col, (i * SIDES + s) * 3);
        // Mirrored round the rope, so the twist has no seam.
        uv.set([Math.abs(s / SIDES - 0.5) * 2, i * 0.5], (i * SIDES + s) * 2);
        if (i === ROPE_PTS - 1) continue;
        const p = i * SIDES + s;
        const q = i * SIDES + ((s + 1) % SIDES);
        idx.push(p, p + SIDES, q, q, p + SIDES, q + SIDES);
      }
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('suv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('surf', new THREE.BufferAttribute(new Float32Array(ROPE_PTS * SIDES).fill(packSurface('rope', 0)), 1));
    g.setIndex(idx);
    this.glow(0);
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
  }
  /** 0 = plain rope, 1 = lit up, more = white hot. */
  glow(k: number): void {
    this.mat.emissive.setRGB(0.042 + k * 0.85, 0.012 + k * 0.46, k * 0.05);
  }
  set(points: readonly THREE.Vector3[], radius = 0.05): void {
    const n = Math.min(points.length, ROPE_PTS);
    this.mesh.visible = n >= 2;
    if (n < 2) return;
    for (let i = 0; i < n; i++) {
      const p = points[i]!;
      const a = points[Math.max(0, i - 1)]!;
      const b = points[Math.min(n - 1, i + 1)]!;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const l = Math.hypot(dx, dz) || 1;
      const sx = -dz / l;
      const sz = dx / l;
      for (let s = 0; s < SIDES; s++) {
        const ang = (s / SIDES) * Math.PI * 2;
        const u = Math.cos(ang);
        const v = Math.sin(ang);
        const o = (i * SIDES + s) * 3;
        this.nor[o] = sx * u; this.nor[o + 1] = v; this.nor[o + 2] = sz * u;
        this.pos[o] = p.x + sx * u * radius; this.pos[o + 1] = p.y + v * radius; this.pos[o + 2] = p.z + sz * u * radius;
      }
    }
    const g = this.mesh.geometry;
    g.setDrawRange(0, (n - 1) * SIDES * 6);
    g.getAttribute('position').needsUpdate = true;
    g.getAttribute('normal').needsUpdate = true;
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

/** Flat progress ring on the ground (warming a survivor, confirming a build). */
export class ProgressRing {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;
  constructor(radius: number, color: number) {
    const g = new THREE.RingGeometry(radius * 0.82, radius, 40);
    g.rotateX(-Math.PI / 2);
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      uniforms: { uP: { value: 0 }, uC: { value: new THREE.Color(color) } },
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'uniform float uP; uniform vec3 uC; varying vec2 vP; void main(){ float a = fract(atan(vP.x, -vP.y) / 6.2831853 + 1.); float on = step(a, uP); gl_FragColor = vec4(mix(vec3(1.), uC, on), mix(.35, 1., on)); \n#include <colorspace_fragment>\n }',
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
  }
  set(x: number, z: number, progress: number | null): void {
    this.mesh.visible = progress !== null;
    if (progress === null) return;
    this.mesh.position.set(x, 0.05, z);
    this.mat.uniforms.uP!.value = clamp01(progress);
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

/** Layered low-poly flame with sparks handled by the caller. */
export class Flame {
  readonly group = new THREE.Group();
  private readonly cones: THREE.Mesh[] = [];
  private t = 0;
  constructor() {
    const specs = [[0.36, 0.95, 0xff5a1a], [0.27, 0.72, 0xffa21f], [0.16, 0.48, 0xffef9a]] as const;
    specs.forEach(([r, h, c], i) => {
      // Teardrop: round at the bottom, drawn out to a tip.
      const g = new THREE.LatheGeometry([[0, 0], [0.7, 0.05], [1, 0.2], [0.86, 0.42], [0.5, 0.68], [0.18, 0.88], [0, 1]].map(([x, y]) => new THREE.Vector2(x! * r, y! * h)), 12);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.94 }));
      m.position.set(i * 0.035, 0.02, i * 0.13);
      this.cones.push(m);
      this.group.add(m);
    });
  }
  update(dt: number, strength: number, motion: boolean): void {
    this.t += dt * (motion ? 1 : 0.25);
    this.group.visible = strength > 0.02;
    this.cones.forEach((c, i) => {
      const f = Math.sin(this.t * (11 + i * 3.1) + i) * 0.13 + Math.sin(this.t * (17 + i * 5) + i * 2) * 0.08;
      c.scale.set(strength * (1 - f * 0.6), strength * (1 + f), strength * (1 - f * 0.6));
      c.rotation.set(Math.sin(this.t * 6 + i) * 0.1, this.t * (1 + i), Math.cos(this.t * 5 + i * 2) * 0.1);
    });
  }
  dispose(): void {
    for (const c of this.cones) {
      c.geometry.dispose();
      (c.material as THREE.Material).dispose();
    }
  }
}

/** Soft additive halo for lamps, fires and windows. */
export class Halo {
  readonly sprite: THREE.Sprite;
  private readonly mat: THREE.SpriteMaterial;
  constructor(tex: THREE.Texture, color: number, private readonly size: number, private readonly alpha: number) {
    this.mat = new THREE.SpriteMaterial({ map: tex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: alpha, fog: false });
    this.sprite = new THREE.Sprite(this.mat);
  }
  set(x: number, y: number, z: number, k: number): void {
    this.sprite.visible = k > 0.01;
    this.sprite.position.set(x, y, z);
    this.sprite.scale.setScalar(this.size * (0.75 + k * 0.25));
    this.mat.opacity = this.alpha * k;
  }
  dispose(): void {
    this.mat.dispose();
  }
}

/** Very soft falloff, so halos never show an edge. */
export function haloTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [k, a] of [[0, 1], [0.15, 0.62], [0.35, 0.28], [0.6, 0.09], [1, 0]] as const) r.addColorStop(k, `rgba(255,255,255,${a})`);
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

const PRINTS = 90;

/** Footprints the hero leaves in fresh snow; the oldest fade away. */
export class Footprints {
  readonly mesh: THREE.InstancedMesh;
  private n = 0;
  private side = 1;
  private lx = 0;
  private lz = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly spots: { x: number; z: number; yaw: number }[] = [];
  constructor() {
    const g = new THREE.CircleGeometry(1, 10);
    g.rotateX(-Math.PI / 2);
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0x6f93c4, transparent: true, opacity: 0.34, depthWrite: false }), PRINTS);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }
  step(x: number, z: number, yaw: number, soft: boolean): void {
    if (Math.hypot(x - this.lx, z - this.lz) < 0.34) return;
    this.lx = x;
    this.lz = z;
    this.side = -this.side;
    if (!soft) return;
    this.spots[this.n % PRINTS] = { x: x + Math.cos(yaw) * 0.12 * this.side, z: z - Math.sin(yaw) * 0.12 * this.side, yaw };
    this.n++;
    const count = this.spots.length;
    this.spots.forEach((s, i) => {
      const age = (this.n - 1 - i + PRINTS) % PRINTS;
      const k = Math.min(1, (PRINTS - age) / 25);
      this.m.compose(new THREE.Vector3(s.x, 0.012, s.z), this.q.setFromAxisAngle(this.up, s.yaw), new THREE.Vector3(0.085 * k, 1, 0.14 * k));
      this.mesh.setMatrixAt(i, this.m);
    });
    this.mesh.count = count;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear(): void {
    this.n = 0;
    this.spots.length = 0;
    this.mesh.count = 0;
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
