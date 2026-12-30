// Small modelling kit: builds one vertex-coloured mesh out of many primitives, so a whole hut or a
// character limb costs a single draw call. All shapes are original and generated in code.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { packSurface, surfaceMaterial, surfaceSize, type Surface } from './surfaces';

export type V3 = readonly [number, number, number];

/** Shared material for everything built with the kit. */
export const KIT_MATERIAL = surfaceMaterial(0xcfe6ff, 0.34);
/** Unlit variant for flames, lit windows and glowing parts. */
export const GLOW_MATERIAL = new THREE.MeshBasicMaterial({ vertexColors: true });

/** Lay the pattern on a part in tiles, with the grain running along it. */
function patternCoords(g: THREE.BufferGeometry, s: Surface, shift: number): Float32Array {
  const p = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  const nm = g.getAttribute('normal');
  const out = new Float32Array(p.count * 2);
  const size = surfaceSize(s);
  const bb = g.boundingBox as THREE.Box3;
  const d = bb.getSize(new THREE.Vector3());
  const wrap = g.userData.wrap as readonly [number, number] | undefined;
  // Whole repeats round a closed shape, so no seam shows.
  const across = wrap ? Math.max(1, Math.round(wrap[0] / size)) : 0;
  const along = wrap ? wrap[1] / size : 0;
  const lift = hash(shift);
  const slide = hash(shift + 0.5);
  for (let i = 0; i < p.count; i++) {
    const cap = g.userData.caps === true && Math.abs(nm.getY(i)) > 0.99;
    if (s === 'end') {
      out[i * 2] = (p.getX(i) - bb.min.x) / Math.max(1e-4, d.x);
      out[i * 2 + 1] = (p.getZ(i) - bb.min.z) / Math.max(1e-4, d.z);
    } else if (wrap && !cap) {
      out[i * 2] = uv.getX(i) * across + slide;
      out[i * 2 + 1] = uv.getY(i) * along + lift;
    } else {
      // Look at the part from the side it faces most.
      const n = [Math.abs(nm.getX(i)), Math.abs(nm.getY(i)), Math.abs(nm.getZ(i))] as const;
      const q = [p.getX(i), p.getY(i), p.getZ(i)] as const;
      const k = n[0] >= n[1] && n[0] >= n[2] ? 0 : n[1] >= n[2] ? 1 : 2;
      const o = [0, 1, 2].filter((e) => e !== k) as [0 | 1 | 2, 0 | 1 | 2];
      const len = [d.x, d.y, d.z] as const;
      const [a, b] = len[o[0]] > len[o[1]] ? [o[1], o[0]] : o;
      out[i * 2] = q[a] / size + slide + k * 0.31;
      out[i * 2 + 1] = q[b] / size + lift;
    }
  }
  return out;
}

