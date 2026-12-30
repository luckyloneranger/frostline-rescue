// Small modelling kit: builds one vertex-coloured mesh out of many primitives, so a whole hut or a
// character limb costs a single draw call. All shapes are original and generated in code.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type V3 = readonly [number, number, number];

/**
 * Matte material with a cool rim light, so shapes separate from the snow like in a rendered cartoon.
 * `glint` adds tiny sparkles (snow only).
 */
export function rimMaterial(rim: number, strength: number, glint = 0): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  const c = new THREE.Color(rim);
  m.onBeforeCompile = (s) => {
    if (glint > 0) {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSpot;')
        .replace('#include <project_vertex>', `#include <project_vertex>
vSpot = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).xyz;`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vSpot;');
    }
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `
float rimK = pow(1. - saturate(dot(normalize(normal), normalize(vViewPosition))), 2.6);
outgoingLight += vec3(${c.r.toFixed(3)}, ${c.g.toFixed(3)}, ${c.b.toFixed(3)}) * rimK * ${strength.toFixed(2)} * (.35 + dot(outgoingLight, vec3(.33)));
${glint > 0 ? `vec3 gc = floor(vSpot * 34.);
float gs = fract(sin(dot(gc, vec3(12.98, 78.23, 37.71))) * 43758.5);
outgoingLight += vec3(.9, .97, 1.) * step(.9965, gs) * step(.55, normal.y) * ${glint.toFixed(2)};` : ''}
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `rim-${rim}-${strength}-${glint}`;
  return m;
}

/** Shared material for everything built with the kit. */
export const KIT_MATERIAL = rimMaterial(0xcfe6ff, 0.3);
/** Unlit variant for flames, lit windows and glowing parts. */
export const GLOW_MATERIAL = new THREE.MeshBasicMaterial({ vertexColors: true });

export class Kit {
  private readonly parts: THREE.BufferGeometry[] = [];

  /** `shade` darkens the bottom of the part (0..1), a cheap stand-in for ambient occlusion. */
  add(src: THREE.BufferGeometry, color: number, pos: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], scale: V3 | number = 1, shade = 0.18): this {
    const g = src.index ? src.toNonIndexed() : src.clone();
    g.computeBoundingBox();
    const box = g.boundingBox as THREE.Box3;
    const c = new THREE.Color(color);
    const p = g.getAttribute('position');
    const col = new Float32Array(p.count * 3);
    const span = Math.max(1e-4, box.max.y - box.min.y);
    for (let i = 0; i < p.count; i++) {
      const k = 1 - shade * (1 - (p.getY(i) - box.min.y) / span);
      col[i * 3] = c.r * k;
      col[i * 3 + 1] = c.g * k;
      col[i * 3 + 2] = c.b * k;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.deleteAttribute('uv');
    const s: V3 = typeof scale === 'number' ? [scale, scale, scale] : scale;
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...s)));
    this.parts.push(g);
    src.dispose();
    return this;
  }

  geometry(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts);
    for (const p of this.parts) p.dispose();
    this.parts.length = 0;
    return g;
  }

  mesh(material: THREE.Material = KIT_MATERIAL, shadow = true): THREE.Mesh {
    const m = new THREE.Mesh(this.geometry(), material);
    m.castShadow = shadow;
    m.receiveShadow = shadow;
    return m;
  }
}

export const box = (w: number, h: number, d: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d);
export const cyl = (rt: number, rb: number, h: number, n = 10): THREE.BufferGeometry => new THREE.CylinderGeometry(rt, rb, h, n);
export const ball = (r: number, w = 12, h = 9): THREE.BufferGeometry => new THREE.SphereGeometry(r, w, h);
export const capsule = (r: number, len: number): THREE.BufferGeometry => new THREE.CapsuleGeometry(r, len, 4, 10);
export const ring = (r: number, tube: number, n = 16): THREE.BufferGeometry => new THREE.TorusGeometry(r, tube, 6, n);
export const rock = (r: number, detail = 0): THREE.BufferGeometry => new THREE.IcosahedronGeometry(r, detail);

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
