// The ground sheet: snow, thawed earth round every heat source, open water with ice banks, and soft
// shade where uncleared snow stands. All of it is one draw call; a small tile map tells the shader
// what lies where, so shorelines and snow edges come out smooth instead of blocky.
import * as THREE from 'three';
import type { LevelData } from '../contracts';
import { surfaceLayer, surfaceTexture } from './surfaces';

export interface Warmth {
  x: number;
  z: number;
  radius: number;
  heat: number;
}

const MAX_WARM = 4;
const layer = (s: Parameters<typeof surfaceLayer>[0]): string => surfaceLayer(s).toFixed(1);

export class Ground {
  readonly mesh: THREE.Mesh;
  private readonly data: Uint8Array;
  private readonly map: THREE.DataTexture;
  private readonly water: Uint8Array;
  private readonly warm = Array.from({ length: MAX_WARM }, () => new THREE.Vector4());
  private readonly u: Record<string, THREE.IUniform>;

  constructor(private readonly level: LevelData, tint: number) {
    const { width, height } = level;
    this.water = new Uint8Array(width * height);
    const bridged = new Set(level.pads.flatMap((p) => (p.opensTiles ?? []).map((t) => t.y * width + t.x)));
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = y * width + x;
      this.water[i] = level.collision[y]?.[x] === '~' || bridged.has(i) ? 1 : 0;
    }
    this.data = new Uint8Array(width * height * 4);
    this.map = new THREE.DataTexture(this.data, width, height, THREE.RGBAFormat);
    this.map.magFilter = this.map.minFilter = THREE.LinearFilter;
    this.u = {
      uMap: { value: this.map },
      uSize: { value: new THREE.Vector2(width, height) },
      uWarm: { value: this.warm },
      uTime: { value: 0 },
      uTint: { value: new THREE.Color(tint) },
      uSurf: { value: surfaceTexture() },
    };
    this.setTiles([], new Set());
    const g = new THREE.PlaneGeometry(width + 60, height + 60);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.MeshLambertMaterial({ color: 0xe4effa });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vGround;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(position, 1.)).xz;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
