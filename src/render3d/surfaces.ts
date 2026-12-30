// Surface detail for every model: wood grain, bark, stone, metal, cloth, knit, fur, snow and so on.
// All patterns are original and drawn in code once at start-up into a single stacked texture, so a
// whole hut still costs one draw call. Each texel holds bump (r, g), light/dark (b) and shine (a).
import * as THREE from 'three';

/** Pattern order in the stacked texture. `size` is how many tiles one repeat covers. */
const SURFACES = {
  //           size, shine, sharpness, metal, bump, soft edge glow
  plain: [0.7, 0.28, 24, 0, 0.35, 0.2],
  wood: [0.62, 0.12, 14, 0, 0.8, 0.12],
  bark: [0.5, 0.05, 8, 0, 1.25, 0.15],
  end: [1, 0.08, 10, 0, 0.6, 0.1],
  stone: [0.85, 0.12, 12, 0, 1.1, 0.12],
  iron: [0.6, 0.55, 26, 0.6, 0.5, 0.15],
  copper: [0.42, 0.95, 38, 0.9, 0.55, 0.12],
  cloth: [0.42, 0.04, 8, 0, 0.85, 0.5],
  knit: [0.24, 0.02, 6, 0, 1.15, 0.6],
  fur: [0.3, 0.05, 8, 0, 1.2, 0.95],
  leather: [0.34, 0.4, 20, 0, 0.7, 0.2],
  skin: [0.4, 0.22, 16, 0, 0.12, 0.35],
  snow: [0.9, 0.16, 20, 0, 0.8, 0.45],
  needles: [0.34, 0.12, 14, 0, 1.3, 0.35],
  coal: [0.26, 0.9, 30, 0.15, 1.1, 0.15],
  rope: [0.16, 0.05, 8, 0, 1.2, 0.3],
  gloss: [0.8, 0.9, 70, 0, 0.15, 0.3],
  ice: [1.1, 0.95, 60, 0, 0.5, 0.9],
  soil: [1.3, 0.05, 8, 0, 1.2, 0.1],
  water: [1.6, 0.9, 80, 0, 1, 0.3],
} as const;

export type Surface = keyof typeof SURFACES;
const NAMES = Object.keys(SURFACES) as Surface[];
const SIZE = 128;

/** Surface number plus how much snow may settle on it (0..1), packed into one vertex value. */
export const packSurface = (s: Surface, snow: number): number => NAMES.indexOf(s) + 0.02 + Math.min(1, Math.max(0, snow)) * 0.9;
export const surfaceSize = (s: Surface): number => SURFACES[s][0];

const fract = (v: number): number => v - Math.floor(v);
/** Scrambled whole numbers, 0..1. Quick, because the patterns ask for it millions of times. */
function rnd(x: number, y: number, s: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2147483629);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 1597334677);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
const mod = (a: number, n: number): number => ((a % n) + n) % n;
const step = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Smooth noise that repeats after `px` by `py` cells. u and v run 0..1. */
function noise(u: number, v: number, px: number, py: number, s: number): number {
  const x = u * px;
  const y = v * py;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = step(0, 1, x - ix);
  const fy = step(0, 1, y - iy);
  const a = rnd(mod(ix, px), mod(iy, py), s);
  const b = rnd(mod(ix + 1, px), mod(iy, py), s);
  const c = rnd(mod(ix, px), mod(iy + 1, py), s);
  const d = rnd(mod(ix + 1, px), mod(iy + 1, py), s);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}
const fbm = (u: number, v: number, p: number, s: number): number =>
  noise(u, v, p, p, s) * 0.55 + noise(u, v, p * 2, p * 2, s + 1) * 0.28 + noise(u, v, p * 4, p * 4, s + 2) * 0.17;

/** Repeating cells: distance to the nearest point, to the border, and a value for the cell. */
function cells(u: number, v: number, n: number, s: number): readonly [number, number, number] {
  const x = u * n;
  const y = v * n;
  let d1 = 9;
  let d2 = 9;
  let id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = Math.floor(x) + i;
    const cy = Math.floor(y) + j;
    const wx = mod(cx, n);
    const wy = mod(cy, n);
    const d = Math.hypot(cx + 0.15 + rnd(wx, wy, s) * 0.7 - x, cy + 0.15 + rnd(wx, wy, s + 5) * 0.7 - y);
    if (d < d1) {
      d2 = d1;
      d1 = d;
      id = rnd(wx, wy, s + 9);
    } else if (d < d2) d2 = d;
  }
  return [d1, d2 - d1, id];
}

