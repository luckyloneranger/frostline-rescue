// Clods of snow packed round people who are stuck in it. The field's own snow flattens under the hero,
// so without these the legs of a buried person would show as soon as help arrives. One draw call for all.
import * as THREE from 'three';
import { clamp01, hash } from './kit';
import { snowMaterial } from './surfaces';

const EACH = 9;
const MOST = 8 * EACH;
const TALL = 1.4;
const TOP = new THREE.Color(0xf6fbff);
const FOOT = new THREE.Color(0x7fb0e6);

function clod(): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry([[0.17, -TALL], [0.17, -0.16], [0.145, -0.05], [0.08, -0.008], [0, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 8);
  const p = g.getAttribute('position');
  const col = new Float32Array(p.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) c.lerpColors(TOP, FOOT, clamp01(-p.getY(i) / 0.8)).toArray(col, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}

export class SnowCollars {
  readonly mesh = new THREE.InstancedMesh(clod(), snowMaterial(), MOST);
  private n = 0;

  constructor() {
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.count = 0;
  }

  begin(): void {
    this.n = 0;
  }

  /** Snow up to `line` round a person; `strain` 0..1 presses it outward and cracks it open. */
  add(x: number, z: number, line: number, strain: number): void {
    const m = this.mesh.instanceMatrix.array as Float32Array;
    for (let i = 0; i < EACH && this.n < MOST; i++) {
      const a = (i / EACH) * Math.PI * 2 + hash(i + x * 3.1) * 0.35;
      const r = 0.315 + hash(i * 7 + z) * 0.05 + strain * 0.045;
      const lean = 0.1 + strain * 0.14;
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      const o = this.n++ * 16;
      m.fill(0, o, o + 16);
      m[o] = m[o + 10] = 0.9 + hash(i * 3 + z) * 0.25;
      m[o + 5] = m[o + 15] = 1;
      m[o + 4] = dx * lean;
      m[o + 6] = dz * lean;
      m[o + 12] = x + dx * r;
      m[o + 13] = line - 0.03 + (hash(i * 5 + x) - 0.5) * 0.13 + strain * 0.025;
      m[o + 14] = z + dz * r;
    }
  }

  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n > 0) this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
