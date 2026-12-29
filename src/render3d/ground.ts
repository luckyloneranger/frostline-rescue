// Snowy ground with the thawed circle round the fire: a soft-edged patch of warm earth that follows
// the simulation's outer warm radius, so the glow the player sees is the real safe zone.
import * as THREE from 'three';

export class Ground {
  readonly mesh: THREE.Mesh;
  private readonly u = {
    uCamp: { value: new THREE.Vector2() },
    uR: { value: 0 },
    uHeat: { value: 1 },
  };
  constructor(width: number, height: number) {
    const g = new THREE.PlaneGeometry(width + 60, height + 60);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.MeshLambertMaterial({ color: 0xe4effa });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGround;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(position, 1.)).xz;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec2 vGround; uniform vec2 uCamp; uniform float uR; uniform float uHeat;
float gh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gn(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(gh(i), gh(i + vec2(1., 0.)), f.x), mix(gh(i + vec2(0., 1.)), gh(i + vec2(1., 1.)), f.x), f.y); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
float gd = distance(vGround, uCamp);
float edge = uR + (gn(vGround * 1.7) - .5) * .5;
float thaw = uR < .05 ? 0. : 1. - smoothstep(edge - .55, edge, gd);
float lumps = gn(vGround * 1.1) * .6 + gn(vGround * 3.3) * .4;
diffuseColor.rgb *= .93 + lumps * .1;
vec3 soil = mix(vec3(.50, .27, .16), vec3(.66, .39, .23), lumps);
soil = mix(vec3(.36, .20, .15), soil, smoothstep(0., .8, edge - gd));
diffuseColor.rgb = mix(diffuseColor.rgb, soil, thaw);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
float warm = uHeat * exp(-gd * gd / max(.5, uR * uR * .55));
totalEmissiveRadiance += vec3(1., .42, .1) * warm * .30;`);
    };
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.position.set(width / 2, 0, height / 2);
    this.mesh.receiveShadow = true;
  }
  set(campX: number, campZ: number, radius: number, heat: number): void {
    this.u.uCamp.value.set(campX, campZ);
    this.u.uR.value = radius;
    this.u.uHeat.value = heat;
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