/** Darken vertices tucked into corners: looks along the normal through a coarse grid of the model. */
function shadeCorners(g: THREE.BufferGeometry, strength: number): void {
  const p = g.getAttribute('position');
  const nm = g.getAttribute('normal');
  const col = g.getAttribute('color') as THREE.BufferAttribute;
  const idx = g.index as THREE.BufferAttribute;
  g.computeBoundingBox();
  const bb = g.boundingBox as THREE.Box3;
  const size = bb.getSize(new THREE.Vector3());
  const cell = Math.max(size.x, size.y, size.z, 0.05) / 30;
  const nx = Math.ceil(size.x / cell) + 1;
  const ny = Math.ceil(size.y / cell) + 1;
  const nz = Math.ceil(size.z / cell) + 1;
  const full = new Uint8Array(nx * ny * nz);
  const at = (x: number, y: number, z: number): number => {
    const i = Math.floor((x - bb.min.x) / cell);
    const j = Math.floor((y - bb.min.y) / cell);
    const k = Math.floor((z - bb.min.z) / cell);
    return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1 : (k * ny + j) * nx + i;
  };
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let t = 0; t < idx.count; t += 3) {
    a.fromBufferAttribute(p, idx.getX(t));
    b.fromBufferAttribute(p, idx.getX(t + 1)).sub(a);
    c.fromBufferAttribute(p, idx.getX(t + 2)).sub(a);
    const n = Math.min(24, Math.ceil(Math.max(b.length(), c.length(), b.distanceTo(c)) / cell));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) {
      const u = i / n;
      const v = j / n;
      const q = at(a.x + b.x * u + c.x * v, a.y + b.y * u + c.y * v, a.z + b.z * u + c.z * v);
      if (q >= 0) full[q] = 1;
    }
  }
  const dirs: THREE.Vector3[] = [];
  for (let i = 0; i < 14; i++) {
    const y = 1 - ((i + 0.5) / 14) * 2;
    const r = Math.sqrt(1 - y * y);
    dirs.push(new THREE.Vector3(Math.cos(i * 2.4) * r, y, Math.sin(i * 2.4) * r));
  }
  for (let i = 0; i < p.count; i++) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(nm, i);
    let hit = 0;
    let all = 0;
    for (const d of dirs) {
      const w = d.dot(b);
      if (w < 0.15) continue;
      all += w;
      for (let k = 2; k <= 6; k += 1.4) {
        const q = at(a.x + b.x * cell * 0.9 + d.x * cell * k, a.y + b.y * cell * 0.9 + d.y * cell * k, a.z + b.z * cell * 0.9 + d.z * cell * k);
        if (q >= 0 && full[q]) {
          hit += w * (1 - (k - 2) / 8);
          break;
        }
      }
    }
    const k = 1 - strength * (all > 0 ? hit / all : 0);
    // Shade leans blue, like shadow on snow.
    col.setXYZ(i, col.getX(i) * k * (0.92 + 0.08 * k), col.getY(i) * k * (0.95 + 0.05 * k), col.getZ(i) * k);
  }
}

export class Kit {
  private readonly parts: THREE.BufferGeometry[] = [];
  private surface: Surface = 'plain';
  private snow = 0;

  /** Pattern for the parts added next, and how much snow lies on their upper faces (0..1). */
  use(surface: Surface, snow = 0): this {
    this.surface = surface;
    this.snow = snow;
    return this;
  }

  /** `shade` darkens the bottom of the part (0..1), a cheap stand-in for ambient occlusion. */
  add(src: THREE.BufferGeometry, color: number, pos: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], scale: V3 | number = 1, shade = 0.12): this {
    const g = src.clone();
    g.userData = src.userData;
    g.computeBoundingBox();
    const box = g.boundingBox as THREE.Box3;
    const c = new THREE.Color(color);
    const p = g.getAttribute('position');
    if (!g.index) g.setIndex(Array.from({ length: p.count }, (_, i) => i));
    const old = g.getAttribute('color') as THREE.BufferAttribute | undefined;
    const col = new Float32Array(p.count * 3);
    const span = Math.max(1e-4, box.max.y - box.min.y);
    for (let i = 0; i < p.count; i++) {
      const k = 1 - shade * (1 - (p.getY(i) - box.min.y) / span);
      col[i * 3] = c.r * k * (old?.getX(i) ?? 1);
      col[i * 3 + 1] = c.g * k * (old?.getY(i) ?? 1);
      col[i * 3 + 2] = c.b * k * (old?.getZ(i) ?? 1);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('suv', new THREE.BufferAttribute(patternCoords(g, this.surface, this.parts.length * 1.37 + 0.2), 2));
    g.setAttribute('surf', new THREE.BufferAttribute(new Float32Array(p.count).fill(packSurface(this.surface, this.snow)), 1));
    g.deleteAttribute('uv');
    const s: V3 = typeof scale === 'number' ? [scale, scale, scale] : scale;
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...s)));
    this.parts.push(g);
    src.dispose();
    return this;
  }

  /** `corners` is how dark tucked-in places get. */
  geometry(corners = 0.6): THREE.BufferGeometry {
    // Big parts first: the shadow pass stops before rivets, buckles and shingles nobody could tell apart there.
    const sizes = new Map(this.parts.map((q) => {
      q.computeBoundingSphere();
      return [q, q.boundingSphere!.radius] as const;
    }));
    this.parts.sort((a, b) => sizes.get(b)! - sizes.get(a)!);
    const least = sizes.get(this.parts[0]!)! * 0.17;
    const outline = this.parts.reduce((n, q) => n + (sizes.get(q)! >= least ? q.index!.count : 0), 0);
    const g = mergeGeometries(this.parts);
    g.userData = { outline };
    for (const p of this.parts) p.dispose();
    this.parts.length = 0;
    if (corners > 0) shadeCorners(g, corners);
    return g;
  }

  mesh(material: THREE.Material = KIT_MATERIAL, shadow = true): THREE.Mesh {
    const m = new THREE.Mesh(this.geometry(material === GLOW_MATERIAL ? 0 : undefined), material);
    m.castShadow = shadow;
    m.receiveShadow = shadow;
    return lightShadow(m);
  }
}