/** Height 0..1, light/dark (1 = as painted), shine 0..1. u runs across, v along the grain. */
type Texel = readonly [height: number, tone: number, shine: number];

const PATTERN: Readonly<Record<Surface, (u: number, v: number) => Texel>> = {
  plain: (u, v) => {
    const n = fbm(u, v, 4, 1);
    const chip = step(0.7, 0.76, fbm(u, v, 6, 11));
    return [n * 0.3 - chip * 0.3, 0.94 + n * 0.12 - chip * 0.16, 1 - chip * 0.7];
  },
  wood: (u, v) => {
    const w = u + (noise(u, v, 3, 2, 3) - 0.5) * 0.09;
    const g = noise(w, v, 14, 2, 4) * 0.6 + noise(w, v, 40, 3, 5) * 0.4;
    const crack = step(0.8, 0.9, noise(w, v, 22, 2, 7)) * step(0.45, 0.65, noise(u, v, 4, 3, 8));
    const [kd] = cells(u, v, 2, 21);
    const knot = 1 - step(0.05, 0.16, kd);
    return [g * 0.55 - crack * 0.7 - knot * 0.3, 0.76 + g * 0.42 - crack * 0.36 - knot * 0.32, 0.4 + g * 0.6];
  },
  bark: (u, v) => {
    const w = u + (noise(u, v, 4, 3, 13) - 0.5) * 0.12;
    const r = 1 - Math.abs(noise(w, v, 9, 3, 14) * 2 - 1);
    const h = step(0.25, 0.85, r) * 0.75 + noise(u, v, 24, 10, 15) * 0.25;
    return [h, 0.52 + h * 0.62, 0.5];
  },
  end: (u, v) => {
    const x = u - 0.5;
    const y = v - 0.5;
    const r = Math.hypot(x, y) + (noise(u, v, 4, 4, 16) - 0.5) * 0.05;
    const ringy = 0.5 + 0.5 * Math.sin(r * 62);
    const a = Math.atan2(y, x);
    const split = (1 - step(0, 0.09, Math.abs(Math.sin(a * 1.5 + 0.7)))) * step(0.06, 0.2, r);
    return [ringy * 0.3 - split * 0.6, 0.8 + ringy * 0.24 - split * 0.4 - step(0.42, 0.5, r) * 0.35, 0.6];
  },
  stone: (u, v) => {
    const n = fbm(u, v, 4, 17);
    const w = noise(u, v, 5, 5, 19) * 0.08;
    const [, edge, id] = cells(u + w, v + w, 3, 18);
    const crack = (1 - step(0.02, 0.1, edge)) * step(0.42, 0.62, noise(u, v, 3, 3, 22));
    const pit = step(0.72, 0.85, noise(u, v, 28, 28, 20));
    return [n * 0.8 - crack * 0.55 - pit * 0.2, 0.72 + n * 0.42 + (id - 0.5) * 0.16 - crack * 0.3 - pit * 0.08, 0.5 + n * 0.5];
  },
  iron: (u, v) => {
    const n = fbm(u, v, 6, 23);
    const scratch = step(0.8, 0.95, noise(u, v, 48, 3, 24)) * 0.5;
    const rust = step(0.56, 0.7, fbm(u, v, 3, 26));
    const pit = noise(u, v, 40, 40, 27);
    return [n * 0.3 + pit * 0.3 * (0.3 + rust) - scratch * 0.2, 0.84 + n * 0.22 + scratch * 0.3 - rust * 0.12, 0.95 - rust * 0.75 + scratch * 0.3];
  },
  copper: (u, v) => {
    const [d] = cells(u, v, 7, 28);
    const n = fbm(u, v, 4, 29);
    return [d * 0.6, 0.78 + d * 0.18 + n * 0.2, 0.6 + n * 0.5];
  },
  cloth: (u, v) => {
    const w = noise(u, v, 3, 3, 31) * 0.3;
    const fold = 1 - Math.abs(noise(u + w, v + w, 4, 3, 32) * 2 - 1);
    const weave = (Math.sin(u * Math.PI * 2 * 26) * Math.sin(v * Math.PI * 2 * 26) + 1) / 2;
    return [fold * 0.7 + weave * 0.05, 0.86 + fold * 0.16 + weave * 0.05, 0.5];
  },
  knit: (u, v) => {
    // Rows of V stitches.
    const x = fract(u * 6) - 0.5;
    const y = fract(v * 7 + Math.abs(x) * 1.1);
    const strand = 1 - Math.abs(y - 0.5) * 2;
    const gap = step(0, 0.13, Math.abs(x)) * step(0, 0.12, 0.5 - Math.abs(x));
    const h = Math.pow(strand, 0.6) * gap;
    return [h, 0.62 + h * 0.46, 0.4];
  },
  fur: (u, v) => {
    const w = u + (noise(u, v, 4, 3, 34) - 0.5) * 0.22 + (noise(u, v, 9, 6, 35) - 0.5) * 0.07;
    const hair = noise(w, v, 30, 4, 36) * 0.55 + noise(w, v, 15, 3, 37) * 0.45;
    const clump = noise(w, v, 7, 5, 38);
    const h = hair * 0.65 + clump * 0.35;
    return [h, 0.58 + h * 0.78, 0.4 + hair * 0.6];
  },
  leather: (u, v) => {
    const [, edge] = cells(u, v, 14, 40);
    const fold = 1 - Math.abs(fbm(u, v, 3, 41) * 2 - 1);
    const h = step(0, 0.3, edge) * 0.35 + (1 - step(0.86, 1, fold)) * 0.4;
    return [h, 0.78 + h * 0.32, 0.5 + h * 0.6];
  },
  skin: (u, v) => {
    const n = fbm(u, v, 5, 43);
    return [n * 0.4, 0.96 + n * 0.08, 0.7 + n * 0.3];
  },
  snow: (u, v) => {
    const n = fbm(u, v, 4, 45);
    const grain = rnd(Math.floor(u * SIZE), Math.floor(v * SIZE), 46);
    return [n * 0.8 + grain * 0.16, 0.95 + n * 0.08 + grain * 0.02, grain > 0.985 ? 1 : 0.25];
  },
  needles: (u, v) => {
    const a = noise(u + v, v, 26, 3, 48);
    const b = noise(u - v + 1, v, 26, 3, 49);
    const h = Math.max(a, b);
    return [h, 0.34 + h * 0.86, h];
  },
  coal: (u, v) => {
    const [d, edge, id] = cells(u, v, 5, 51);
    return [id * 0.5 - d * 0.6 + noise(u, v, 20, 20, 52) * 0.1, 0.65 + id * 0.6 - (1 - step(0, 0.1, edge)) * 0.2, 0.25 + id * 0.9];
  },
  rope: (u, v) => {
    const t = fract(u * 1 + v * 2);
    const h = Math.pow(Math.sin(t * Math.PI), 0.6);
    const thread = noise(u + v * 0.5, v, 24, 24, 54);
    return [h * 0.85 + thread * 0.15, 0.5 + h * 0.5 + thread * 0.12, 0.4];
  },
  gloss: (u, v) => {
    const n = fbm(u, v, 3, 56);
    return [n * 0.4, 0.97 + n * 0.06, 0.8 + n * 0.2];
  },
  ice: (u, v) => {
    const n = fbm(u, v, 3, 57);
    const w = noise(u, v, 4, 4, 58) * 0.12;
    const [, edge, id] = cells(u + w, v + w, 3, 59);
    const line = 1 - step(0.0, 0.05, edge);
    const bubbles = step(0.86, 0.95, noise(u, v, 34, 34, 60));
    return [n * 0.35 + id * 0.12 - line * 0.35, 0.8 + n * 0.22 + line * 0.32 + bubbles * 0.16, 1 - line * 0.5];
  },
  soil: (u, v) => {
    const n = fbm(u, v, 5, 61);
    const [d, , id] = cells(u, v, 9, 62);
    // Small stones pressed into trodden earth, some paler than others.
    const stone = id > 0.62 ? 1 - step(0.16, 0.3, d) : 0;
    const crumb = noise(u, v, 44, 44, 63);
    return [n * 0.55 + stone * 0.55 + crumb * 0.22, 0.62 + n * 0.5 + stone * (0.25 + (id - 0.62) * 0.9) + (crumb - 0.5) * 0.3, 0.3 + stone * 0.7];
  },
  water: (u, v) => {
    const w = noise(u, v, 3, 3, 64) * 0.3;
    const a = 1 - Math.abs(noise(u + w, v, 5, 7, 65) * 2 - 1);
    const b = 1 - Math.abs(noise(u, v + w, 10, 13, 66) * 2 - 1);
    const h = a * 0.7 + b * 0.3;
    return [h, h, h];
  },
};