precision highp sampler2DArray;
varying vec2 vGround; uniform sampler2D uMap; uniform sampler2DArray uSurf; uniform vec2 uSize; uniform vec4 uWarm[${MAX_WARM}]; uniform float uTime; uniform vec3 uTint;
// Pattern at p, magnified by k. The level of detail is worked out once, so it may be called inside branches.
float gLod;
vec4 surf(vec2 p, float k, vec2 shift, float layer){ return textureLod(uSurf, vec3(p * k + shift, layer), gLod + log2(k)); }
vec4 surfT(vec2 p, float k, vec2 shift, float layer){ return surf(p.yx, k, shift, layer); }
float shore(vec2 p){ return texture2D(uMap, p / uSize).r + (textureLod(uSurf, vec3(p * .31 + .11, ${layer('snow')}), 1.).b - .492) * 4.4; }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
// Snow: soft drifts plus fine grain. tilt collects how far the surface leans, for the lighting below.
gLod = .5 * log2(max(1e-9, max(dot(dFdx(vGround), dFdx(vGround)), dot(dFdy(vGround), dFdy(vGround))))) + 6.6;
vec4 sn = surf(vGround, .52, vec2(0.), ${layer('snow')});
vec4 sn2 = surfT(vGround, .13, vec2(.37), ${layer('snow')});
float lumps = sn2.b * 4. - 3.7;
vec2 tilt = (sn.rg - .502) * 1.1 + (sn2.rg - .502) * 1.9;
diffuseColor.rgb *= uTint * (.9 + (sn.b - .47) * 1.3 + sn2.b * .16);
float shine = 0.;
float cover = texture2D(uMap, vGround / uSize).g;
diffuseColor.rgb *= mix(vec3(1.), vec3(.66, .78, .95), smoothstep(.1, 1., cover) * .75);
float gGlow = 0.;
float in01 = -9.;
float melt = (sn2.b - .49) * 6. + (sn.b - .49) * 2.2;
for (int i = 0; i < ${MAX_WARM}; i++) {
  vec4 w = uWarm[i];
  if (w.z < .05) continue;
  float gd = distance(vGround, w.xy);
  in01 = max(in01, w.z + melt - gd);
  gGlow += w.w * exp(-gd * gd / max(.5, w.z * w.z * .5));
}
diffuseColor.rgb *= mix(1., .86, smoothstep(-.35, 0., in01));
if (in01 > 0.) {
  float thaw = smoothstep(0., .16, in01);
  vec4 dirt = surf(vGround, .61, vec2(0.), ${layer('soil')});
  vec4 dirt2 = surfT(vGround, .19, vec2(.2), ${layer('soil')});
  // Trodden earth: dry and pale by the fire, dark and wet where the snow is melting.
  float wetK = 1. - smoothstep(.1, 1.1, in01 + (dirt2.b - .45) * .8);
  vec3 soil = mix(vec3(.40, .27, .185), vec3(.56, .41, .29), smoothstep(.3, .62, dirt2.b)) * (.35 + dirt.b * 1.35);
  soil *= mix(1., .5, wetK);
  // Last scraps of slush round the rim.
  float slush = smoothstep(.53, .58, sn.b + (.35 - in01) * .16) * step(in01, .9);
  soil = mix(soil, vec3(.74, .79, .86), slush * .8);
  diffuseColor.rgb = mix(diffuseColor.rgb, soil, thaw);
  tilt = mix(tilt, (dirt.rg - .502) * 2.3, thaw);
  shine = thaw * wetK * (1. - slush) * .5;
}
float wv = shore(vGround);
float wet = smoothstep(.47, .53, wv);
if (wet > 0.) {
  vec4 r1 = surf(vGround, .27, vec2(uTime * .018, uTime * .011), ${layer('water')});
  vec4 r2 = surfT(vGround, .55, vec2(uTime * -.021, uTime * .024), ${layer('water')});
  float rip = r1.b * 1.1 + r2.b * .7;
  // Dark, clear and cold: deep blue away from the bank, green where it gets shallow.
  float deep = smoothstep(.55, 1., wv);
  vec3 sea = mix(vec3(.10, .40, .50), vec3(.018, .13, .24), deep) * (.6 + rip * .75);
  sea += vec3(.30, .50, .55) * smoothstep(1.42, 1.62, rip) * .5;
  // Skin of new ice along the banks, cracked and pale.
  vec4 skin = surf(vGround, .8, vec2(0.), ${layer('ice')});
  float iceK = smoothstep(.80, .60, wv + (skin.b - .45) * .5);
  sea = mix(sea, vec3(.60, .80, .90) * (.4 + skin.b * 1.2), iceK * .85);
  float bank = 1. - smoothstep(.45, .55, shore(vGround - vec2(.07, .24)));
  sea = mix(sea, mix(vec3(.30, .52, .76), vec3(.66, .84, .97), sn.b * 1.6 - .3), bank);
  tilt = mix(tilt, mix((r1.rg - .502) * .5 + (r2.gr - .502) * .5, (skin.rg - .502) * 1.2, iceK) * (1. - bank), wet);
  shine = mix(shine, (1. - bank) * mix(1., .75, iceK), wet);
  diffuseColor.rgb = mix(diffuseColor.rgb, sea, wet);
}
diffuseColor.rgb += vec3(1.) * smoothstep(.40, .47, wv) * (1. - wet) * .12;`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = normalize((viewMatrix * vec4(-tilt.x, 1., -tilt.y, 0.)).xyz);`)
        .replace('#include <opaque_fragment>', `
if (shine > .01) {
  // Wet earth, ice and water mirror the sky and catch the sun.
  vec3 eye = normalize(vViewPosition);
  float fres = .04 + .96 * pow(1. - saturate(dot(normal, eye)), 4.);
  #if NUM_HEMI_LIGHTS > 0
    outgoingLight += hemisphereLights[0].skyColor * RECIPROCAL_PI * fres * shine * 1.1;
  #endif
  #if NUM_DIR_LIGHTS > 0
    vec3 half0 = normalize(directionalLights[0].direction + eye);
    float s0 = saturate(dot(normal, half0));
    outgoingLight += directionalLights[0].color * (pow(s0, 90.) * .12 + pow(s0, 14.) * .008) * shine;
  #endif
}
#include <opaque_fragment>`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += vec3(1., .45, .13) * gGlow * .26;`);
    };
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.position.set(width / 2, 0, height / 2);
    this.mesh.receiveShadow = true;
    // Painted after everything that stands on it, so hidden ground costs nothing.
    this.mesh.renderOrder = 5;
  }

  /** Refresh the tile map. `holes` are fragile ice tiles that broke open. */
  setTiles(snow: readonly number[], holes: ReadonlySet<number>): void {
    const { width, height } = this.level;
    for (let i = 0; i < width * height; i++) {
      const x = i % width;
      const wall = this.level.collision[Math.floor(i / width)]?.[x] === '#' && (x === 0 || x === width - 1);
      this.data[i * 4] = this.water[i] || holes.has(i) ? 255 : 0;
      this.data[i * 4 + 1] = (snow[i] ?? 0) > 0 || wall ? 255 : 0;
      this.data[i * 4 + 3] = 255;
    }
    this.map.needsUpdate = true;
  }

  isWater(x: number, y: number): boolean {
    const { width, height } = this.level;
    const cx = Math.min(width - 1, Math.max(0, Math.floor(x)));
    const cy = Math.min(height - 1, Math.max(0, Math.floor(y)));
    return this.water[cy * width + cx] === 1;
  }

  setWarmth(list: readonly Warmth[], time: number): void {
    this.warm.forEach((v, i) => {
      const w = list[i];
      if (w) v.set(w.x, w.z, w.radius, w.heat);
      else v.set(0, 0, 0, 0);
    });
    this.u.uTime!.value = time;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.map.dispose();
  }
}
