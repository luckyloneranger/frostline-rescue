// Real-time 3D view of a level (Level 1 and its daily variants). It reads immutable snapshots and
// events exactly like the 2D scene and never changes the simulation; all motion here is dressing.
import * as THREE from 'three';
import type { LevelData, ResourceType, SimSnapshot, SurvivorSnapshot } from '../contracts';
import { RESOURCE_TYPES } from '../contracts';
import { createCueLedger } from '../game/cue-ledger';
import type { RenderOptions } from '../render/game-scene';
import { tk } from '../ui/strings';
import { Flame, Particles, ProgressRing, Rope, Snowfall } from './effects';
import { Figure, HERO_OUTFIT, OUTFITS, SURVIVOR_OUTFITS, type Pose } from './figure';
import { Ground } from './ground';
import { box, clamp01, ease, hash, Kit, KIT_MATERIAL, popOut } from './kit';
import { Labels } from './labels';
import { boulder, building, campfire, debris, lanternString, pineGeometry, ropePost, signpost, snowman, STACK_STEP, supplyGeometry, tent, wreck } from './props';
import { Snowfield } from './snowfield';

/** Camera turn. Input is rotated by the same angle, so "up" always walks away from the viewer. */
export const VIEW_YAW = 0.3;
const VIEW_PITCH = 0.94;
const FOV = 38;
const HERO_SCALE = 1.15;

/** Turn a screen-space move (x right, y down) into world axes for the angled camera. */
export function screenToWorld(x: number, y: number): { x: number; y: number } {
  const c = Math.cos(VIEW_YAW);
  const s = Math.sin(VIEW_YAW);
  const wx = x * c + y * s;
  const wy = -x * s + y * c;
  const m = Math.max(1, Math.hypot(wx, wy));
  return { x: wx / m, y: wy / m };
}

/** Levels the 3D view fully supports: rope levels without the mechanics only the 2D view draws. */
export function supports3d(level: LevelData): boolean {
  return level.rope !== undefined && !level.sled && !level.heaters?.length && !level.portableHeaters?.length && !level.fragileIce?.length && !level.avalancheZones?.length;
}

interface Item {
  readonly mesh: THREE.Mesh;
  readonly from: THREE.Vector3;
  readonly to: () => THREE.Vector3;
  readonly arc: number;
  readonly dur: number;
  readonly done?: () => void;
  t: number;
}

interface Built {
  readonly group: THREE.Group;
  t: number;
  finished: boolean;
}

const SKY = { calm: 0xbcdcf6, storm: 0x5f7fa8 } as const;