/** Draw only the larger parts of a kit model into the shadow map. */
export function lightShadow<T extends THREE.Mesh>(m: T): T {
  const g = m.geometry;
  const outline = g.userData.outline as number | undefined;
  if (!outline || outline >= (g.index?.count ?? 0)) return m;
  m.onBeforeShadow = () => g.setDrawRange(0, outline);
  m.onAfterShadow = () => g.setDrawRange(0, Infinity);
  return m;
}

const wrapped = (g: THREE.BufferGeometry, around: number, along: number, caps = false): THREE.BufferGeometry => {
  g.userData = { wrap: [around, along], caps };
  return g;
};

/** Box with a small bevel, so its edges catch the light. Pass 0 for a plain one where nobody would see it. */
export function box(w: number, h: number, d: number, bevel = Math.min(w, h, d) * 0.16): THREE.BufferGeometry {
  if (bevel <= 0) return new THREE.BoxGeometry(w, h, d);
  const half = [w / 2, h / 2, d / 2] as const;
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const at = new Map<string, number>();
  // One vertex per corner and face; the bevel strips join them and blend their normals.
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) for (let f = 0; f < 3; f++) {
    const s = [sx, sy, sz];
    at.set(`${sx}${sy}${sz}${f}`, pos.length / 3);
    for (let a = 0; a < 3; a++) {
      pos.push(s[a]! * (half[a as 0] - (a === f ? 0 : bevel)));
      nor.push(a === f ? s[a]! : 0);
    }
  }
  const v = new THREE.Vector3();
  const tri = (a: number, b: number, c: number): void => {
    const g = (i: number): THREE.Vector3 => new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    const A = g(a);
    v.crossVectors(g(b).sub(A), g(c).sub(A));
    const out = v.dot(g(a).add(g(b)).add(g(c)));
    if (out > 0) idx.push(a, b, c);
    else idx.push(a, c, b);
  };
  const id = (s: readonly number[], f: number): number => at.get(`${s[0]}${s[1]}${s[2]}${f}`)!;
  for (let f = 0; f < 3; f++) {
    const [a, b] = [(f + 1) % 3, (f + 2) % 3] as const;
    for (const s of [-1, 1]) {
      const c = (i: number, j: number): number[] => {
        const r = [0, 0, 0];
        r[f] = s;
        r[a] = i;
        r[b] = j;
        return r;
      };
      tri(id(c(-1, -1), f), id(c(1, -1), f), id(c(1, 1), f));
      tri(id(c(-1, -1), f), id(c(1, 1), f), id(c(-1, 1), f));
    }
    // Edges running along axis f, between the faces of the other two axes.
    for (const i of [-1, 1]) for (const j of [-1, 1]) {
      const lo = [0, 0, 0];
      lo[f] = -1;
      lo[a] = i;
      lo[b] = j;
      const hi = [...lo];
      hi[f] = 1;
      tri(id(lo, a), id(hi, a), id(hi, b));
      tri(id(lo, a), id(hi, b), id(lo, b));
    }
  }
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) tri(id([sx, sy, sz], 0), id([sx, sy, sz], 1), id([sx, sy, sz], 2));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  return g;
}

