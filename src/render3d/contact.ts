// What the player sees when the hero meets a building: it turns glassy while it hides them, and it gives
// a little shudder that shakes snow off the roof when they run into it. Reads the same footprints the
// simulation collides with, and never changes anything there.
import * as THREE from 'three';
import type { LevelData, SimSnapshot } from '../contracts';
import { distanceTo, solidsSeen, type Solid } from '../sim/footprints';
import { box, ease, Kit, KIT_MATERIAL } from './kit';
import { surfaceMaterial } from './surfaces';

/** How see-through a building gets while the hero is behind it. */
const GLASSY = 0.4;
/** Seconds a bump takes to settle. */
const SETTLE = 0.45;
const HERO = 0.3;
/** Lowest speed that counts as running into something (tiles per second). */
const BRUSH = 1.2;

/** Height of the part that hides somebody, as drawn. The lattice tower and thin chimneys hide nobody. */
const HEIGHTS = { furnace: [0, 1.55, 1.8, 2.05], shelter: [0, 1.75], workshop: [0, 1.7], kitchen: [0, 1.7], signalTower: [0, 0] } as const;

export const hidingHeight = (type: keyof typeof HEIGHTS, level: number): number => {
  const h = HEIGHTS[type];
  return h[Math.min(h.length - 1, level)] ?? 0;
};

/** Is someone at (x, z) hidden behind a building of this height, seen from a camera at `yaw` and `pitch`? */
export function hides(s: Solid, height: number, x: number, z: number, yaw: number, pitch: number): boolean {
  const rise = Math.tan(pitch);
  // From the hips toward the camera: does the line of sight run through the building below its roof?
  for (let t = 0.1; 0.5 + t * rise < height; t += 0.1) {
    if (distanceTo(s, { x: x + Math.sin(yaw) * t, y: z + Math.cos(yaw) * t }) < 0.06) return true;
  }
  return false;
}

interface Watched {
  readonly group: THREE.Group;
  glass: THREE.MeshPhongMaterial | null;
  k: number;
  /** Seconds since the last bump, and the way it was pushed. */
  hit: number;
  dx: number;
  dz: number;
  near: boolean;
}

export interface Bump { readonly x: number; readonly z: number; readonly height: number; readonly dx: number; readonly dz: number }

export class Contact {
  private readonly seen = new Map<string, Watched>();
  private readonly spare: THREE.MeshPhongMaterial[] = [];
  private tick = -1;
  private solids: readonly Solid[] = [];
  /** Keeps the glassy shader ready, so the first building to fade does not cause a hitch. */
  readonly warmUp: THREE.Mesh;

  constructor(private readonly level: LevelData) {
    const m = this.glass();
    this.warmUp = new THREE.Mesh(new Kit().add(box(0.01, 0.01, 0.01, 0), 0xffffff).geometry(0), m);
    this.warmUp.position.y = -4;
    this.spare.push(m);
  }

  private glass(): THREE.MeshPhongMaterial {
    const m = surfaceMaterial(0xcfe6ff, 0.34);
    m.transparent = true;
    return m;
  }

  /** Call after the models have been placed and scaled for this frame. Returns a building that was just run into. */
  update(s: SimSnapshot, models: (solidId: string) => THREE.Group | undefined, hero: { readonly x: number; readonly z: number; readonly speed: number }, yaw: number, pitch: number, dt: number, motion: boolean): Bump | null {
    this.warmUp.visible = false;
    if (this.tick !== s.tick) {
      this.tick = s.tick;
      this.solids = solidsSeen(s, this.level);
    }
    let bump: Bump | null = null;
    for (const solid of this.solids) {
      const group = models(solid.id);
      if (!group) continue;
      let w = this.seen.get(solid.id);
      if (!w || w.group !== group) {
        w = { group, glass: null, k: 0, hit: SETTLE, dx: 0, dz: 0, near: true };
        this.seen.set(solid.id, w);
      }
      const pad = s.camp.pads.find((p) => p.id === solid.id);
      const height = pad ? hidingHeight(pad.building, pad.level) : 0;
      const close = Math.hypot(hero.x - solid.x, hero.z - solid.y) < solid.reach + 1.4;
      this.fade(w, close && height > 0 && hides(solid, height, hero.x, hero.z, yaw, pitch), dt, motion);
      if (!close) w.near = false;
      if (!motion) continue;
      // Running into it: the first touch after having been clear of it.
      const d = close ? distanceTo(solid, { x: hero.x, y: hero.z }) : 9;
      if (d > HERO + 0.25) w.near = false;
      else if (!w.near && d < HERO + 0.06) {
        w.near = true;
        if (hero.speed > BRUSH && pad?.state !== 'building') {
          const len = Math.max(0.01, Math.hypot(solid.x - hero.x, solid.y - hero.z));
          w.dx = (solid.x - hero.x) / len;
          w.dz = (solid.y - hero.z) / len;
          w.hit = 0;
          bump = { x: solid.x, z: solid.y, height, dx: w.dx, dz: w.dz };
        }
      }
      if (w.hit < SETTLE) this.shudder(w, pad ? 1 : 2.6, dt);
    }
    return bump;
  }

  private shudder(w: Watched, soft: number, dt: number): void {
    w.hit = Math.min(SETTLE, w.hit + dt);
    const left = 1 - w.hit / SETTLE;
    const a = Math.sin(w.hit * 34) * left * left * 0.035 * soft;
    // Leans away from the push and squashes a touch; at the end everything is exactly as it was.
    w.group.rotation.order = 'YXZ';
    const c = Math.cos(w.group.rotation.y);
    const n = Math.sin(w.group.rotation.y);
    w.group.rotation.x = (w.dx * n + w.dz * c) * a;
    w.group.rotation.z = -(w.dx * c - w.dz * n) * a;
    w.group.scale.y *= 1 - Math.abs(a) * 0.9;
  }

  private fade(w: Watched, hidden: boolean, dt: number, motion: boolean): void {
    w.k = motion ? ease(w.k, hidden ? 1 : 0, hidden ? 11 : 7, dt) : hidden ? 1 : 0;
    const on = w.k > 0.02;
    if (on && !w.glass) {
      w.glass = this.spare.pop() ?? this.glass();
      this.swap(w.group, KIT_MATERIAL, w.glass);
    } else if (!on && w.glass) {
      this.swap(w.group, w.glass, KIT_MATERIAL);
      this.spare.push(w.glass);
      w.glass = null;
    }
    if (w.glass) w.glass.opacity = 1 - w.k * (1 - GLASSY);
  }

  private swap(g: THREE.Group, from: THREE.Material, to: THREE.Material): void {
    g.traverse((o) => {
      if (o instanceof THREE.Mesh && o.material === from) o.material = to;
    });
  }

  /** The run was restarted or restored and every model is rebuilt. */
  reset(): void {
    for (const w of this.seen.values()) if (w.glass) {
      this.swap(w.group, w.glass, KIT_MATERIAL);
      this.spare.push(w.glass);
    }
    this.seen.clear();
    this.tick = -1;
  }

  dispose(): void {
    this.reset();
    this.warmUp.geometry.dispose();
    for (const m of this.spare) m.dispose();
  }
}