export class World3D {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 1, 90);
  private readonly sun = new THREE.DirectionalLight(0xfff1dc, 2.5);
  private readonly sky = new THREE.HemisphereLight(0xd9ecff, 0x8fa9d6, 1.75);
  private readonly fireLight = new THREE.PointLight(0xff8a35, 0, 13, 1.5);
  private readonly fog = new THREE.Fog(SKY.calm, 20, 50);
  private readonly bg = new THREE.Color(SKY.calm);
  private readonly ground: Ground;
  private readonly snow: Snowfield;
  private readonly puffs = new Particles(false);
  private readonly smoke = new Particles(false, true);
  private readonly sparks = new Particles(true);
  private readonly flakes = new Snowfall();
  private readonly rope = new Rope();
  private readonly ropePts: THREE.Vector3[] = [];
  private readonly fire = new Flame();
  private readonly pit = campfire();
  private readonly labels: Labels;
  private hero: Figure;
  private outfit: string | null = null;
  private deco: THREE.Object3D | null = null;
  private decoKey: string | null = null;
  private readonly folk = new Map<string, { fig: Figure; pop: number }>();
  private readonly folkRings = new Map<string, ProgressRing>();
  private readonly tents: Built[] = [];
  private readonly built = new Map<string, Built>();
  private readonly pads = new Map<string, { mark: THREE.Mesh; ring: ProgressRing }>();
  private readonly nodes = new Map<string, { group: THREE.Group; shown: number; pop: number }>();
  private readonly geo: Record<ResourceType, THREE.BufferGeometry>;
  private readonly stack: { r: ResourceType; mesh: THREE.Mesh; pop: number }[] = [];
  private items: Item[] = [];
  private gains: { x: number; y: number; z: number; text: string; r: ResourceType | null; t: number }[] = [];
  private readonly ledger = createCueLedger();
  private opts: RenderOptions = { reducedMotion: false, reducedParticles: false };
  private curr: SimSnapshot | null = null;
  private prev: SimSnapshot | null = null;
  private readonly roped = new Set<number>();
  private readonly focus = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private started = false;
  private time = 0;
  private digUntil = 0;
  private shake = 0;
  private radius = 0;
  private storm = 0;
  private winT = 0;
  private emit = 0;
  private slow = 0;
  private quality = 0;
  private readonly baseRatio: number;
  private readonly resize: ResizeObserver;
  private viewW = 1;
  private viewH = 1;

  constructor(parent: HTMLElement, private readonly level: LevelData) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.canvas = this.renderer.domElement;
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    this.baseRatio = Math.min(2, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(this.baseRatio);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    parent.appendChild(this.canvas);
    this.labels = new Labels(parent);
    (window as unknown as { __frostlineLabels?: () => ReturnType<Labels['rects']> }).__frostlineLabels = () => this.labels.rects();

    this.scene.background = this.bg;
    this.scene.fog = this.fog;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1536, 1536);
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.radius = 3;
    const sc = this.sun.shadow.camera;
    sc.near = 1;
    sc.far = 50;

    this.ground = new Ground(level.width, level.height);
    this.snow = new Snowfield(level);
    this.hero = new Figure(HERO_OUTFIT, true);
    this.hero.root.scale.setScalar(HERO_SCALE);
    this.geo = { wood: supplyGeometry('wood'), coal: supplyGeometry('coal'), food: supplyGeometry('food'), scrap: supplyGeometry('scrap') };
    const camp = level.camp;
    this.pit.position.set(camp.x, 0, camp.y);
    this.fire.group.position.set(camp.x, 0.16, camp.y);
    this.fireLight.position.set(camp.x, 1.9, camp.y + 0.4);
    this.scene.add(
      this.sun, this.sun.target, this.sky, this.fireLight, this.ground.mesh, this.snow.mesh, this.hero.root,
      this.puffs.mesh, this.smoke.mesh, this.sparks.mesh, this.flakes.points, this.rope.mesh, this.fire.group, this.pit,
    );
    this.addScenery();
    const measure = (): void => {
      this.viewW = Math.max(1, parent.clientWidth);
      this.viewH = Math.max(1, parent.clientHeight);
      this.renderer.setSize(this.viewW, this.viewH, false);
      this.camera.aspect = this.viewW / this.viewH;
      this.camera.updateProjectionMatrix();
    };
    measure();
    this.resize = new ResizeObserver(measure);
    this.resize.observe(parent);
  }

  // ------------------------------------------------------------------ public seam (same as the 2D scene)

  setRenderOptions(o: Partial<RenderOptions>): void {
    this.opts = { ...this.opts, ...o };
    const outfit = this.opts.cosmetics?.outfit ?? null;
    if (outfit !== this.outfit) {
      this.outfit = outfit;
      const old = this.hero;
      this.hero = new Figure((outfit && OUTFITS[outfit]) || HERO_OUTFIT, true);
      this.hero.root.position.copy(old.root.position);
      this.hero.root.scale.setScalar(HERO_SCALE);
      this.clearStack();
      this.scene.remove(old.root);
      old.dispose();
      this.scene.add(this.hero.root);
    }
    const camp = this.opts.cosmetics?.camp ?? null;
    if (camp !== this.decoKey) {
      this.decoKey = camp;
      if (this.deco) this.drop(this.deco);
      this.deco = camp === null ? null : camp === 'cos-camp-snowman' ? snowman() : lanternString();
      if (this.deco) {
        this.deco.position.set(this.level.camp.x - 2.4, 0, this.level.camp.y + 2.3);
        this.scene.add(this.deco);
      }
    }
  }

  /** Called for every simulation step, so no event is missed when several steps share a frame. */
  ingestStep(s: SimSnapshot): void {
    if (!this.ledger.claim(s.tick)) return;
    const particles = !this.opts.reducedParticles;
    for (const e of s.events) {
      switch (e.type) {
        case 'SnowDepthReduced':
          this.digUntil = this.time + 0.35;
          if (particles) this.puffs.burst(e.x + 0.5, 0.4, e.y + 0.5, { count: 5, color: 0xffffff, speed: 2.1, up: 2.6, size: 0.1, life: 0.55, spread: 0.4 });
          break;
        case 'SnowRoped': {
          for (const t of e.tiles) this.roped.add(t.y * s.width + t.x);
          this.shake = Math.min(0.45, 0.16 + e.tiles.length * 0.02);
          if (particles) for (const t of e.tiles) this.puffs.burst(t.x + 0.5, 0.5, t.y + 0.5, { count: 6, color: 0xffffff, speed: 2.6, up: 4.4, size: 0.15, life: 0.8, spread: 0.5 });
          break;
        }
        case 'ResourceCollected': {
          const n = s.resources.find((r) => r.id === e.entityId);
          if (n) this.collect(e.resource, e.amount, n.position.x, n.position.y);
          break;
        }
        case 'ResourcesDeposited':
          this.deposit(e.resources);
          break;
        case 'BuildStarted': {
          const p = s.camp.pads.find((q) => q.id === e.padId);
          if (p) this.pay(p.cost, p.position.x, p.position.y);
          break;
        }
        case 'BuildingCompleted': {
          const p = s.camp.pads.find((q) => q.id === e.padId);
          if (p) {
            this.shake = Math.max(this.shake, 0.14);
            this.puffs.burst(p.position.x, 0.2, p.position.y, { count: particles ? 26 : 0, color: 0xffffff, speed: 4.2, up: 2.2, size: 0.18, life: 0.8, spread: 0.7, drag: 2.5 });
            this.confetti(p.position.x, 1.2, p.position.y, 16);
          }
          break;
        }
        case 'SurvivorRescued': {
          const f = s.survivors.find((q) => q.id === e.survivorId);
          if (f) this.confetti(f.position.x, 1, f.position.y, 14);
          break;
        }
        case 'FuelAdded':
          if (particles) this.sparks.burst(this.level.camp.x, 1.2, this.level.camp.y + 0.6, { count: 14, color: 0xffb03a, speed: 1.4, up: 3.4, size: 0.05, life: 0.9, gravity: 2 });
          break;
        case 'BlizzardStarted':
          this.shake = 0.3;
          break;
        case 'LevelCompleted':
          for (let i = 0; i < 6; i++) this.confetti(this.level.camp.x + (hash(i) - 0.5) * 6, 2, this.level.camp.y + (hash(i + 9) - 0.5) * 4, 16);
          break;
        default:
      }
    }
  }

  /** Draw one frame. `alpha` blends the previous and current step; `dtMs` drives cosmetic motion only. */
  applySnapshot(s: SimSnapshot, alpha: number, dtMs: number): void {
    const dt = Math.min(0.1, Math.max(0, dtMs / 1000));
    const frozen = s.phase === 'paused' || s.phase === 'failed';
    const adt = frozen ? 0 : dt;
    this.time += adt;
    if (this.curr === null || s.tick < this.curr.tick || s.tick > this.curr.tick + 40) this.reset(s);
    if (this.curr !== s) {
      this.prev = this.curr;
      this.curr = s;
    }
    const motion = !this.opts.reducedMotion;
    const px = this.lerp(this.prev?.player.position.x, s.player.position.x, alpha);
    const pz = this.lerp(this.prev?.player.position.y, s.player.position.y, alpha);
    this.snow.sync(s.snow, this.roped, px, pz, motion && !this.opts.reducedParticles);
    this.roped.clear();

    this.updateHero(s, px, pz, adt, motion);
    this.updateFolk(s, alpha, adt, motion);
    this.updateCamp(s, adt, motion);
    this.updateNodes(s, adt);
    this.updateItems(adt);
    this.updateRope(s);
    this.updateWeather(s, adt, motion);
    this.updateCamera(s, px, pz, dt, motion);
    this.snow.update({
      dt: adt, heroX: px, heroZ: pz, centerX: this.focus.x, centerZ: this.focus.z,
      ...this.viewArea(), highContrast: this.opts.highContrast === true,
    });
    this.puffs.update(adt);
    this.smoke.update(adt);
    this.sparks.update(adt);
    this.updateLabels(s, adt);
    this.renderer.render(this.scene, this.camera);
    this.watchSpeed(dtMs);
  }

  destroy(): void {
    this.resize.disconnect();
    this.labels.destroy();
    this.hero.dispose();
    for (const f of this.folk.values()) f.fig.dispose();
    for (const r of this.folkRings.values()) r.dispose();
    for (const p of this.pads.values()) p.ring.dispose();
    for (const g of Object.values(this.geo)) g.dispose();
    this.snow.dispose();
    this.ground.dispose();
    this.puffs.dispose();
    this.smoke.dispose();
    this.sparks.dispose();
    this.flakes.dispose();
    this.rope.dispose();
    this.fire.dispose();
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }

  // ------------------------------------------------------------------ set-up

  private addScenery(): void {
    const { level } = this;
    const spots: THREE.Matrix4[] = [];
    const m = new THREE.Matrix4();
    const plant = (x: number, z: number, s: number, k: number): void => {
      spots.push(m.clone().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), k * 6), new THREE.Vector3(s, s * (0.9 + k * 0.25), s)));
    };
    for (let y = 0; y < level.height; y++) {
      for (let x = 0; x < level.width; x++) {
        const ch = level.collision[y]?.[x];
        const k = hash(x * 31 + y * 17);
        const edge = x === 0 || x === level.width - 1;
        if (ch === '#' && !edge && y !== level.height - 1) {
          const b = boulder(x + y * 3.7);
          b.position.set(x + 0.5, 0, y + 0.5);
          this.scene.add(b);
        } else if (ch === '#' && edge && k > 0.42 && y < level.height - 3) plant(x + (x === 0 ? 0.1 : 0.9), y + 0.5, 0.75 + k * 0.4, k);
        else if (ch === 'x') {
          const d = debris();
          d.position.set(x + 0.5, 0, y + 0.5);
          this.scene.add(d);
        } else if (ch === '~') {
          const ice = new Kit().add(box(1, 0.08, 1), k > 0.5 ? 0x9fdcf2 : 0x8fd0ec, [0, 0.0, 0]).mesh();
          ice.castShadow = false;
          ice.position.set(x + 0.5, 0, y + 0.5);
          this.scene.add(ice);
        }
      }
    }
    // A forest beyond the walls and across the ice.
    for (let i = 0; i < 90; i++) {
      const side = i % 3;
      const a = hash(i * 3.1);
      const b = hash(i * 7.7);
      const x = side === 0 ? -1.2 - a * 6 : side === 1 ? level.width + 1.2 + a * 6 : a * level.width;
      const z = side === 2 ? -1.4 - b * 7 : b * (level.height - 3);
      plant(x, z, 0.85 + hash(i) * 0.6, hash(i + 0.5));
    }
    const pines = new THREE.InstancedMesh(pineGeometry(), KIT_MATERIAL, spots.length);
    spots.forEach((s, i) => pines.setMatrixAt(i, s));
    pines.castShadow = true;
    pines.receiveShadow = true;
    pines.frustumCulled = false;
    this.scene.add(pines);
    if (level.rope) {
      const post = ropePost();
      post.position.set(level.rope.x, 0, level.rope.y);
      this.scene.add(post);
    }
    for (const e of level.entities) {
      if (e.kind !== 'clue') continue;
      const mesh = e.clue === 'signpost' ? signpost() : e.clue === 'structure-edge' ? wreck() : null;
      if (!mesh) continue;
      mesh.position.set(e.x, 0, e.y);
      this.scene.add(mesh);
    }
    for (const p of level.pads) {
      const k = new Kit();
      const c = 0.92;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        k.add(box(0.5, 0.03, 0.09), 0xffffff, [sx * (c - 0.2), 0.03, sz * c], [0, 0, 0], 1, 0);
        k.add(box(0.09, 0.03, 0.5), 0xffffff, [sx * c, 0.03, sz * (c - 0.2)], [0, 0, 0], 1, 0);
      }
      const mark = new THREE.Mesh(k.geometry(), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true }));
      mark.position.set(p.x, 0, p.y);
      const r = new ProgressRing(1.12, 0x3ddc84);
      this.pads.set(p.id, { mark, ring: r });
      this.scene.add(mark, r.mesh);
    }
  }

  private reset(s: SimSnapshot): void {
    this.prev = null;
    this.snow.snap(s.snow);
    this.puffs.clear();
    this.smoke.clear();
    this.sparks.clear();
    for (const i of this.items) this.scene.remove(i.mesh);
    this.items = [];
    this.gains = [];
    this.clearStack();
    for (const r of RESOURCE_TYPES) for (let i = 0; i < (s.player.inventory[r] ?? 0); i++) this.pushStack(r, 1);
    for (const b of this.built.values()) this.drop(b.group);
    this.built.clear();
    for (const t of this.tents) this.drop(t.group);
    this.tents.length = 0;
    this.radius = s.camp.outerRadius;
    this.winT = 0;
    this.started = false;
    this.ledger.reset();
  }

  private drop(o: THREE.Object3D): void {
    this.scene.remove(o);
    o.traverse((c) => {
      if (c instanceof THREE.Mesh) c.geometry.dispose();
    });
  }

  private lerp(a: number | undefined, b: number, k: number): number {
    if (a === undefined || Math.abs(b - a) > 2) return b;
    return a + (b - a) * clamp01(k);
  }

  // ------------------------------------------------------------------ hero and carried goods

  private updateHero(s: SimSnapshot, x: number, z: number, dt: number, motion: boolean): void {
    const h = this.hero;
    h.root.position.set(x, 0, z);
    const p = s.player;
    const inSnow = (s.snow[Math.floor(z) * s.width + Math.floor(x)] ?? 0) > 0;
    let pose: Pose = 'idle';
    if (s.phase === 'won') pose = 'cheer';
    else if (p.collapsed) pose = 'down';
    else if (p.moving) pose = this.time < this.digUntil || inSnow ? 'dig' : 'run';
    h.pose = pose;
    h.frost = p.collapsed ? 1 : clamp01((35 - p.condition) / 35);
    if (!p.collapsed) h.face(p.facing.x, p.facing.y, dt);
    const speed = p.moving ? (inSnow ? 1.5 : 3) : 0;
    h.update(dt, speed, clamp01(this.stack.length / 8), motion);
    let y = 0;
    this.stack.forEach((it, i) => {
      it.pop = Math.min(1, it.pop + dt * 5);
      it.mesh.scale.setScalar(Math.max(0.01, popOut(it.pop)) * 1.05);
      it.mesh.position.set(0, ease(it.mesh.position.y, y, 18, dt), 0);
      it.mesh.rotation.y = (hash(i + 2) - 0.5) * 0.25;
      y += STACK_STEP[it.r];
    });
    if (p.moving && !inSnow && !this.opts.reducedParticles && motion) {
      this.emit += dt;
      if (this.emit > 0.13) {
        this.emit = 0;
        this.puffs.burst(x, 0.03, z, { count: 1, color: 0xf2f8ff, speed: 0.5, up: 0.8, size: 0.09, life: 0.45, gravity: 1.5 });
      }
    }
  }

  private pushStack(r: ResourceType, pop: number): void {
    const mesh = new THREE.Mesh(this.geo[r], KIT_MATERIAL);
    mesh.castShadow = true;
    mesh.position.y = this.stack.reduce((a, b) => a + STACK_STEP[b.r], 0);
    this.hero.pack.add(mesh);
    this.stack.push({ r, mesh, pop });
  }

  private clearStack(): void {
    for (const i of this.stack) i.mesh.removeFromParent();
    this.stack.length = 0;
  }

  private fly(r: ResourceType, from: THREE.Vector3, to: () => THREE.Vector3, delay: number, done?: () => void): void {
    const mesh = new THREE.Mesh(this.geo[r], KIT_MATERIAL);
    mesh.castShadow = true;
    mesh.visible = false;
    this.scene.add(mesh);
    this.items.push({ mesh, from, to, arc: 1.5, dur: 0.42, t: -delay, ...(done ? { done } : {}) });
  }

  private collect(r: ResourceType, amount: number, x: number, z: number): void {
    for (let i = 0; i < amount; i++) {
      const up = (this.stack.length + i) * 0.14;
      this.fly(r, new THREE.Vector3(x + (hash(i) - 0.5) * 0.4, 0.3, z + (hash(i + 5) - 0.5) * 0.4), () => this.hero.packPoint(up, new THREE.Vector3()), i * 0.07, () => {
        // Goods may already be handed in by the time the last one lands.
        const held = this.curr?.player.inventory[r] ?? 0;
        if (this.stack.filter((s) => s.r === r).length < held) this.pushStack(r, 0);
      });
    }
    this.gains.push({ x, y: 1.3, z, text: `+${amount}`, r, t: 0 });
  }

  private deposit(bag: Partial<Record<ResourceType, number>>): void {
    const camp = this.level.camp;
    const total = RESOURCE_TYPES.reduce((a, r) => a + (bag[r] ?? 0), 0);
    // A gatherer hands in one unit; only the hero's own delivery empties the back stack.
    if (total <= 1 && this.stack.length > 1) return;
    let i = 0;
    for (const it of [...this.stack].reverse()) {
      const from = it.mesh.getWorldPosition(new THREE.Vector3());
      this.fly(it.r, from, () => new THREE.Vector3(camp.x, 0.8, camp.y + 0.3), i++ * 0.05);
    }
    this.clearStack();
    for (const r of RESOURCE_TYPES) if ((bag[r] ?? 0) > 0) this.gains.push({ x: camp.x + (r === 'coal' ? 0.9 : r === 'wood' ? -0.9 : 0), y: 1.9, z: camp.y, text: `+${bag[r]}`, r, t: -0.15 });
  }

  private pay(cost: Partial<Record<ResourceType, number>>, x: number, z: number): void {
    const camp = this.level.camp;
    let i = 0;
    for (const r of RESOURCE_TYPES) for (let n = 0; n < (cost[r] ?? 0); n++) {
      this.fly(r, new THREE.Vector3(camp.x, 0.9, camp.y), () => new THREE.Vector3(x + (hash(n) - 0.5), 0.2, z + (hash(n + 4) - 0.5)), i++ * 0.07);
    }
  }

  private updateItems(dt: number): void {
    this.items = this.items.filter((it) => {
      it.t += dt;
      if (it.t < 0) return true;
      const k = clamp01(it.t / it.dur);
      const to = it.to();
      it.mesh.visible = true;
      it.mesh.position.lerpVectors(it.from, to, k);
      it.mesh.position.y += Math.sin(k * Math.PI) * it.arc;
      it.mesh.rotation.set(k * 5, k * 7, 0);
      if (k < 1) return true;
      this.scene.remove(it.mesh);
      it.done?.();
      return false;
    });
  }

  private confetti(x: number, y: number, z: number, n: number): void {
    if (this.opts.reducedParticles) return;
    for (const c of [0xffc247, 0xff6a5c, 0x5fe0b4, 0x7fb8ff]) this.sparks.burst(x, y, z, { count: Math.ceil(n / 4), color: c, speed: 2.8, up: 5, size: 0.06, life: 1.1, gravity: 7 });
  }

  // ------------------------------------------------------------------ survivors

  private updateFolk(s: SimSnapshot, alpha: number, dt: number, motion: boolean): void {
    s.survivors.forEach((sv, i) => {
      const shown = sv.status !== 'hidden' || this.calling(s, sv);
      let f = this.folk.get(sv.id);
      if (!f) {
        f = { fig: new Figure(SURVIVOR_OUTFITS[i % SURVIVOR_OUTFITS.length]!, false), pop: 0 };
        f.fig.root.scale.setScalar(1.02);
        this.folk.set(sv.id, f);
        this.scene.add(f.fig.root);
      }
      const fig = f.fig;
      fig.root.visible = shown;
      const ringId = this.folkRings.get(sv.id) ?? new ProgressRing(0.62, 0xffb020);
      if (!this.folkRings.has(sv.id)) {
        this.folkRings.set(sv.id, ringId);
        this.scene.add(ringId.mesh);
      }
      ringId.set(sv.position.x, sv.position.y, sv.status === 'warming' ? sv.progress : null);
      if (!shown) return;
      const was = this.prev?.survivors[i]?.position;
      const x = this.lerp(was?.x, sv.position.x, alpha);
      const z = this.lerp(was?.y, sv.position.y, alpha);
      const vx = was ? sv.position.x - was.x : 0;
      const vz = was ? sv.position.y - was.y : 0;
      const speed = Math.hypot(vx, vz) * 20;
      // Buried people stand up to the chest in snow, so their waving arms show above it.
      const buried = sv.status === 'hidden' ? 0.62 : 0;
      fig.root.position.set(x, ease(fig.root.position.y, buried, 8, dt), z);
      let pose: Pose = 'idle';
      const camp = this.level.camp;
      if (s.phase === 'won') pose = 'cheer';
      else if (sv.status === 'collapsed') pose = 'down';
      else if (sv.status === 'hidden' || sv.status === 'stranded' || sv.status === 'separated') pose = 'help';
      else if (speed > 0.35) pose = 'run';
      else if (sv.status === 'worker' && sv.role) pose = 'work';
      else if (sv.status === 'resting' || sv.status === 'worker' || sv.status === 'warming') pose = 'warm';
      fig.pose = pose;
      const cold = sv.status === 'hidden' || sv.status === 'stranded' ? 1 : sv.status === 'warming' ? 1 - sv.progress : sv.status === 'collapsed' ? 1 : 0;
      fig.frost = ease(fig.frost, cold, 6, dt);
      if (pose === 'run') fig.face(vx, vz, dt);
      else if (sv.status === 'resting' || sv.status === 'worker') fig.face(camp.x - x, camp.y - z + 0.01, dt, 7);
      else if (sv.status === 'warming' || sv.status === 'following') fig.face(s.player.position.x - x, s.player.position.y - z, dt, 7);
      else fig.face(Math.sin(VIEW_YAW), Math.cos(VIEW_YAW), dt, 7);
      fig.update(dt, speed, 0, motion);
    });
    // One tent per person brought home, so the camp visibly grows.
    const home = s.survivors.filter((v) => v.status === 'resting' || v.status === 'worker').length;
    const spots = [[-5.5, -1.1], [4.7, -1.2], [-5.4, 2.6], [5, 2.8]] as const;
    while (this.tents.length < Math.min(home, spots.length)) {
      const i = this.tents.length;
      const g = tent(i);
      const [ox, oz] = spots[i]!;
      g.position.set(this.level.camp.x + ox, 0, this.level.camp.y + oz);
      g.rotation.y = ox < 0 ? 0.65 : -0.35;
      g.scale.setScalar(0.01);
      this.scene.add(g);
      this.tents.push({ group: g, t: this.started ? -0.5 : 1, finished: false });
    }
    for (const t of this.tents) {
      t.t = Math.min(1, t.t + dt * 2);
      t.group.scale.setScalar(Math.max(0.01, popOut(t.t)) * 1.1);
    }
  }

  /** Hidden survivors call for help once their authored signal is due (the 2D view shows smoke). */
  private calling(s: SimSnapshot, sv: SurvivorSnapshot): boolean {
    if (sv.status !== 'hidden') return false;
    const def = this.level.entities.find((e) => e.kind === 'survivor' && e.id === sv.id);
    if (!def || def.kind !== 'survivor' || !def.signalAfter) return true;
    const pad = s.camp.pads.find((p) => p.id === def.signalAfter);
    if (pad) return pad.state === 'built';
    return s.objectives.find((o) => o.id === def.signalAfter)?.complete ?? true;
  }

  // ------------------------------------------------------------------ camp

  private updateCamp(s: SimSnapshot, dt: number, motion: boolean): void {
    const c = s.camp;
    this.radius = ease(this.radius, c.outerRadius, 2.6, dt);
    const lit = c.buildings.furnace === 0 || c.fuel > 0;
    const fuel = c.buildings.furnace === 0 ? 0.7 : c.maxFuel > 0 ? clamp01(c.fuel / c.maxFuel) : 0;
    const heat = lit ? 0.6 + fuel * 0.4 : 0;
    this.ground.set(c.position.x, c.position.y, this.radius, heat);
    const flick = motion ? 1 + Math.sin(this.time * 11) * 0.05 + Math.sin(this.time * 17.3) * 0.04 : 1;
    this.fireLight.intensity = ease(this.fireLight.intensity, heat * (c.buildings.furnace > 0 ? 30 : 13) * (1 + this.storm * 0.7), 5, dt) * flick;
    const fpad = c.pads.find((p) => p.building === 'furnace' && p.level === 1);
    const pitGone = c.buildings.furnace > 0 || fpad?.state === 'building';
    this.pit.visible = !pitGone;
    this.fire.update(dt, pitGone ? 0 : 0.95, motion);

    for (const p of c.pads) {
      const v = this.pads.get(p.id);
      if (!v) continue;
      const active = p.state === 'affordable' || p.state === 'confirming';
      v.mark.visible = p.state !== 'built' && p.state !== 'building';
      const mat = v.mark.material as THREE.MeshBasicMaterial;
      mat.color.setHex(p.state === 'locked' ? 0x7d93b5 : active ? 0x3ddc84 : 0xffffff);
      mat.opacity = p.state === 'locked' ? 0.5 : 1;
      v.mark.scale.setScalar(active && motion ? 1 + Math.sin(this.time * 6) * 0.05 : 1);
      v.ring.set(p.position.x, p.position.y, p.state === 'confirming' ? p.progress : null);

      if (p.state !== 'building' && p.state !== 'built') continue;
      let b = this.built.get(p.id);
      if (!b) {
        const g = building(p.building, p.level);
        g.position.set(p.position.x, 0, p.position.y);
        // Small huts face the fire; the furnace door faces the player.
        g.rotation.y = p.building === 'furnace' ? VIEW_YAW : p.position.x < c.position.x ? 0.55 : -0.2;
        g.userData.scale = g.scale.x;
        this.scene.add(g);
        b = { group: g, t: p.state === 'built' && !this.started ? 1 : 0, finished: false };
        this.built.set(p.id, b);
        // An upgraded furnace replaces the previous one.
        for (const q of c.pads) if (q.id !== p.id && q.building === p.building && q.level < p.level) {
          const old = this.built.get(q.id);
          if (old) old.group.visible = false;
        }
      }
      const base = b.group.userData.scale as number;
      if (p.state === 'building') {
        const k = p.progress;
        b.group.scale.set(base * (0.75 + k * 0.25), base * Math.max(0.05, k * 0.8), base * (0.75 + k * 0.25));
        b.group.position.x = p.position.x + (motion ? Math.sin(this.time * 38) * 0.025 : 0);
        if (!this.opts.reducedParticles && hash(Math.floor(this.time * 20)) > 0.5) this.puffs.burst(p.position.x, 0.1, p.position.y, { count: 1, color: 0xe9f2fb, speed: 2.4, up: 1.4, size: 0.13, life: 0.5, spread: 0.7 });
      } else {
        b.t = Math.min(1, b.t + dt * 2.6);
        const y = b.t < 1 ? 0.8 + 0.2 * popOut(b.t) : 1;
        b.group.scale.set(base * (2 - y), base * y, base * (2 - y));
        b.group.position.x = p.position.x;
      }
      const glow = b.group.getObjectByName('glow');
      if (glow) glow.visible = p.building !== 'furnace' || c.fuel > 0;
    }
    if (c.buildings.furnace > 0 && c.fuel > 0 && !this.opts.reducedParticles) {
      this.smokeT += dt;
      if (this.smokeT > 0.22) {
        this.smokeT = 0;
        this.smoke.burst(c.position.x + 0.1, 2.7, c.position.y - 0.12, { count: 1, color: 0xb9c4d6, speed: 0.3, up: 1.6, size: 0.15, life: 2.1, gravity: -0.35, drag: 0.7, grow: 0.2 });
        this.sparks.burst(c.position.x + 0.1, 2.7, c.position.y - 0.1, { count: 1, color: 0xffa63a, speed: 0.6, up: 2.2, size: 0.04, life: 0.9, gravity: 0.6 });
      }
    }
  }
  private smokeT = 0;

  private updateNodes(s: SimSnapshot, dt: number): void {
    for (const r of s.resources) {
      const show = r.revealed && r.remaining > 0;
      let n = this.nodes.get(r.id);
      if (!show) {
        if (n) {
          this.scene.remove(n.group);
          this.nodes.delete(r.id);
        }
        continue;
      }
      if (!n) {
        n = { group: new THREE.Group(), shown: 0, pop: this.started ? 0 : 1 };
        n.group.position.set(r.position.x, 0, r.position.y);
        this.nodes.set(r.id, n);
        this.scene.add(n.group);
      }
      if (n.shown !== r.remaining) {
        n.group.clear();
        n.shown = r.remaining;
        for (let i = 0; i < r.remaining; i++) {
          const m = new THREE.Mesh(this.geo[r.resource], KIT_MATERIAL);
          m.castShadow = true;
          const row = i < 3 ? 0 : i < 5 ? 1 : 2;
          const col = i < 3 ? i - 1 : i < 5 ? i - 3.5 : i - 5.5;
          if (r.resource === 'wood') {
            m.position.set((hash(i) - 0.5) * 0.08, 0.09 + row * 0.13, col * 0.17);
          } else m.position.set(col * 0.28, 0.12 + row * 0.16, (hash(i) - 0.5) * 0.22);
          m.rotation.y = r.resource === 'wood' ? 0 : hash(i + 3) * 3;
          m.scale.setScalar(1.15);
          n.group.add(m);
        }
      }
      n.pop = Math.min(1, n.pop + dt * 2.4);
      n.group.scale.setScalar(Math.max(0.01, popOut(n.pop)));
      n.group.position.y = Math.sin(clamp01(n.pop) * Math.PI) * 0.5;
    }
  }

  // ------------------------------------------------------------------ rope, weather, camera

  private updateRope(s: SimSnapshot): void {
    const post = this.level.rope;
    const t = s.rope?.trail;
    if (!post || !t || t.length < 4 || s.player.collapsed || s.phase === 'won') {
      this.rope.mesh.visible = false;
      return;
    }
    const pts = this.ropePts;
    let n = 0;
    const put = (x: number, y: number, z: number): void => {
      const p = pts[n] ?? (pts[n] = new THREE.Vector3());
      p.set(x, y, z);
      n++;
    };
    put(post.x, 0.58, post.y);
    // Straight run from the post to where the trail starts, sagging slightly.
    const x0 = t[0]!;
    const z0 = t[1]!;
    for (let i = 1; i < 6; i++) {
      const k = i / 6;
      put(post.x + (x0 - post.x) * k, 0.58 * (1 - k) + 0.12 * k - Math.sin(k * Math.PI) * 0.1, post.y + (z0 - post.y) * k);
    }
    const h = this.hero.root.position;
    const count = t.length / 2;
    for (let i = 0; i < count; i++) {
      const a = Math.max(0, i - 1);
      const b = Math.min(count - 1, i + 1);
      const left = count - 1 - i;
      const lift = left < 4 ? ((4 - left) / 4) * 0.28 : 0;
      put((t[a * 2]! + t[i * 2]! * 2 + t[b * 2]!) / 4, 0.13 + lift, (t[a * 2 + 1]! + t[i * 2 + 1]! * 2 + t[b * 2 + 1]!) / 4);
    }
    put(h.x, 0.43, h.z);
    pts.length = n;
    this.rope.set(pts, 0.075);
  }

  private updateWeather(s: SimSnapshot, dt: number, motion: boolean): void {
    const w = s.weather;
    const target = w.stage === 'blizzard' ? 1 : w.stage === 'forecast' ? 0.35 : 0;
    this.storm = ease(this.storm, target, 0.9, dt);
    const k = this.storm;
    this.bg.setHex(SKY.calm).lerp(this.tmp.setHex(SKY.storm), k);
    this.fog.color.copy(this.bg);
    this.sun.intensity = 2.5 - k * 1.75;
    this.sun.color.setHex(0xfff1dc).lerp(this.tmp.setHex(0x9fbdf0), k);
    this.sky.intensity = 1.75 - k * 0.65;
    this.flakes.update(dt, this.opts.reducedParticles ? 0 : 0.07 + k * 0.93, this.focus.x, this.focus.z, motion);
  }
  private readonly tmp = new THREE.Color();

  private viewDistance(): number {
    const t = Math.tan((FOV * Math.PI) / 360);
    const across = 8 / (2 * t * this.camera.aspect);
    const tall = 9 / (2 * t);
    return Math.min(30, Math.max(across, tall));
  }

  /** How far from the focus snow must be drawn to fill the view. */
  private viewRadius(): number {
    const half = this.viewDistance() * Math.tan((FOV * Math.PI) / 360);
    return Math.min(21, Math.hypot(half * this.camera.aspect, half / Math.sin(VIEW_PITCH)) + 3.5);
  }

  /** Ground area on screen, measured from the focus (halves, in tiles). */
  private viewArea(): { yaw: number; halfW: number; far: number; near: number } {
    const dist = this.viewDistance() * (1 + this.winT * 0.35);
    const t = Math.tan((FOV * Math.PI) / 360);
    const half = (FOV * Math.PI) / 360;
    const flat = Math.cos(VIEW_PITCH) * dist;
    const high = Math.sin(VIEW_PITCH) * dist;
    return {
      yaw: VIEW_YAW + (this.opts.reducedMotion ? 0 : this.winT * 0.35),
      halfW: dist * t * this.camera.aspect,
      far: Math.min(24, high / Math.tan(VIEW_PITCH - half) - flat + 0.8),
      near: flat - high / Math.tan(VIEW_PITCH + half) + 2.2,
    };
  }

  private updateCamera(s: SimSnapshot, x: number, z: number, dt: number, motion: boolean): void {
    if (s.phase === 'won') this.winT = Math.min(1, this.winT + dt * 0.45);
    const win = this.winT * this.winT * (3 - 2 * this.winT);
    // Look a little ahead of the hero (up the screen), so there is more snow than ground in view.
    const ax = x * (1 - win) + this.level.camp.x * win - Math.sin(VIEW_YAW) * 0.6;
    const az = z * (1 - win) + this.level.camp.y * win - Math.cos(VIEW_YAW) * 0.6;
    if (!this.started) {
      this.focus.set(ax, 0, az);
      this.started = true;
    } else {
      this.focus.x = ease(this.focus.x, ax, motion ? 6 : 30, dt);
      this.focus.z = ease(this.focus.z, az, motion ? 6 : 30, dt);
    }
    const dist = this.viewDistance() * (1 + win * 0.35);
    const yaw = VIEW_YAW + (motion ? win * 0.35 : 0);
    const flat = Math.cos(VIEW_PITCH) * dist;
    this.camera.position.set(this.focus.x + Math.sin(yaw) * flat, Math.sin(VIEW_PITCH) * dist, this.focus.z + Math.cos(yaw) * flat);
    this.camera.lookAt(this.focus);
    this.shake = Math.max(0, this.shake - dt * 0.9);
    if (motion && this.shake > 0) {
      const a = this.shake * 0.42;
      this.camera.position.x += Math.sin(this.time * 61) * a;
      this.camera.position.y += Math.sin(this.time * 73) * a * 0.6;
    }
    this.fog.near = dist + 7 - this.storm * 7;
    this.fog.far = dist + 30 - this.storm * 13;
    const r = this.viewRadius();
    const sc = this.sun.shadow.camera;
    if (sc.right !== r) {
      sc.left = -r;
      sc.right = r;
      sc.top = r;
      sc.bottom = -r;
      sc.updateProjectionMatrix();
    }
    // Snap the light to whole texels so shadow edges do not crawl as the camera moves.
    const texel = (2 * r) / this.sun.shadow.mapSize.x;
    const sx = Math.round(this.focus.x / texel) * texel;
    const sz = Math.round(this.focus.z / texel) * texel;
    this.sun.target.position.set(sx, 0, sz);
    this.sun.position.set(sx - 9, 19, sz - 6);
  }

  // ------------------------------------------------------------------ labels

  private screen(x: number, y: number, z: number): { x: number; y: number; ok: boolean } {
    this.v.set(x, y, z).project(this.camera);
    return { x: (this.v.x * 0.5 + 0.5) * this.viewW, y: (0.5 - this.v.y * 0.5) * this.viewH, ok: Math.abs(this.v.x) < 1.25 && Math.abs(this.v.y) < 1.2 && this.v.z < 1 };
  }

  private updateLabels(s: SimSnapshot, dt: number): void {
    const l = this.labels;
    this.camera.updateMatrixWorld();
    l.begin();
    if (s.phase === 'won') {
      l.end();
      return;
    }
    for (const p of s.camp.pads) {
      if (p.state === 'built') continue;
      const at = this.screen(p.position.x, p.building === 'furnace' ? 1.75 : 1.0, p.position.y);
      if (!at.ok) continue;
      if (p.state === 'locked') l.put(p.id, 'pad', tk('a11y.world.locked'), at.x, at.y, { state: 'locked' });
      else if (p.state === 'building' || p.state === 'confirming') l.put(p.id, 'pad', tk('a11y.world.building', { pct: `${Math.round(p.progress * 100)}%` }), at.x, at.y - 40, { state: p.state });
      else l.put(p.id, 'pad', '', at.x, at.y, { state: p.state, cost: p.cost, have: s.camp.storage });
    }
    for (const sv of s.survivors) {
      const calls = this.calling(s, sv) || sv.status === 'stranded' || sv.status === 'separated';
      const text = calls ? tk('world.helpShout') : sv.status === 'collapsed' ? tk('a11y.world.collapsed') : sv.status === 'worker' && sv.role ? tk(`a11y.world.role.${sv.role}`) : '';
      if (!text) continue;
      const at = this.screen(sv.position.x, calls ? 2.1 : 1.5, sv.position.y);
      if (at.ok) l.put(sv.id, calls ? 'help' : 'role', text, at.x, at.y, { scale: calls && !this.opts.reducedMotion ? 1 + Math.sin(this.time * 7 + sv.position.x) * 0.07 : 1 });
    }
    this.gains = this.gains.filter((g) => (g.t += dt) < 1.1);
    this.gains.forEach((g, i) => {
      if (g.t < 0) return;
      const at = this.screen(g.x, g.y + g.t * 0.9, g.z);
      if (at.ok) l.put(`gain-${i}`, 'gain', g.text, at.x, at.y, { opacity: clamp01((1.1 - g.t) * 3), scale: Math.min(1, 0.5 + g.t * 4) });
    });
    l.end();
  }

  /** Step quality down on slow devices: first resolution, then shadows. Never steps back up mid-level. */
  private watchSpeed(dtMs: number): void {
    if (document.visibilityState === 'hidden') return;
    this.slow = this.slow * 0.96 + dtMs * 0.04;
    if (this.time < 1.2 || this.slow < 26 || this.quality >= 3) return;
    this.quality++;
    this.slow = 16;
    if (this.quality === 1) this.renderer.setPixelRatio(Math.max(1, this.baseRatio * 0.7));
    else if (this.quality === 2) this.renderer.setPixelRatio(Math.min(1, this.baseRatio));
    else this.sun.castShadow = false;
    this.renderer.setSize(this.viewW, this.viewH, false);
  }

  /** For checks in the browser: renderer cost of the last frame. */
  get stats(): { calls: number; triangles: number; quality: number } {
    return { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, quality: this.quality };
  }
}
