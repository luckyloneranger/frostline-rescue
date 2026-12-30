// The ground sheet: snow, thawed earth round every heat source, open water with ice banks, and soft
// shade where uncleared snow stands. All of it is one draw call; a small tile map tells the shader
// what lies where, so shorelines and snow edges come out smooth instead of blocky.
import * as THREE from 'three';
import type { LevelData } from '../contracts';

export interface Warmth {
  x: number;
  z: number;
  radius: number;
  heat: number;
}

const MAX_WARM = 4;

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
varying vec2 vGround; uniform sampler2D uMap; uniform vec2 uSize; uniform vec4 uWarm[${MAX_WARM}]; uniform float uTime; uniform vec3 uTint;
float gh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gn(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(gh(i), gh(i + vec2(1., 0.)), f.x), mix(gh(i + vec2(0., 1.)), gh(i + vec2(1., 1.)), f.x), f.y); }
float shore(vec2 p){ return texture2D(uMap, p / uSize).r + (gn(p * 2.3) - .5) * .3; }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
float lumps = gn(vGround * 1.1) * .6 + gn(vGround * 3.3) * .4;
float slope = lumps - gn((vGround + vec2(.16, .12)) * 1.1) * .6 - gn((vGround + vec2(.16, .12)) * 3.3) * .4;
diffuseColor.rgb *= uTint * (.95 + lumps * .07 - slope * .22);
float cover = texture2D(uMap, vGround / uSize).g;
diffuseColor.rgb *= mix(vec3(1.), vec3(.66, .78, .95), smoothstep(.1, 1., cover) * .75);
float gGlow = 0.;
for (int i = 0; i < ${MAX_WARM}; i++) {
  vec4 w = uWarm[i];
  if (w.z < .05) continue;
  float gd = distance(vGround, w.xy);
  float edge = w.z + (gn(vGround * 1.7) - .5) * .5;
  float thaw = 1. - smoothstep(edge - .55, edge, gd);
  vec3 soil = mix(vec3(.47, .25, .15), vec3(.62, .37, .22), lumps) * (1. - slope * .8);
  // Small stones and tufts keep the earth from looking like a flat disc.
  float speck = gh(floor(vGround * 7.)); vec2 cell = fract(vGround * 7.) - .5;
  soil = mix(soil, soil * (speck > .93 ? 1.45 : .72), step(.86, speck) * (1. - smoothstep(.2, .34, length(cell))));
  soil = mix(vec3(.30, .17, .14), soil, smoothstep(0., .8, edge - gd));
  // Slushy rim between earth and snow.
  soil = mix(soil, vec3(.72, .74, .80), (1. - smoothstep(.0, .5, edge - gd)) * .55);
  diffuseColor.rgb = mix(diffuseColor.rgb, soil, thaw);
  gGlow += w.w * exp(-gd * gd / max(.5, w.z * w.z * .5));
}
float wv = shore(vGround);
float wet = smoothstep(.47, .53, wv);
if (wet > 0.) {
  float r1 = gn(vGround * 2.1 + vec2(uTime * .22, uTime * .13));
  float r2 = gn(vGround * 4.7 - vec2(uTime * .17, -uTime * .2));
  float rip = r1 * .6 + r2 * .4;
  vec3 sea = mix(vec3(.03, .20, .36), vec3(.10, .46, .60), rip);
  sea += vec3(.55, .75, .8) * smoothstep(.70, .78, rip) * .45;
  // Thin ice skin along the banks, and the bank face itself where land stands behind the water.
  sea = mix(sea, vec3(.62, .85, .95), smoothstep(.75, .5, wv) * .75);
  float bank = 1. - smoothstep(.45, .55, shore(vGround - vec2(.07, .24)));
  sea = mix(sea, mix(vec3(.26, .50, .76), vec3(.60, .80, .96), gn(vGround * vec2(6., 1.5))), bank);
  diffuseColor.rgb = mix(diffuseColor.rgb, sea, wet);
}
diffuseColor.rgb += vec3(1.) * smoothstep(.40, .47, wv) * (1. - wet) * .12;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance += vec3(1., .45, .13) * gGlow * .26;`);
    };
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.position.set(width / 2, 0, height / 2);
    this.mesh.receiveShadow = true;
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