export const cyl = (rt: number, rb: number, h: number, n = 10): THREE.BufferGeometry => wrapped(new THREE.CylinderGeometry(rt, rb, h, n), (rt + rb) * Math.PI, h, true);
export const cone = (r: number, h: number, n = 10): THREE.BufferGeometry => wrapped(new THREE.ConeGeometry(r, h, n), r * Math.PI, h, true);
export const ball = (r: number, w = 12, h = 9): THREE.BufferGeometry => wrapped(new THREE.SphereGeometry(r, w, h), r * Math.PI * 2, r * Math.PI);
export const capsule = (r: number, len: number): THREE.BufferGeometry => wrapped(new THREE.CapsuleGeometry(r, len, 4, 10), r * Math.PI * 2, len + r * 2);
export const ring = (r: number, tube: number, n = 16, m = 6): THREE.BufferGeometry => {
  const g = wrapped(new THREE.TorusGeometry(r, tube, m, n), tube * Math.PI * 2, r * Math.PI * 2);
  // Run the pattern round the ring, not round the tube.
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i));
  return g;
};

/** Smooth-shaded lump: an even ball pushed in and out by noise, with a few flattened sides like split stone. */
export function rock(r: number, detail = 2, seed = 1, rough = 0.2): THREE.BufferGeometry {
  const g = mergeVertices(new THREE.IcosahedronGeometry(1, detail).deleteAttribute('uv').deleteAttribute('normal'), 1e-3);
  const v = new THREE.Vector3();
  const cuts = Array.from({ length: 7 }, (_, i) => ({
    n: new THREE.Vector3(hash(seed + i * 3.1) - 0.5, hash(seed + i * 5.7) - 0.45, hash(seed + i * 9.3) - 0.5).normalize(),
    d: 0.7 + hash(seed + i * 1.9) * 0.2,
  }));
  sculpt(g, (p) => {
    v.copy(p);
    let k = 1 + (wobble(p.x * 1.7 + seed, p.y * 1.7, p.z * 1.7) - 0.5) * rough * 2;
    for (const c of cuts) k = Math.min(k, c.d / Math.max(0.01, v.dot(c.n)));
    p.multiplyScalar(k * r);
  });
  return g;
}

/** Smooth 3D noise, 0..1. */
export function wobble(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const s = (t: number): number => t * t * (3 - 2 * t);
  const fx = s(x - ix);
  const fy = s(y - iy);
  const fz = s(z - iz);
  let out = 0;
  for (let i = 0; i < 8; i++) {
    const a = i & 1;
    const b = (i >> 1) & 1;
    const c = i >> 2;
    out += hash((ix + a) * 3.17 + (iy + b) * 7.31 + (iz + c) * 13.13) * (a ? fx : 1 - fx) * (b ? fy : 1 - fy) * (c ? fz : 1 - fz);
  }
  return out;
}

/** Move every vertex with `fn`, then smooth the shading again (also across texture seams). */
export function sculpt(g: THREE.BufferGeometry, fn: (p: THREE.Vector3) => void): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    fn(v);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const n = g.getAttribute('normal');
  const seen = new Map<string, number[]>();
  for (let i = 0; i < p.count; i++) {
    const k = `${Math.round(p.getX(i) * 5e3)},${Math.round(p.getY(i) * 5e3)},${Math.round(p.getZ(i) * 5e3)}`;
    const l = seen.get(k);
    if (l) l.push(i);
    else seen.set(k, [i]);
  }
  for (const l of seen.values()) {
    if (l.length < 2) continue;
    v.set(0, 0, 0);
    for (const i of l) v.add(new THREE.Vector3().fromBufferAttribute(n, i));
    v.normalize();
    for (const i of l) n.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

/** Paint a part before adding it: `fn` returns the shade factor for red, green and blue at a point. */
export function paint(g: THREE.BufferGeometry, fn: (p: THREE.Vector3) => readonly [number, number, number]): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  const v = new THREE.Vector3();
  const out = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) out.set(fn(v.fromBufferAttribute(p, i)), i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(out, 3));
  return g;
}