function drawSurfaces(): THREE.DataArrayTexture {
  const px = SIZE * SIZE;
  const data = new Uint8Array(px * 4 * NAMES.length);
  const h = new Float32Array(px);
  const byte = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255)));
  NAMES.forEach((name, layer) => {
    const base = layer * px * 4;
    const f = PATTERN[name];
    for (let i = 0; i < px; i++) {
      const [height, tone, shine] = f(((i % SIZE) + 0.5) / SIZE, (Math.floor(i / SIZE) + 0.5) / SIZE);
      h[i] = height;
      data[base + i * 4 + 2] = byte(tone / 2);
      data[base + i * 4 + 3] = byte(shine);
    }
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const at = (dx: number, dy: number): number => h[((y + dy + SIZE) % SIZE) * SIZE + ((x + dx + SIZE) % SIZE)]!;
      const i = base + (y * SIZE + x) * 4;
      data[i] = byte(0.5 + (at(-1, 0) - at(1, 0)) * 0.9);
      data[i + 1] = byte(0.5 + (at(0, -1) - at(0, 1)) * 0.9);
    }
  });
  const t = new THREE.DataArrayTexture(data, SIZE, SIZE, NAMES.length);
  t.format = THREE.RGBAFormat;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 1;
  t.needsUpdate = true;
  return t;
}