/** One cross-section of a `loft`: centre, half width (x) and half depth (z). */
export type Section = readonly [y: number, rx: number, rz: number, x?: number, z?: number];

/**
 * A smooth skin over a row of oval cross-sections, from the first to the last. Used for coats, sleeves,
 * heads, boots and animals. `shape` pushes the skin in or out: angle 0 faces +z, t runs 0..1 along it.
 */
export function loft(rows: readonly Section[], sides = 14, per = 2, shape?: (angle: number, t: number) => number): THREE.BufferGeometry {
  const pick = (i: number, k: number): number => rows[Math.min(rows.length - 1, Math.max(0, i))]![k as 0] ?? 0;
  const steps = (rows.length - 1) * per;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let girth = 0;
  let len = 0;
  for (let r = 0; r <= steps; r++) {
    const i = Math.min(rows.length - 2, Math.floor(r / per));
    const t = r / per - i;
    // Catmull-Rom between the given sections.
    const at = (k: number): number => {
      const [a, b, c, d] = [pick(i - 1, k), pick(i, k), pick(i + 1, k), pick(i + 2, k)];
      return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    };
    const [y, rx, rz, cx, cz] = [at(0), Math.max(0, at(1)), Math.max(0, at(2)), at(3), at(4)];
    girth = Math.max(girth, (rx + rz) * Math.PI);
    for (let j = 0; j <= sides; j++) {
      const a = ((j % sides) / sides) * Math.PI * 2;
      const k = shape ? shape(a > Math.PI ? a - Math.PI * 2 : a, r / steps) : 1;
      pos.push(cx + Math.sin(a) * rx * k, y, cz + Math.cos(a) * rz * k);
      uv.push(j / sides, r / steps);
      if (r < steps && j < sides) {
        const o = r * (sides + 1) + j;
        idx.push(o, o + 1, o + sides + 1, o + 1, o + sides + 2, o + sides + 1);
      }
    }
  }
  for (let i = 1; i < rows.length; i++) len += Math.hypot(pick(i, 0) - pick(i - 1, 0), pick(i, 4) - pick(i - 1, 4), pick(i, 3) - pick(i - 1, 3));
  // Built upward; flip the faces when the sections run downward.
  if (pick(rows.length - 1, 0) < pick(0, 0)) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2]!, idx[i + 1]!];
  const g = wrapped(new THREE.BufferGeometry(), girth, len);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return sculpt(g, () => undefined);
}

/** A ring of thick fur with a ragged outline (collars, cuffs and hems). Lies flat round the y axis. */
export function furRing(r: number, tube: number, n = 18, seed = 1, squash = 1): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(r, tube, 7, n * 2);
  g.rotateX(Math.PI / 2);
  sculpt(g, (p) => {
    const a = Math.atan2(p.x, p.z);
    const cx = Math.sin(a) * r;
    const cz = Math.cos(a) * r;
    const j = Math.round((a / (Math.PI * 2)) * n * 2);
    const tilt = Math.round(Math.atan2(p.y, Math.hypot(p.x, p.z) - r) * 3);
    const k = 0.78 + hash(((j + n * 2) % (n * 2)) * 1.7 + tilt * 5.3 + seed) * 0.46 + ((j + tilt) % 2 ? 0.12 : -0.06);
    p.set(cx + (p.x - cx) * k, p.y * k * squash, cz + (p.z - cz) * k);
  });
  return wrapped(g, tube * 6.3, r * 6.3);
}

/** Deterministic hash noise in 0..1 for decoration placement (never used by the simulation). */
export function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
/** Frame-rate independent ease toward a target. */
export const ease = (from: number, to: number, rate: number, dt: number): number => to + (from - to) * Math.exp(-rate * dt);
/** Overshooting pop for things that appear (0..1 in, about 1 out). */
export const popOut = (t: number): number => {
  const x = clamp01(t) - 1;
  return 1 + 2.7 * x * x * x + 1.7 * x * x;
};