let atlas: THREE.DataArrayTexture | null = null;
/** The stacked pattern texture, drawn on first use. */
export const surfaceTexture = (): THREE.DataArrayTexture => (atlas ??= drawSurfaces());
export const surfaceLayer = (s: Surface): number => NAMES.indexOf(s);

const list = (k: number): string => NAMES.map((n) => SURFACES[n][k as 1].toFixed(3)).join(', ');

/** Turns a bump texel into a tilted normal without needing tangents on the model. */
export const BUMP_GLSL = `
vec3 bumpNormal(vec3 n, vec2 uv, vec2 slope) {
  vec3 q0 = dFdx(-vViewPosition); vec3 q1 = dFdy(-vViewPosition);
  vec2 st0 = dFdx(uv); vec2 st1 = dFdy(uv);
  vec3 q1p = cross(q1, n); vec3 q0p = cross(n, q0);
  vec3 T = q1p * st0.x + q0p * st1.x; vec3 B = q1p * st0.y + q0p * st1.y;
  float det = max(dot(T, T), dot(B, B));
  if (det <= 0.) return n;
  return normalize(n + (T * slope.x + B * slope.y) * inversesqrt(det));
}`;

/**
 * The material every model shares: painted vertex colours, a pattern per part, highlights that suit
 * the surface, a hint of sky in metal, snow settled on upward faces, and a cool edge light.
 * `edge` is the strength of that edge light (people get more, so they stand out from the snow).
 */
export function surfaceMaterial(rim: number, edge: number): THREE.MeshPhongMaterial {
  const m = new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0xffffff });
  const c = new THREE.Color(rim);
  m.onBeforeCompile = (s) => {
    s.uniforms.uSurf = { value: surfaceTexture() };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float surf; attribute vec2 suv;\nflat varying float vSurf; varying vec2 vSuv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = surf; vSuv = suv;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
precision highp sampler2DArray;
uniform sampler2DArray uSurf; flat varying float vSurf; varying vec2 vSuv;
const float S_SHINE[${NAMES.length}] = float[${NAMES.length}](${list(1)});
const float S_SHARP[${NAMES.length}] = float[${NAMES.length}](${list(2)});
const float S_METAL[${NAMES.length}] = float[${NAMES.length}](${list(3)});
const float S_BUMP[${NAMES.length}] = float[${NAMES.length}](${list(4)});
const float S_SOFT[${NAMES.length}] = float[${NAMES.length}](${list(5)});`)
      .replace('void main() {', `${BUMP_GLSL}\nvoid main() {`)
      .replace('#include <color_fragment>', `#include <color_fragment>
int sLayer = int(vSurf);
float sSnow = fract(vSurf) - .02;
vec4 sTex = texture(uSurf, vec3(vSuv, float(sLayer)));
float sShine = S_SHINE[sLayer] * sTex.a; float sSharp = S_SHARP[sLayer]; float sMetal = S_METAL[sLayer]; float sSoft = S_SOFT[sLayer];
diffuseColor.rgb *= sTex.b * 2.;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
vec3 flatN = normal;
normal = bumpNormal(normal, vSuv, (sTex.rg - .502) * 2.4 * S_BUMP[sLayer]);
if (sSnow > .01) {
  float up = inverseTransformDirection(flatN, viewMatrix).y;
  float lie = smoothstep(0., .22, up - 1.02 + sSnow * .85 + (sTex.b - .45) * .35);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.90, .945, 1.) * (.92 + .08 * up), lie);
  normal = normalize(mix(normal, flatN, lie * .8));
  sShine = mix(sShine, .06, lie); sMetal *= 1. - lie;
}`)
      .replace('#include <lights_phong_fragment>', `#include <lights_phong_fragment>
material.specularColor = mix(vec3(.5), diffuseColor.rgb * 1.7 + .05, sMetal);
material.diffuseColor = diffuseColor.rgb * (1. - sMetal * .55);
material.specularShininess = sSharp;
material.specularStrength = sShine;`)
      .replace('#include <opaque_fragment>', `
float facing = saturate(dot(normal, normalize(vViewPosition)));
float rimK = pow(1. - facing, 2.6);
#if NUM_HEMI_LIGHTS > 0
  vec3 mirror = reflect(-normalize(vViewPosition), normal);
  vec3 skyIn = getHemisphereLightIrradiance(hemisphereLights[0], mirror) * RECIPROCAL_PI;
  float band = smoothstep(.45, 0., abs(dot(mirror, hemisphereLights[0].direction) - .12));
  outgoingLight += (skyIn * (.8 + band * 1.3)) * material.specularColor * sShine * mix(.25 + rimK, 1.5, sMetal);
#endif
outgoingLight += vec3(${c.r.toFixed(3)}, ${c.g.toFixed(3)}, ${c.b.toFixed(3)}) * rimK * (${edge.toFixed(2)} * (.5 + sSoft)) * (.3 + dot(outgoingLight, vec3(.33)));
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `surface-${rim}-${edge}`;
  return m;
}

/**
 * Loose snow for the pillars: lit per pixel, grainy up close, bluish edge light and tiny glints.
 * The pattern hangs in the world, so neighbouring pillars never look like copies.
 */
export function snowMaterial(): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.uniforms.uSurf = { value: surfaceTexture() };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSpot; varying float vTop;')
      .replace('#include <project_vertex>', `#include <project_vertex>
vSpot = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).xyz; vTop = objectNormal.y;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
precision highp sampler2DArray;
uniform sampler2DArray uSurf; varying vec3 vSpot; varying float vTop;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
vec2 sAt = vec2(vSpot.x + vSpot.z * .35, vSpot.z * .94 - vSpot.y * 1.1) * 1.25;
vec4 sTex = texture(uSurf, vec3(sAt, ${surfaceLayer('snow').toFixed(1)}));
diffuseColor.rgb *= .1 + sTex.b * 1.82;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = normalize(normal + vec3(sTex.r - .502, .502 - sTex.g, 0.) * 2.2);`)
      .replace('#include <opaque_fragment>', `
float rimK = pow(1. - saturate(dot(normal, normalize(vViewPosition))), 2.6);
outgoingLight += vec3(.79, .90, 1.) * rimK * .4 * (.35 + dot(outgoingLight, vec3(.33)));
outgoingLight += vec3(.9, .97, 1.) * smoothstep(.55, .9, sTex.a) * step(.45, vTop) * .5;
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'snow-pillars';
  return m;
}
