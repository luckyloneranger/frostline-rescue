// Real-time 3D view of every level. It reads immutable snapshots and
// events exactly like the 2D scene and never changes the simulation; all motion here is dressing.
import * as THREE from 'three';
import type { LevelData, PadSnapshot, ResourceType, SimSnapshot, SurvivorSnapshot } from '../contracts';
import { RESOURCE_TYPES } from '../contracts';
import { biomeForLevel, DEFAULT_BIOME_ID, type BiomeDef } from '../content/biomes';
import { createCueLedger } from '../game/cue-ledger';
import type { RenderOptions } from '../render/game-scene';
import { ripSize, type RipSize } from '../content/rope-feel';
import { pt } from '../content/product-strings';
import { buildingYaw, COAL_BIN_YAW, COAL_PILE, findTentSpots, tentYaw } from '../sim/footprints';
import { OFFER_BEAT_MS } from '../ui/ending-beat';
import { tk } from '../ui/strings';
import { dotTexture, Flame, Footprints, Halo, haloTexture, Particles, ProgressRing, Snowfall } from './effects';
import { DigRhythm, DigStroke, THROW_AT } from './dig';
import { Figure, HERO_OUTFIT, OUTFITS, SURVIVOR_OUTFITS, type Pose } from './figure';
import { Contact } from './contact';
import { FinaleView, isParty, RUN_SLED, seatOf } from './finale';
import { Bridge, heaterModel, sledMesh } from './gear';
import { Ground, type Warmth } from './ground';
import { clearIce, Hazards, iceBlock } from './hazards';
import { box, clamp01, ease, hash, Kit, KIT_MATERIAL, lightShadow, popOut, rock } from './kit';
import { Wolf } from './wolf';
import { Labels } from './labels';
import { LoopFrame } from './loop-frame';
import { QualityPicker, StepBlend } from './motion';
import { fireSpot, PersonMotion, turnToward, wrap, type PersonInput } from './people';
import { BEACON_HEIGHT, boat, boulder, building, campfire, coalBin, debris, driftwoodGeometry, lanternString, pineGeometry, ropePost, signpost, snowman, STACK_STEP, supplyGeometry, tent, wreck } from './props';
import { RopeView } from './rope-view';
import { SnowCollars } from './snow-collar';
import { HEIGHT, Snowfield } from './snowfield';
import { Ending, partySpots, shareSpots, Walk } from './victory';

/** Camera turn. Input is rotated by the same angle, so "up" always walks away from the viewer. */
export const VIEW_YAW = 0.3;
const VIEW_PITCH = 0.94;
const FOV = 38;
const HERO_SCALE = 1.15;
/** Where the sun stands relative to the view, and the two axes across its light. */
const SUN_FROM = new THREE.Vector3(-9, 19, -6);
const SUN_RIGHT = new THREE.Vector3(0, 1, 0).cross(SUN_FROM).normalize();
const SUN_UP = SUN_FROM.clone().cross(SUN_RIGHT).normalize();

/** Turn a screen-space move (x right, y down) into world axes for the angled camera. */
export function screenToWorld(x: number, y: number): { x: number; y: number } {
  const c = Math.cos(VIEW_YAW);
  const s = Math.sin(VIEW_YAW);
  const wx = x * c + y * s;
  const wy = -x * s + y * c;
  const m = Math.max(1, Math.hypot(wx, wy));
  return { x: wx / m, y: wy / m };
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

const SKIES = { tundra: { calm: 0xbcdcf6, storm: 0x4c6c9c }, coast: { calm: 0xb4dbe2, storm: 0x4a7688 } } as const;
/** Distance the drawn sled trails behind the hero (tiles). */
const SLED_BEHIND = 1.15;
/** Seconds a rescued person's thanks stay up. */
const THANKS_SEC = 1.7;
interface Person { readonly fig: Figure; ice: THREE.Mesh | null; readonly mo: PersonMotion; thanks: number }
/** Most contact shadows drawn at once. */
const BLOBS = 24;
/** Dust where a big lump of snow lands. */
const LAND_PUFF = { count: 1, color: 0xffffff, speed: 0.5, up: 0.7, size: 0.13, life: 0.42, gravity: 0.5, grow: 0.5, spread: 0.06 } as const;

export class World3D {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 1, 90);
  private readonly sun = new THREE.DirectionalLight(0xffedd2, 2.75);
  private readonly sky = new THREE.HemisphereLight(0xd9ecff, 0x7f9fd8, 1.5);
  private readonly fireLight = new THREE.PointLight(0xffa048, 0, 13, 1.5);
  private readonly fog = new THREE.Fog(SKIES.tundra.calm, 20, 50);
  private readonly bg = new THREE.Color(SKIES.tundra.calm);
  private readonly biome: BiomeDef;
  private readonly look: { readonly calm: number; readonly storm: number };
  private readonly hazards = new Hazards();
  private readonly finale: FinaleView | null;
  /** How far each person has climbed onto the sled in the escape, 0..1, and where they jumped from. */
  private readonly aboard = new Map<string, { k: number; x: number; z: number }>();
  private readonly prints = new Footprints();
  private readonly dot = dotTexture();
  private readonly haloTex = haloTexture();
  private readonly fireHalo: Halo;
  private readonly mouthHalo: Halo;
  private readonly blobs: THREE.InstancedMesh;
  private readonly mood = document.createElement('div');
  private readonly bridges = new Map<string, Bridge>();
  private readonly heaters = new Map<string, { group: THREE.Group; halo: Halo; heat: number }>();
  private readonly holes = new Set<number>();
  private groundSnow: readonly number[] | null = null;
  private readonly sled = new THREE.Group();
  private readonly sledLoad = new THREE.Group();
  private sledBody: THREE.Mesh | null = null;
  private sledSkin: string | null = null;
  private towed = false;
  private readonly beams: THREE.Mesh[] = [];
  private readonly tentSpots: readonly (readonly [number, number])[];
  private readonly ground: Ground;
  private readonly snow: Snowfield;
  private readonly puffs = new Particles(false);
  private readonly smoke = new Particles(false, true);
  private readonly sparks = new Particles(true);
  private readonly flakes = new Snowfall();
  private readonly rope: RopeView;
  private readonly loopFrame = new LoopFrame();
  /** What happens once the closing loop snaps tight. */
  private onSnap: (() => void) | null = null;
  private readonly grip = new THREE.Vector3();
  private readonly fire = new Flame();
  private readonly pit = campfire();
  private readonly labels: Labels;
  private hero: Figure;
  private outfit: string | null = null;
  private deco: THREE.Object3D | null = null;
  private decoKey: string | null = null;
  private readonly folk = new Map<string, Person>();
  private readonly collars = new SnowCollars();
  private readonly person: PersonInput = { dt: 0, status: 'hidden', x: 0, z: 0, snowTop: 0, heroX: 0, heroZ: 0, shown: false, frozen: false, riding: false, motion: true, front: VIEW_YAW, open: (x, z) => this.level.collision[Math.floor(z)]?.[Math.floor(x)] === '.',
    shallow: (x, z) => this.person.open(x, z) && (this.steps.curr?.snow[Math.floor(z) * this.level.width + Math.floor(x)] ?? 0) < 3 };
  private readonly wolves = new Map<string, Wolf>();
  private readonly coalBin = new THREE.Group();
  private readonly coalLumps: THREE.Mesh[] = [];
  private meals = 0;
  private workT = 0;
  private readonly iceGeo = iceBlock();
  private readonly iceMat = clearIce();
  private readonly folkRings = new Map<string, ProgressRing>();
  private readonly tents: Built[] = [];
  private readonly contact: Contact;
  private readonly built = new Map<string, Built>();
  private readonly pads = new Map<string, { mark: THREE.Mesh; ring: ProgressRing }>();
  private readonly nodes = new Map<string, { group: THREE.Group; shown: number; pop: number }>();
  private readonly geo: Record<ResourceType, THREE.BufferGeometry>;
  private readonly stack: { r: ResourceType; mesh: THREE.Mesh; pop: number }[] = [];
  private items: Item[] = [];
  private gains: { x: number; y: number; z: number; text: string; r: ResourceType | null; t: number; rip?: RipSize }[] = [];
  private readonly ledger = createCueLedger();
  private opts: RenderOptions = { reducedMotion: false, reducedParticles: false };
  private readonly steps = new StepBlend<SimSnapshot>();
  private readonly heroAt = { x: 0, z: 0, vx: 0, vz: 0, speed: 0 };
  private readonly roped = new Set<number>();
  private readonly focus = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private started = false;
  private time = 0;
  private digUntil = 0;
  private skid = 0;
  private readonly rhythm: DigRhythm;
  private readonly stroke: DigStroke;
  private shake = 0;
  /** 1 when a big loop rips out, fading: the camera jumps in, then eases back. */
  private punch = 0;
  private radius = 0;
  private storm = 0;
  private winT = 0;
  /** Seconds the upgrade choice has been waiting. */
  private offerT = 0;
  private readonly ending = new Ending();
  /** The picture has lost its colour after a defeat. */
  private drained = false;
  private emit = 0;
  private fireLevel = 0;
  /** 1 when a gust hits, fading out: the fire gutters and the snow blows harder. */
  private gust = 0;
  private readonly quality: QualityPicker;
  private readonly baseRatio: number;
  private readonly resize: ResizeObserver;
  private viewW = 1;
  private viewH = 1;

  constructor(parent: HTMLElement, private readonly level: LevelData) {
    this.rhythm = new DigRhythm(level);
    this.stroke = new DigStroke(this.rhythm);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.canvas = this.renderer.domElement;
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    // Phones have small, dense screens: a little under full density looks the same and leaves the graphics chip headroom.
    this.baseRatio = Math.min(window.matchMedia('(pointer: coarse)').matches ? 1.75 : 2, window.devicePixelRatio || 1);
    this.quality = new QualityPicker(((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 3 ? 1 : 0);
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    parent.appendChild(this.canvas);
    // Soft darkening toward the edges, turning to frost in a storm. A plain DOM layer, so it is cheap.
    this.mood.setAttribute('aria-hidden', 'true');
    this.mood.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:3;background:radial-gradient(ellipse at 50% 45%,rgba(20,40,80,0) 58%,rgba(18,36,78,.34) 100%)';
    const frost = document.createElement('div');
    frost.style.cssText = 'position:absolute;inset:0;opacity:0;background:radial-gradient(ellipse at 50% 48%,rgba(226,244,255,0) 52%,rgba(226,244,255,.78) 108%)';
    this.mood.appendChild(frost);
    parent.appendChild(this.mood);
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

    this.tentSpots = findTentSpots(level);
    this.contact = new Contact(level);
    this.scene.add(this.contact.warmUp);
    this.biome = biomeForLevel(level);
    this.look = this.biome.id === DEFAULT_BIOME_ID ? SKIES.tundra : SKIES.coast;
    this.ground = new Ground(level, new THREE.Color(this.biome.groundTint).lerp(new THREE.Color(0xffffff), 0.45).getHex());
    this.snow = new Snowfield(level, this.biome, (x, y) => this.ground.isWater(x, y));
    this.snow.lumps.onLand = (x, y, z, r) => {
      if (r > 0.17) this.smoke.burst(x, y + 0.05, z, LAND_PUFF);
    };
    this.rope = new RopeView(level);
    this.snow.ropeDelay = this.rope.delayAt;
    this.fireHalo = new Halo(this.haloTex, 0xff8a35, 3.4, 0.55);
    this.mouthHalo = new Halo(this.haloTex, 0xffb055, 1.5, 0.6);
    const disc = new THREE.CircleGeometry(1, 16);
    disc.rotateX(-Math.PI / 2);
    this.blobs = new THREE.InstancedMesh(disc, new THREE.MeshBasicMaterial({ map: this.dot, color: 0x21406e, transparent: true, opacity: 0.42, depthWrite: false }), BLOBS);
    this.blobs.frustumCulled = false;
    this.hero = new Figure(HERO_OUTFIT, true);
    this.hero.root.scale.setScalar(HERO_SCALE);
    this.geo = { wood: supplyGeometry('wood'), coal: supplyGeometry('coal'), food: supplyGeometry('food'), scrap: supplyGeometry('scrap') };
    const camp = level.camp;
    this.pit.position.set(camp.x, 0, camp.y);
    this.fire.group.position.set(camp.x, 0.16, camp.y);
    this.fireLight.position.set(camp.x, 1.9, camp.y + 0.4);
    this.scene.add(
      this.sun, this.sun.target, this.sky, this.fireLight, this.ground.mesh, this.snow.mesh, this.snow.lumps.mesh, this.hero.root,
      this.puffs.mesh, this.smoke.mesh, this.sparks.mesh, this.flakes.points, this.rope.root, this.fire.group, this.pit,
      this.collars.mesh, this.hazards.root, this.prints.mesh, this.blobs, this.fireHalo.sprite, this.mouthHalo.sprite, this.ending.mesh,
    );
    this.finale = level.finale ? new FinaleView(level, this.haloTex) : null;
    if (this.finale) this.scene.add(this.finale.root);
    this.addScenery();
    const measure = (): void => {
      this.viewW = Math.max(1, parent.clientWidth);
      this.viewH = Math.max(1, parent.clientHeight);
      this.renderer.setSize(this.viewW, this.viewH, false);
      this.labels.setSize(this.viewW, this.viewH);
      this.camera.aspect = this.viewW / this.viewH;
      this.camera.updateProjectionMatrix();
      // Resizing cleared the picture after this frame was drawn: draw it again so it never blinks.
      if (this.started) this.renderer.render(this.scene, this.camera);
    };
    this.applyQuality();
    measure();
    // Build the shaders now instead of during the first seconds of play.
    this.renderer.compile(this.scene, this.camera);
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
    const skin = this.opts.cosmetics?.sled ?? null;
    if (this.level.sled && (skin !== this.sledSkin || !this.sledBody)) {
      this.sledSkin = skin;
      if (this.sledBody) {
        this.sledBody.geometry.dispose();
        this.sled.remove(this.sledBody);
      }
      this.sledBody = sledMesh(skin);
      this.sled.add(this.sledBody);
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
    if (this.steps.push(s)) this.reset(s);
    if (!this.ledger.claim(s.tick)) return;
    this.rhythm.step(s);
    this.stroke.aim(s, this.heroAt.vx, this.heroAt.vz);
    const particles = !this.opts.reducedParticles;
    this.rope.step(this.steps.prev, s);
    if (s.events.some((e) => e.type === 'SnowRoped' || e.type === 'WolfCaught')) this.closeLoop(s);
    for (const e of s.events) {
      switch (e.type) {
        case 'SnowDepthReduced':
          // Layers that give way between two strokes still shake the shovel.
          if (this.hero.pose === 'dig' && this.stroke.target?.tick !== s.tick) this.hero.jolt(0.35);
          if (particles) this.puffs.burst(e.x + 0.5, 0.4, e.y + 0.5, { count: 4, color: 0xffffff, speed: 1.8, up: 2.8, size: 0.05, life: 0.5, spread: 0.4 });
          break;
        case 'IceStageChanged':
          this.shake = Math.max(this.shake, e.stage === 'broken' ? 0.3 : 0.1);
          if (particles) this.puffs.burst(e.x + 0.5, 0.1, e.y + 0.5, { count: e.stage === 'broken' ? 22 : 7, color: e.stage === 'broken' ? 0x9fdcf4 : 0xe6f7ff, speed: 2, up: e.stage === 'broken' ? 4.6 : 2, size: 0.09, life: 0.7, spread: 0.5 });
          break;
        case 'AvalancheWarning':
          this.shake = 0.22;
          break;
        case 'AvalancheFell': {
          const a = s.hazards?.avalanches.find((q) => q.id === e.hazardId);
          if (a) this.hazards.fall(a, s.width, particles && !this.opts.reducedMotion);
          this.shake = 0.5;
          break;
        }
        case 'SledAttached':
        case 'PortableHeaterPicked':
          this.confetti(s.player.position.x, 1, s.player.position.y, 12);
          break;
        case 'PortableHeaterPlaced':
          if (particles) this.sparks.burst(e.x, 0.8, e.y, { count: 14, color: 0xffb03a, speed: 1.4, up: 3.2, size: 0.05, life: 0.8, gravity: 2 });
          break;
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
            this.crewReact(s, 'cheer');
          }
          break;
        }
        case 'SurvivorRescued': {
          const f = s.survivors.find((q) => q.id === e.survivorId);
          if (f) this.confetti(f.position.x, 1, f.position.y, 14);
          this.crewReact(s, this.riding(s) ? 'cheer' : 'greet', e.survivorId);
          break;
        }
        case 'SurvivorFound': {
          const f = s.survivors.find((q) => q.id === e.survivorId);
          if (!f) break;
          this.folk.get(f.id)?.mo.start('scramble');
          if (particles) this.puffs.burst(f.position.x, 0.6, f.position.y, { count: 12, color: 0xffffff, speed: 2.8, up: 3.4, size: 0.11, life: 0.6, spread: 0.3 });
          break;
        }
        case 'SurvivorWarmingStarted': {
          const f = this.folk.get(e.survivorId);
          if (f && particles) this.sparks.burst((f.mo.x + s.player.position.x) / 2, 0.8, (f.mo.z + s.player.position.y) / 2, { count: 7, color: 0xffb03a, speed: 0.5, up: 1.5, size: 0.045, life: 0.8, gravity: 0.6 });
          break;
        }
        case 'SurvivorRecovered':
          // Rested and ready to help.
          if (s.survivors.some((q) => q.id === e.survivorId && q.status === 'worker')) this.folk.get(e.survivorId)?.mo.start('cheer');
          break;
        case 'FuelAdded':
          // The stoker's load goes in through the furnace door.
          for (const w of s.survivors) {
            if (w.role !== 'stoker' || w.status !== 'worker' || e.amount !== 1) continue;
            const f = this.folk.get(w.id);
            if (f && f.fig.hands.children.length > 0) this.fly('coal', f.fig.hands.getWorldPosition(new THREE.Vector3()), () => new THREE.Vector3(this.level.camp.x + 0.2, 0.55, this.level.camp.y + 0.5), 0);
          }
          if (particles) this.sparks.burst(this.level.camp.x, 1.2, this.level.camp.y + 0.6, { count: 14, color: 0xffb03a, speed: 1.4, up: 3.4, size: 0.05, life: 0.9, gravity: 2 });
          break;
        case 'SurvivorFroze': {
          const f = s.survivors.find((q) => q.id === e.survivorId);
          if (f && particles) this.puffs.burst(f.position.x, 1, f.position.y, { count: 14, color: 0xa8e2ff, speed: 1.6, up: 2.2, size: 0.1, life: 0.7, spread: 0.4 });
          break;
        }
        case 'CoalDugUp':
          if (particles) this.puffs.burst(e.x, 0.3, e.y, { count: 16, color: 0x3a3f47, speed: 2.2, up: 3.4, size: 0.1, life: 0.7, spread: 0.3 });
          break;
        case 'WolfBit':
          this.shake = Math.max(this.shake, 0.3);
          if (particles) this.puffs.burst(s.player.position.x, 0.6, s.player.position.y, { count: 12, color: 0xffffff, speed: 2.6, up: 3, size: 0.12, life: 0.6, spread: 0.3 });
          break;
        case 'WolfDizzy':
          this.wolfDown(s, e.wolfId);
          break;
        case 'GustHit':
          this.shake = Math.max(this.shake, 0.32);
          this.gust = 1;
          if (particles) {
            this.puffs.burst(s.camp.position.x, 1.4, s.camp.position.y, { count: 22, color: 0xe9f2fb, speed: 6, up: 1.6, size: 0.14, life: 0.8, spread: 1.2 });
            if (e.entityId) this.puffs.burst(e.x, 0.3, e.y, { count: 20, color: 0xffffff, speed: 3, up: 3.8, size: 0.14, life: 0.8, spread: 0.4 });
          }
          break;
        case 'UpgradeChosen':
          this.confetti(s.player.position.x, 1.2, s.player.position.y, 18);
          break;
        case 'FinaleStarted':
          this.shake = e.kind === 'sled' ? 0.6 : 0.25;
          break;
        case 'FireRaided': {
          const c = s.camp.position;
          this.shake = Math.max(this.shake, 0.38);
          this.gust = 0.8;
          if (particles) {
            this.sparks.burst(c.x, 1, c.y + 0.3, { count: 34, color: 0xffa63a, speed: 4.6, up: 5, size: 0.07, life: 1, gravity: 7, spread: 0.4 });
            this.puffs.burst(c.x, 0.8, c.y, { count: 14, color: 0x3a3f47, speed: 4, up: 3.6, size: 0.1, life: 0.8, spread: 0.4 });
          }
          break;
        }
        case 'BlizzardStarted':
          this.shake = 0.3;
          break;
        case 'LevelCompleted':
          // Without motion one burst has to do; otherwise the celebration times its own (victory.ts).
          if (this.opts.reducedMotion) for (let i = 0; i < 6; i++) this.confetti(this.winSpot().x + (hash(i) - 0.5) * 6, 2, this.winSpot().y + (hash(i + 9) - 0.5) * 4, 16);
          break;
        default:
      }
    }
  }

  /** Draw one frame. `alpha` blends the previous and current step; `dtMs` drives cosmetic motion only. */
  applySnapshot(s: SimSnapshot, alpha: number, dtMs: number): void {
    // Before drawing: resizing clears the picture, so doing it afterwards showed one blank frame.
    if (document.visibilityState !== 'hidden' && this.time > 0.5 && this.quality.frame(dtMs)) this.applyQuality();
    const dt = Math.min(0.1, Math.max(0, dtMs / 1000));
    // Whatever earned an upgrade still plays out while its cards are on their way.
    this.offerT = s.upgrades?.offer ? this.offerT + dt : 0;
    const frozen = s.phase === 'paused' || s.phase === 'failed' || (!!s.upgrades?.offer && (this.offerT > OFFER_BEAT_MS / 1000 || this.opts.reducedMotion));
    // A lost run comes to rest within a second instead of stopping dead.
    const adt = s.phase === 'failed' ? dt * this.ending.slow(dt, !this.opts.reducedMotion) : frozen ? 0 : dt;
    this.time += adt;
    if (this.steps.push(s)) this.reset(s);
    const prev = this.steps.prev;
    const motion = !this.opts.reducedMotion;
    this.updateEnding(s, adt, motion);
    const { x: px, z: pz } = this.moveHero(
      this.steps.at(prev?.player.position.x, s.player.position.x, alpha),
      this.steps.at(prev?.player.position.y, s.player.position.y, alpha),
      adt,
    );
    this.syncGround(s);
    this.snow.sync(s.snow, this.roped, px, pz, s.player.facing.x, s.player.facing.y, motion && !this.opts.reducedParticles);
    this.roped.clear();

    this.updateHero(s, px, pz, adt, alpha, motion);
    this.updateFolk(s, alpha, adt, motion);
    this.updateWolves(s, alpha, adt, motion);
    this.updateCamp(s, adt, motion);
    this.updateGear(s, px, pz, adt, motion);
    this.updateFinale(s, px, pz, adt, dt, motion);
    this.updateNodes(s, adt);
    this.updateItems(adt);
    this.updateRope(s, adt, motion);
    this.updateWeather(s, adt, motion);
    this.updateCamera(s, px, pz, dt, motion);
    this.snow.update({
      dt: adt, heroX: px, heroZ: pz, centerX: this.focus.x, centerZ: this.focus.z,
      ...this.viewArea(), highContrast: this.opts.highContrast === true,
    });
    this.puffs.update(adt);
    this.smoke.update(adt, this.camera.quaternion);
    this.sparks.update(adt);
    this.updateLabels(s, adt);
    this.renderer.render(this.scene, this.camera);
  }

  destroy(): void {
    this.resize.disconnect();
    this.labels.destroy();
    this.hero.dispose();
    for (const f of this.folk.values()) f.fig.dispose();
    for (const w of this.wolves.values()) w.dispose();
    this.contact.dispose();
    this.collars.dispose();
    this.iceGeo.dispose();
    this.iceMat.dispose();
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
    this.hazards.dispose();
    this.finale?.dispose();
    this.prints.dispose();
    this.ending.dispose();
    this.fireHalo.dispose();
    this.mouthHalo.dispose();
    for (const h of this.heaters.values()) h.halo.dispose();
    this.blobs.dispose();
    this.dot.dispose();
    this.haloTex.dispose();
    this.mood.remove();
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
    const coast = this.biome.id !== DEFAULT_BIOME_ID;
    const bridged = new Set(level.pads.flatMap((p) => (p.opensTiles ?? []).map((t) => `${t.x},${t.y}`)));
    for (let y = 0; y < level.height; y++) {
      for (let x = 0; x < level.width; x++) {
        const ch = level.collision[y]?.[x];
        const k = hash(x * 31 + y * 17);
        const edge = x === 0 || x === level.width - 1;
        if (ch === '#' && !edge && y !== level.height - 1) {
          const b = boulder(x + y * 3.7);
          b.position.set(x + 0.5, 0, y + 0.5);
          this.scene.add(b);
        } else if (ch === '#' && edge && k > (coast ? 0.8 : 0.42) && y < level.height - 3) plant(x + (x === 0 ? 0.1 : 0.9), y + 0.5, 0.75 + k * 0.4, k);
        else if (ch === 'x' && !bridged.has(`${x},${y}`)) {
          const d = debris();
          d.position.set(x + 0.5, 0, y + 0.5);
          this.scene.add(d);
        }
      }
    }
    // A forest beyond the walls and across the ice.
    const open = this.ground.isWater(level.width / 2, -1);
    for (let i = 0; i < (coast ? 45 : 90); i++) {
      const side = i % 3;
      const a = hash(i * 3.1);
      const b = hash(i * 7.7);
      const x = side === 0 ? -1.2 - a * 6 : side === 1 ? level.width + 1.2 + a * 6 : a * level.width;
      const z = side === 2 ? (open ? -7.5 - b * 4 : -1.4 - b * 7) : b * (level.height - 3);
      plant(x, z, 0.85 + hash(i) * 0.6, hash(i + 0.5));
    }
    // Planted in bands across the map, so the ones out of view are skipped.
    const pine = pineGeometry();
    const bands = new Map<number, THREE.Matrix4[]>();
    for (const at of spots) {
      const x = at.elements[12]!;
      const key = Math.floor(at.elements[14]! / 7) * 3 + (x < 1 ? 0 : x > level.width - 1 ? 2 : 1);
      const l = bands.get(key);
      if (l) l.push(at);
      else bands.set(key, [at]);
    }
    for (const l of bands.values()) {
      const pines = lightShadow(new THREE.InstancedMesh(pine, KIT_MATERIAL, l.length));
      l.forEach((at, i) => pines.setMatrixAt(i, at));
      pines.castShadow = true;
      pines.receiveShadow = true;
      pines.computeBoundingSphere();
      this.scene.add(pines);
    }
    if (coast) {
      const logs = new THREE.InstancedMesh(driftwoodGeometry(), KIT_MATERIAL, 14);
      for (let i = 0; i < 14; i++) {
        const left = i % 2 === 0;
        const x = left ? -0.2 - hash(i * 2.3) * 1.6 : level.width + 0.2 + hash(i * 2.3) * 1.6;
        logs.setMatrixAt(i, m.compose(new THREE.Vector3(x, 1.16, 1 + hash(i * 4.1) * (level.height - 4)), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), hash(i) * 6), new THREE.Vector3().setScalar(0.8 + hash(i * 3) * 0.4)));
      }
      logs.castShadow = true;
      logs.frustumCulled = false;
      this.scene.add(logs);
      const b = boat();
      b.position.set(level.width * 0.68, 0.2, -1.5);
      b.rotation.set(0.04, 1.2, 0.07);
      this.scene.add(b);
    }
    if (open) {
      // Ice floes out on the open water.
      const floes = new THREE.InstancedMesh(new Kit().use('ice', 0.12).add(rock(0.62, 2, 3, 0.35), 0xb5dcec, [0, 0, 0], [0, 0, 0], [1, 0.2, 1], 0.3).geometry(0), KIT_MATERIAL, 22);
      for (let i = 0; i < 22; i++) {
        const z = -0.4 - hash(i * 5.9) * 5;
        const k = 0.5 + hash(i * 1.9) * 0.9;
        floes.setMatrixAt(i, m.compose(new THREE.Vector3(-3 + hash(i * 7.3) * (level.width + 6), 0.03, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), i), new THREE.Vector3(k * 1.2, 1, k * 0.8)));
      }
      floes.frustumCulled = false;
      floes.receiveShadow = true;
      this.scene.add(floes);
    }
    for (const p of level.pads) if (p.opensTiles?.length) {
      const b = new Bridge(p);
      this.bridges.set(p.id, b);
      this.scene.add(b.group);
    }
    if (level.sled) {
      this.sled.add(this.sledLoad);
      this.scene.add(this.sled);
    }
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
    this.coalBin.add(coalBin());
    for (let i = 0; i < 8; i++) {
      const lump = lightShadow(new THREE.Mesh(this.geo.coal, KIT_MATERIAL));
      lump.castShadow = true;
      lump.position.set(((i % 3) - 1) * 0.17, 0.13 + Math.floor(i / 3) * 0.12, ((i % 2) - 0.5) * 0.2);
      lump.rotation.y = i * 1.3;
      this.coalLumps.push(lump);
      this.coalBin.add(lump);
    }
    this.coalBin.position.set(level.camp.x + COAL_PILE.x, 0, level.camp.y + COAL_PILE.y);
    this.coalBin.rotation.y = COAL_BIN_YAW;
    this.scene.add(this.coalBin);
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
    this.snow.snap(s.snow);
    this.puffs.clear();
    this.smoke.clear();
    this.prints.clear();
    this.hazards.clear();
    this.finale?.reset();
    this.aboard.clear();
    for (const f of this.folk.values()) f.mo.reset(), (f.thanks = 0);
    this.groundSnow = null;
    this.towed = s.sled?.attached === true;
    this.sparks.clear();
    for (const i of this.items) this.scene.remove(i.mesh);
    this.items = [];
    this.gains = [];
    this.rope.reset();
    this.loopFrame.reset();
    this.onSnap = null;
    this.clearStack();
    for (const r of RESOURCE_TYPES) for (let i = 0; i < (s.player.inventory[r] ?? 0); i++) this.pushStack(r, 1);
    for (const b of this.built.values()) this.drop(b.group);
    this.built.clear();
    for (const t of this.tents) this.drop(t.group);
    this.tents.length = 0;
    this.contact.reset();
    this.radius = s.camp.outerRadius;
    this.meals = s.camp.meals;
    this.winT = 0;
    this.ending.clear();
    this.started = false;
    this.ledger.reset();
  }

  /** The tile map only changes when snow or ice does. */
  private syncGround(s: SimSnapshot): void {
    const was = this.groundSnow;
    let changed = was === null || s.snow.some((d, i) => d > 0 !== (was[i] ?? 0) > 0);
    for (const i of s.hazards?.ice ?? []) {
      const at = Math.floor(i.position.y) * s.width + Math.floor(i.position.x);
      if ((i.stage === 'broken') === this.holes.has(at)) continue;
      if (i.stage === 'broken') this.holes.add(at);
      else this.holes.delete(at);
      changed = true;
    }
    if (!changed) return;
    this.groundSnow = s.snow;
    this.ground.setTiles(s.snow, this.holes);
  }

  private drop(o: THREE.Object3D): void {
    this.scene.remove(o);
    o.traverse((c) => {
      if (c instanceof THREE.Mesh) c.geometry.dispose();
    });
  }

  /** The hero as drawn: rounds off the sudden speed changes at snow edges, starts and stops. */
  private moveHero(x: number, z: number, dt: number): { readonly x: number; readonly z: number } {
    const h = this.heroAt;
    const party = this.ending.walks.get('hero');
    if (party) return Object.assign(h, { x: party.x, z: party.z, speed: party.speed });
    if (this.ending.won && this.steps.curr && this.riding(this.steps.curr)) {
      // The sled slides to a stop instead of freezing at the gate.
      const a = this.steps.curr.sled?.headingRad ?? 0;
      x += Math.cos(a) * this.ending.glide;
      z += Math.sin(a) * this.ending.glide;
    }
    if (!this.started || Math.hypot(x - h.x, z - h.z) > 1.2) {
      h.x = x;
      h.z = z;
      h.speed = h.vx = h.vz = 0;
    } else if (dt > 0) {
      const nx = ease(h.x, x, 26, dt);
      const nz = ease(h.z, z, 26, dt);
      h.vx = ease(h.vx, (nx - h.x) / dt, 20, dt);
      h.vz = ease(h.vz, (nz - h.z) / dt, 20, dt);
      h.speed = ease(h.speed, Math.hypot(nx - h.x, nz - h.z) / dt, 12, dt);
      h.x = nx;
      h.z = nz;
    }
    return h;
  }

  // ------------------------------------------------------------------ hero and carried goods

  private updateHero(s: SimSnapshot, x: number, z: number, dt: number, alpha: number, motion: boolean): void {
    const h = this.hero;
    h.root.position.set(x, 0, z);
    const p = s.player;
    const inSnow = (s.snow[Math.floor(z) * s.width + Math.floor(x)] ?? 0) > 0;
    let pose: Pose = 'idle';
    const riding = this.riding(s);
    h.root.position.y = riding ? RUN_SLED.deck : 0;
    const party = this.ending.walks.get('hero');
    if (s.phase === 'won') pose = this.partyPose(party);
    else if (p.collapsed) pose = 'down';
    else if (riding) pose = 'ride';
    else if (s.phase === 'failed') pose = this.slump(h);
    else {
      // Snow is about to give way in reach of the shovel, also while standing in front of it.
      if (this.stroke.target || (p.moving && inSnow)) this.digUntil = this.time + 0.3;
      pose = this.time < this.digUntil ? 'dig' : p.moving ? 'run' : 'idle';
    }
    const cold = pose === 'idle' ? this.warmed(s) : null;
    if (cold) pose = 'offer';
    h.act.t = this.time;
    h.pose = pose;
    this.swingShovel(s, x, z, dt, alpha);
    h.frost = s.phase === 'won' ? ease(h.frost, 0, 3, dt) : p.collapsed ? 1 : clamp01((35 - p.condition) / 35);
    if (s.phase === 'won') this.partyFace(h, party, dt);
    else if (cold) h.face(cold.x - x, cold.z - z, dt, 9);
    else if (!p.collapsed) h.face(p.facing.x, p.facing.y, dt);
    const speed = this.heroAt.speed;
    const towed = s.sled?.attached === true;
    const fresh = !inSnow && !p.collapsed && Math.hypot(x - s.camp.position.x, z - s.camp.position.y) > this.radius - 0.3;
    if (p.moving && !riding) this.prints.step(x, z, Math.atan2(p.facing.x, p.facing.y), fresh);
    h.roped = (s.rope?.trail.length ?? 0) >= 4;
    h.ropeHands.heave = this.rope.heave;
    h.update(pose === 'cheer' ? dt * (party?.rate ?? 1) : dt, speed, towed ? 0 : clamp01(this.stack.length / 8), motion);
    if (towed !== this.towed) {
      this.towed = towed;
      for (const it of this.stack) this.packRoot().add(it.mesh);
    }
    let y = 0;
    const rows = [0, 0, 0];
    this.stack.forEach((it, i) => {
      it.pop = Math.min(1, it.pop + dt * 5);
      it.mesh.scale.setScalar(Math.max(0.01, popOut(it.pop)) * 1.05);
      if (towed) {
        // Three neat rows on the sled bed.
        const c = i % 3;
        it.mesh.position.set(0, ease(it.mesh.position.y, 0.36 + rows[c]!, 18, dt), (c - 1) * 0.32 - 0.03);
        rows[c] = rows[c]! + STACK_STEP[it.r];
      } else {
        // The higher in the tower, the further it bends.
        const b = Math.min(1.6, y * y);
        it.mesh.position.set(h.sway.x * b, ease(it.mesh.position.y, y, 18, dt), h.sway.z * b);
      }
      it.mesh.rotation.y = (hash(i + 2) - 0.5) * 0.25;
      y += STACK_STEP[it.r];
    });
    // Snow sprays from the boots when a run is braked hard.
    this.skid = Math.max(0, this.skid - dt);
    if (h.braking > 1.9 && this.skid <= 0 && pose !== 'dig' && !riding && !this.opts.reducedParticles && motion) {
      this.skid = 0.5;
      this.puffs.burst(x + p.facing.x * 0.3, 0.04, z + p.facing.y * 0.3, { count: 5, color: 0xf2f8ff, speed: 1.3, up: 1.5, size: 0.1, life: 0.45, spread: 0.12 });
    }
    if (p.moving && !inSnow && !this.opts.reducedParticles && motion) {
      this.emit += dt;
      if (this.emit > 0.13) {
        this.emit = 0;
        this.puffs.burst(x, 0.03, z, { count: 1, color: 0xf2f8ff, speed: 0.5, up: 0.8, size: 0.09, life: 0.45, gravity: 1.5 });
      }
    }
  }

  /** Times the shovel stroke so the blade lands as the snow breaks, and throws a little snow aside. */
  private swingShovel(s: SimSnapshot, x: number, z: number, dt: number, alpha: number): void {
    const h = this.hero;
    const k = this.stroke;
    const t = k.target;
    if (t) {
      // Strike toward the square that is giving way.
      const f = s.player.facing;
      const dx = (t.tile % s.width) + 0.5 - x;
      const dz = Math.floor(t.tile / s.width) + 0.5 - z;
      h.aim = Math.max(-0.45, Math.min(0.45, Math.atan2(dx * f.y - dz * f.x, Math.max(0.6, dx * f.x + dz * f.y))));
    }
    const was = k.u;
    if (k.update(dt, s.tick, s.tick + alpha) && h.pose === 'dig') {
      h.jolt(1);
      if (!this.opts.reducedParticles) {
        const at = h.bladePoint(this.v);
        this.puffs.burst(at.x, 0.45, at.z, { count: 3, color: 0xffffff, speed: 1, up: 2.6, size: 0.08, life: 0.4, spread: 0.12 });
      }
    }
    h.stroke = k.u;
    if (h.pose === 'dig' && was < THROW_AT && k.u >= THROW_AT && !this.opts.reducedParticles) {
      const at = h.bladePoint(this.v);
      this.puffs.burst(at.x, at.y, at.z, { count: 4, color: 0xffffff, speed: 1.2, up: 2.2, size: 0.1, life: 0.5, spread: 0.1 });
    }
  }

  private pushStack(r: ResourceType, pop: number): void {
    const mesh = lightShadow(new THREE.Mesh(this.geo[r], KIT_MATERIAL));
    mesh.castShadow = true;
    mesh.position.y = this.stack.reduce((a, b) => a + STACK_STEP[b.r], 0) * (this.towed ? 0.34 : 1);
    this.packRoot().add(mesh);
    this.stack.push({ r, mesh, pop });
  }

  private packRoot(): THREE.Object3D {
    return this.towed ? this.sledLoad : this.hero.pack;
  }

  private clearStack(): void {
    for (const i of this.stack) i.mesh.removeFromParent();
    this.stack.length = 0;
  }

  private fly(r: ResourceType, from: THREE.Vector3, to: () => THREE.Vector3, delay: number, done?: () => void): void {
    const mesh = lightShadow(new THREE.Mesh(this.geo[r], KIT_MATERIAL));
    mesh.castShadow = true;
    mesh.visible = false;
    this.scene.add(mesh);
    this.items.push({ mesh, from, to, arc: 1.5, dur: 0.42, t: -delay, ...(done ? { done } : {}) });
  }

  private collect(r: ResourceType, amount: number, x: number, z: number): void {
    for (let i = 0; i < amount; i++) {
      const up = (this.stack.length + i) * 0.14;
      this.fly(r, new THREE.Vector3(x + (hash(i) - 0.5) * 0.4, 0.3, z + (hash(i + 5) - 0.5) * 0.4), () => (this.towed ? this.sled.localToWorld(new THREE.Vector3(0, 0.5, 0)) : this.hero.packPoint(up, new THREE.Vector3())), i * 0.07, () => {
        // Goods may already be handed in by the time the last one lands.
        const held = this.steps.curr?.player.inventory[r] ?? 0;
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

  /** A loop closed: the rope hauls in first, and the payoff waits until it is tight. */
  private closeLoop(s: SimSnapshot): void {
    this.onSnap?.();
    const particles = !this.opts.reducedParticles;
    const tiles = s.events.flatMap((e) => (e.type === 'SnowRoped' ? e.tiles : []));
    const wolves = s.events.flatMap((e) => (e.type === 'WolfCaught' ? [e.wolfId] : []));
    for (const t of tiles) this.roped.add(t.y * s.width + t.x);
    this.onSnap = () => {
      this.onSnap = null;
      if (tiles.length > 0) this.ripPayoff(tiles);
      if (ripSize(tiles.length) === 'huge') this.crewReact(s, 'cheer');
      for (const id of wolves) {
        this.wolfDown(s, id);
        const w = s.wolves?.find((q) => q.id === id);
        if (w && particles) this.confetti(w.position.x, 1.2, w.position.y, 18);
      }
      if (tiles.length === 0) this.shake = Math.max(this.shake, 0.22);
    };
    if (!this.steps.prev) return this.onSnap();
    const dir = this.rope.close(this.steps.prev, s, tiles, ripSize(tiles.length), wolves, !this.opts.reducedMotion);
    this.hero.ropeHands.aim(dir.x, dir.z, this.hero.root.rotation.y);
  }

  private wolfDown(s: SimSnapshot, id: string): void {
    const w = s.wolves?.find((q) => q.id === id);
    if (w && !this.opts.reducedParticles) this.puffs.burst(w.position.x, 0.2, w.position.y, { count: 16, color: 0xffffff, speed: 3, up: 2.6, size: 0.14, life: 0.7, spread: 0.4 });
  }

  /** Bigger loops shake harder, throw gold sparks and are shouted out by size. */
  private ripPayoff(tiles: readonly { readonly x: number; readonly y: number }[]): void {
    const size = ripSize(tiles.length);
    this.shake = Math.max(this.shake, size === 'huge' ? 0.55 : size === 'big' ? 0.4 : 0.22);
    if (size === 'small') return;
    const x = tiles.reduce((a, t) => a + t.x + 0.5, 0) / tiles.length;
    const z = tiles.reduce((a, t) => a + t.y + 0.5, 0) / tiles.length;
    this.punch = size === 'huge' ? 1 : 0.55;
    this.gains.push({ x, y: 1.6, z, text: `${pt(size === 'huge' ? 'world.ripHuge' : 'world.ripBig')} \u00d7${tiles.length}`, r: null, t: -0.04, rip: size });
    if (this.opts.reducedParticles) return;
    this.sparks.burst(x, 0.6, z, { count: size === 'huge' ? 60 : 26, color: 0xffd23f, speed: size === 'huge' ? 6 : 4.2, up: 6, size: 0.075, life: 1, gravity: 8, spread: 1 });
    if (size === 'huge') this.confetti(x, 1.2, z, 40);
  }

  private confetti(x: number, y: number, z: number, n: number): void {
    if (this.opts.reducedParticles) return;
    for (const c of [0xffc247, 0xff6a5c, 0x5fe0b4, 0x7fb8ff]) this.sparks.burst(x, y, z, { count: Math.ceil(n / 4), color: c, speed: 2.8, up: 5, size: 0.06, life: 1.1, gravity: 7 });
  }

  // ------------------------------------------------------------------ endings

  /** The escape: the hero drives the sled with everyone on it, also while they celebrate at the gate. */
  private riding(s: SimSnapshot): boolean {
    return s.finale?.kind === 'sled' && s.sled?.attached === true && (s.finale.active || s.phase === 'won');
  }

  /** Everybody gathers at the fire once the level is won; whoever cannot get there cheers on the spot. */
  private updateEnding(s: SimSnapshot, dt: number, motion: boolean): void {
    const e = this.ending;
    const drained = s.phase === 'failed' && !this.opts.highContrast;
    if (drained !== this.drained) {
      this.drained = drained;
      this.canvas.style.transition = motion ? `filter ${drained ? 0.7 : 0.15}s ease-out` : '';
      this.canvas.style.filter = drained ? 'saturate(.22) brightness(.82)' : '';
    }
    if (s.phase !== 'won') {
      if (e.won || (e.lost > 0 && s.phase !== 'failed')) e.clear();
      return;
    }
    if (!e.won) {
      const spot = this.winSpot();
      e.begin(spot.x, spot.y);
      if (motion && !this.riding(s)) this.callTogether(s);
      else if (motion && !this.opts.reducedParticles) {
        const h = this.hero.root.position;
        this.puffs.burst(h.x, 0.15, h.z, { count: 26, color: 0xffffff, speed: 3.6, up: 3.2, size: 0.15, life: 0.8, spread: 0.6 });
      }
    }
    e.step(dt, VIEW_YAW, motion, !this.opts.reducedParticles);
  }

  private callTogether(s: SimSnapshot): void {
    const { camp } = this.level;
    const clear = (x: number, z: number): boolean => this.level.collision[Math.floor(z)]?.[Math.floor(x)] === '.' && (s.snow[Math.floor(z) * s.width + Math.floor(x)] ?? 0) === 0;
    const near = (x: number, z: number, o: { readonly x: number; readonly z: number }, r: number): boolean => Math.hypot(o.x - x, o.z - z) < r;
    const free = (x: number, z: number): boolean =>
      clear(x, z) && !this.tents.some((t) => near(x, z, t.group.position, 1.25)) && !near(x, z, this.coalBin.position, 0.8) && !(s.sled && near(x, z, this.sled.position, 1)) &&
      !s.camp.pads.some((p) => p.state === 'built' && p.building !== 'furnace' && near(x, z, { x: p.position.x, z: p.position.y }, 1.3));
    const who = ['hero'];
    const from = [{ x: this.hero.root.position.x, z: this.hero.root.position.z }];
    for (const sv of s.survivors) {
      const f = this.folk.get(sv.id);
      if (!f || !this.saved(sv)) continue;
      who.push(sv.id);
      from.push({ x: f.fig.root.position.x, z: f.fig.root.position.z });
    }
    const spots = partySpots(who.length, camp.x, camp.y, VIEW_YAW, free);
    shareSpots(from, spots).forEach((j, i) => {
      const w = new Walk(from[i]!, j >= 0 ? spots[j]! : from[i]!, camp.x, camp.y, i + 1);
      const at = { x: 0, z: 0 };
      let ok = true;
      for (let k = 0.1; k < 1; k += 0.1) {
        w.at(k, at);
        ok &&= clear(at.x, at.z);
      }
      this.ending.walks.set(who[i]!, ok ? w : new Walk(from[i]!, from[i]!, camp.x, camp.y, i + 1));
    });
  }

  private saved(sv: SurvivorSnapshot): boolean {
    return sv.status !== 'hidden' && sv.status !== 'stranded' && sv.freeze?.frozen !== true;
  }

  /** The run is lost: down onto the snow, legs out. */
  private slump(f: Figure): Pose {
    f.root.position.y = -0.2 * this.ending.lost;
    return 'sit';
  }

  private partyPose(w: Walk | undefined): Pose {
    if (!w) return 'cheer';
    if (w.there < 0) return w.speed > 0.2 ? 'run' : 'idle';
    return w.there < 0.05 + hash(w.seed) * 0.3 ? 'idle' : 'cheer';
  }

  private partyFace(f: Figure, w: Walk | undefined, dt: number): void {
    if (w && w.there < 0 && w.speed > 0.2) return f.face(w.vx, w.vz, dt, 16);
    // Toward the viewer, each a little their own way.
    const a = VIEW_YAW + (hash((w?.seed ?? 0) + 3) - 0.5) * 0.9;
    f.face(Math.sin(a), Math.cos(a), dt, 11);
  }

  /** Where the level is won: the gate after an escape, the fire otherwise. */
  private winSpot(): { readonly x: number; readonly y: number } {
    const f = this.level.finale;
    if (f?.kind === 'sled') return f.exit;
    // A little to the viewer's side of the fire, where everyone gathers.
    return { x: this.level.camp.x + Math.sin(VIEW_YAW) * 0.9, y: this.level.camp.y + Math.cos(VIEW_YAW) * 0.9 };
  }

  private updateFinale(s: SimSnapshot, x: number, z: number, dt: number, real: number, motion: boolean): void {
    if (!this.finale) return;
    if (this.riding(s)) this.seatCrew(s, dt);
    const particles = !this.opts.reducedParticles;
    this.finale.update(s, x, z, s.sled?.headingRad ?? 0, dt, real, motion, particles ? this.puffs : null, particles ? this.smoke : null);
    const f = s.finale;
    if (f?.kind === 'sled' && f.active && f.front !== null && motion) this.shake = Math.max(this.shake, 0.3 * clamp01(1 - (f.front - z) / 7));
    // Models for the people and wolves still to come are built during the countdown, one a frame.
    if (s.weather.stage !== 'forecast' || !this.level.finale) return;
    const def = this.level.finale;
    if (def.kind === 'wolves') {
      const id = def.packs.flatMap((n, p) => Array.from({ length: n }, (_, i) => `raider-${p + 1}-${i + 1}`)).find((q) => !this.wolves.has(q));
      if (id) this.wolfFor(id).root.visible = false;
    } else {
      const i = def.people.findIndex((_, n) => !this.folk.has(`finale-${n + 1}`));
      if (i >= 0) this.personFor(`finale-${i + 1}`, s.survivors.length + i).fig.root.visible = false;
    }
  }

  /** People sit in pairs behind the hero; whoever is picked up hops on in an arc. */
  private seatCrew(s: SimSnapshot, dt: number): void {
    this.sled.updateMatrixWorld();
    let n = 0;
    for (const sv of s.survivors) {
      if (sv.status !== 'worker' && sv.status !== 'resting') continue;
      const f = this.folk.get(sv.id);
      const [side, along] = seatOf(n++);
      if (!f) continue;
      const root = f.fig.root;
      let a = this.aboard.get(sv.id);
      if (!a) {
        const from = this.level.finale?.kind === 'sled' ? this.level.finale.people[Number(sv.id.replace('finale-', '')) - 1] : undefined;
        this.aboard.set(sv.id, (a = isParty(sv) && from ? { k: 0, x: from.x, z: from.y } : { k: 1, x: 0, z: 0 }));
      }
      a.k = Math.min(1, a.k + dt * 2.6);
      const at = this.sled.localToWorld(this.v.set(side, 0, along));
      root.position.set(a.x + (at.x - a.x) * a.k, a.k * RUN_SLED.sit + Math.sin(a.k * Math.PI) * 0.9, a.z + (at.z - a.z) * a.k);
      root.rotation.y = this.sled.rotation.y + (a.k < 1 ? 0 : side * 1.2);
      f.fig.frost = 0;
    }
  }

  private personFor(id: string, i: number): Person {
    let f = this.folk.get(id);
    if (!f) {
      f = { fig: new Figure(SURVIVOR_OUTFITS[i % SURVIVOR_OUTFITS.length]!, false), ice: null, mo: new PersonMotion(this.folk.size + 1), thanks: 0 };
      f.fig.root.scale.setScalar(1.02);
      this.folk.set(id, f);
      this.scene.add(f.fig.root);
    }
    return f;
  }

  private wolfFor(id: string): Wolf {
    let v = this.wolves.get(id);
    if (!v) {
      this.wolves.set(id, (v = new Wolf()));
      this.scene.add(v.root);
    }
    return v;
  }

  // ------------------------------------------------------------------ survivors

  private updateFolk(s: SimSnapshot, alpha: number, dt: number, motion: boolean): void {
    this.workT += dt;
    const spark = this.workT > 0.35 && !this.opts.reducedParticles;
    if (spark) this.workT = 0;
    this.coalBin.visible = s.camp.buildings.furnace > 0;
    this.coalLumps.forEach((m, i) => (m.visible = i < (s.camp.storage.coal ?? 0)));
    if (s.camp.meals > this.meals) {
      const cook = s.survivors.find((v) => v.role === 'cook' && v.status === 'worker');
      const at = cook?.work?.focus ?? s.camp.position;
      this.gains.push({ x: at.x, y: 1.1, z: at.y, text: pt('workers.meal'), r: 'food', t: 0 });
    }
    this.meals = s.camp.meals;
    this.collars.begin();
    const riding = this.riding(s);
    const hx = this.heroAt.x;
    const hz = this.heroAt.z;
    s.survivors.forEach((sv, i) => {
      const shown = sv.status !== 'hidden' || this.calling(s, sv);
      const f = this.personFor(sv.id, i);
      const { fig, mo } = f;
      fig.root.visible = shown;
      const ringId = this.folkRings.get(sv.id) ?? new ProgressRing(0.62, 0xffb020);
      if (!this.folkRings.has(sv.id)) {
        this.folkRings.set(sv.id, ringId);
        this.scene.add(ringId.mesh);
      }
      const was = this.steps.prev?.survivors[i]?.position;
      const crew = sv.status === 'worker' || sv.status === 'resting';
      const seated = riding && crew;
      const ice = sv.freeze?.frozen === true;
      const camp = this.level.camp;
      const p = this.person;
      p.dt = dt;
      p.status = sv.status;
      p.x = this.steps.at(was?.x, sv.position.x, alpha);
      p.z = this.steps.at(was?.y, sv.position.y, alpha);
      // Buried people are held by the snow on their own tile; walkers wade through whatever they cross.
      const still = sv.status === 'hidden';
      p.snowTop = HEIGHT[s.snow[Math.floor(still ? p.z : mo.z) * s.width + Math.floor(still ? p.x : mo.x)] ?? 0] ?? 0;
      p.heroX = hx;
      p.heroZ = hz;
      p.shown = shown;
      p.frozen = ice;
      p.riding = seated;
      p.motion = motion;
      if (sv.status === 'resting' && !mo.rest && !seated) mo.rest = this.placeByFire(s, sv.id, p.x, p.z);
      mo.step(p);
      // Nobody stands inside anybody else.
      const loose = sv.status === 'following' || sv.status === 'resting' || sv.status === 'separated' || (sv.status === 'stranded' && !ice);
      if (loose) for (const o of this.folk.values()) if (o !== f && o.fig.root.visible) mo.push(mo.x - o.mo.x, mo.z - o.mo.z, undefined, dt);
      ringId.set(mo.x, mo.z, sv.status === 'warming' ? sv.progress : null);
      if (!shown) return;
      // At the party the view walks them to their place by the fire.
      const party = this.ending.walks.get(sv.id);
      const x = party?.x ?? mo.x;
      const z = party?.z ?? mo.z;
      const speed = party?.speed ?? mo.speed;
      fig.root.position.set(x, mo.y, z);
      if (mo.line !== null) this.collars.add(x, z, mo.line, mo.strain);
      this.personCue(f);
      let pose: Pose = 'idle';
      let working = false;
      const act = mo.acting;
      fig.act.t = mo.clock;
      fig.act.k = mo.near;
      const cheers = s.phase === 'won' && this.saved(sv);
      if (cheers) pose = this.partyPose(party);
      else if (sv.status === 'collapsed') pose = 'down';
      else if (seated) pose = act === 'cheer' ? 'huzzah' : 'sit';
      else if (s.phase === 'failed' && this.saved(sv)) pose = this.slump(fig);
      else if (act === 'scramble' || act === 'thanks') {
        pose = act;
        fig.act.t = mo.t;
      } else if (sv.status === 'hidden') pose = 'buried';
      else if (sv.status === 'stranded' || sv.status === 'separated') pose = 'help';
      else if (mo.running) pose = 'run';
      else if (act && !sv.work?.carrying) pose = act;
      else if (sv.work && sv.role && !sv.work.idle && sv.work.atSpot) {
        pose = sv.role === 'stoker' ? (sv.work.carrying ? 'idle' : 'dig') : sv.role === 'cook' ? 'stir' : sv.role === 'builder' ? 'work' : 'idle';
        working = pose === 'stir' || pose === 'work';
      } else if (sv.work?.idle && sv.work.idle !== 'noJob' && sv.work.idle !== 'furnaceFull') pose = 'idle';
      else if (sv.status === 'warming') {
        pose = 'hug';
        fig.act.k = sv.progress;
      } else if (crew) pose = 'warm';
      if (ice) pose = 'idle';
      this.setIce(f, ice ? 1 - (sv.status === 'warming' ? sv.progress : 0) : 0, x, fig.root.position.y, z);
      fig.pose = pose;
      const cold = cheers ? 0 : sv.status === 'hidden' || sv.status === 'stranded' ? (sv.freeze ? 1 - sv.freeze.left * 0.75 : 1) : sv.status === 'warming' ? 1 - sv.progress : sv.status === 'collapsed' ? 1 : 0;
      fig.frost = ease(fig.frost, cold, 6, dt);
      const nearHero = mo.near > 0.05 || sv.status === 'warming' || sv.status === 'following';
      if (cheers) this.partyFace(fig, party, dt);
      else if (pose === 'greet') fig.face(this.newcomer.x - x, this.newcomer.z - z, dt, 10);
      else if (pose === 'run') fig.face(mo.headX, mo.headZ, dt);
      else if (sv.work && sv.role) fig.face(sv.work.focus.x - x, sv.work.focus.y - z + 0.01, dt, 9);
      else if (crew) fig.face(camp.x - x, camp.y - z + 0.01, dt, 7);
      else {
        // Toward the hero, though people calling for help never turn their face right away from the camera.
        const a = !nearHero ? VIEW_YAW : turnToward(hx - x, hz - z, VIEW_YAW, sv.status === 'hidden' || sv.status === 'stranded' ? 1.3 : Math.PI);
        fig.face(Math.sin(a), Math.cos(a), dt, 7);
      }
      const looks = (crew ? mo.glance > 0 : sv.status === 'following') && !seated && pose !== 'run';
      fig.look = looks ? Math.max(-1.1, Math.min(1.1, wrap(Math.atan2(hx - x, hz - z) - fig.root.rotation.y))) : 0;
      if (!cheers) fig.root.rotation.y += mo.twist;
      fig.setJob(sv.status === 'worker' && !seated ? sv.role : null);
      this.setHeld(fig.hands, sv.role === 'stoker' && !cheers ? (sv.work?.carrying ?? null) : null);
      this.setHeld(fig.pack, sv.role === 'gatherer' ? (sv.work?.carrying ?? null) : null);
      fig.update(ice ? 0 : dt * (pose === 'cheer' ? (party?.rate ?? 0.85 + hash(i * 5.3) * 0.4) : 1), speed, 0, motion);
      if (working && spark && sv.work) {
        const at = sv.work.focus;
        if (pose === 'stir') this.smoke.burst(at.x, 0.6, at.y, { count: 1, color: 0xf2f6fb, speed: 0.15, up: 0.9, size: 0.09, life: 1.1, gravity: -0.2, drag: 0.6, grow: 0.14 });
        else this.puffs.burst(x + (at.x - x) * 0.45, 0.5, z + (at.y - z) * 0.45, { count: 3, color: 0xf0c58a, speed: 1.3, up: 2, size: 0.045, life: 0.45, spread: 0.08 });
      }
    });
    this.collars.end();
    // A retry can take back people who only turn up in the ending.
    for (const [id, f] of this.folk) if (!s.survivors.some((v) => v.id === id)) {
      f.fig.root.visible = false;
      this.folkRings.get(id)?.set(0, 0, null);
    }
    // One tent per person brought home, so the camp visibly grows.
    const home = s.survivors.filter((v) => v.status === 'resting' || v.status === 'worker').length;
    const spots = this.tentSpots;
    while (this.tents.length < Math.min(home, spots.length)) {
      const i = this.tents.length;
      const g = tent(i);
      const [ox, oz] = spots[i]!;
      g.position.set(this.level.camp.x + ox, 0, this.level.camp.y + oz);
      g.rotation.y = tentYaw(ox, 0);
      g.scale.setScalar(0.01);
      this.scene.add(g);
      this.tents.push({ group: g, t: this.started ? -0.5 : 1, finished: false });
    }
    for (const t of this.tents) {
      t.t = Math.min(1, t.t + dt * 2);
      t.group.scale.setScalar(Math.max(0.01, popOut(t.t)) * 1.1);
    }
  }

  /** Where the last person walked into camp, for the others to wave at. */
  private readonly newcomer = { x: 0, z: 0 };

  /** The person the hero is warming, as drawn. */
  private warmed(s: SimSnapshot): PersonMotion | null {
    for (const sv of s.survivors) if (sv.status === 'warming') return this.folk.get(sv.id)?.mo ?? null;
    return null;
  }

  /** People at camp, and those on the way there, answer good news one after the other. */
  private crewReact(s: SimSnapshot, beat: 'greet' | 'cheer', about?: string): void {
    const who = about ? s.survivors.find((q) => q.id === about) : undefined;
    if (who) {
      this.newcomer.x = who.position.x;
      this.newcomer.z = who.position.y;
    }
    let n = 0;
    for (const sv of s.survivors) {
      if (sv.id === about || (sv.status !== 'worker' && sv.status !== 'resting' && (beat === 'greet' || sv.status !== 'following'))) continue;
      this.folk.get(sv.id)?.mo.start(beat, 0.1 + n++ * 0.16);
    }
  }

  /** Room at the fire for someone who just came in, clear of buildings and of the others. */
  private placeByFire(s: SimSnapshot, id: string, x: number, z: number): { x: number; z: number } {
    const taken: { x: number; z: number }[] = [];
    for (const [k, o] of this.folk) if (k !== id) taken.push(o.mo.rest ?? o.mo);
    for (const p of s.camp.pads) if (p.state === 'built' || p.state === 'building') for (const k of [-0.7, 0, 0.7]) taken.push({ x: p.position.x + k, z: p.position.y });
    return fireSpot(this.level.camp.x, this.level.camp.y, x, z, VIEW_YAW, taken, { x: 0, z: 0 });
  }

  /** Snow thrown about, and the thanks, at the moments PersonMotion names. */
  private personCue(f: Person): void {
    const { cue, x, z, line } = f.mo;
    if (!cue) return;
    if (cue === 'thanks') f.thanks = THANKS_SEC;
    if (this.opts.reducedParticles) return;
    if (cue === 'emerge') this.puffs.burst(x, line ?? 0.5, z, { count: 14, color: 0xffffff, speed: 2, up: 3.6, size: 0.13, life: 0.7, spread: 0.25 });
    else if (cue === 'slip') this.puffs.burst(x, line ?? 0.5, z, { count: 4, color: 0xffffff, speed: 1.3, up: 1.5, size: 0.08, life: 0.45, spread: 0.32 });
    else if (cue === 'land') this.puffs.burst(x, 0.05, z, { count: 8, color: 0xffffff, speed: 2, up: 1.6, size: 0.1, life: 0.5, spread: 0.25 });
    else if (cue === 'shake') this.puffs.burst(x, 0.9, z, { count: 14, color: 0xffffff, speed: 2.6, up: 1.4, size: 0.07, life: 0.55, spread: 0.2 });
  }

  /** A block of ice round someone who froze; it shrinks as they are warmed and shatters when they are free. */
  private setIce(f: Person, left: number, x: number, y: number, z: number): void {
    if (left <= 0) {
      if (!f.ice) return;
      this.scene.remove(f.ice);
      f.ice = null;
      if (!this.opts.reducedParticles) this.puffs.burst(x, y + 0.6, z, { count: 18, color: 0xa8e2ff, speed: 2.4, up: 3.2, size: 0.11, life: 0.7, spread: 0.4 });
      return;
    }
    if (!f.ice) {
      f.ice = new THREE.Mesh(this.iceGeo, this.iceMat);
      f.ice.rotation.y = 0.5;
      this.scene.add(f.ice);
    }
    const k = 0.55 + left * 0.45;
    f.ice.position.set(x, y + 0.72 * k, z);
    f.ice.scale.set(1, k, 1);
  }

  /** Show one unit in someone's arms or on their back. */
  private setHeld(at: THREE.Group, r: ResourceType | null): void {
    const now = (at.userData.held as ResourceType | undefined) ?? null;
    if (now === r) return;
    at.userData.held = r ?? undefined;
    at.clear();
    if (!r) return;
    const mesh = lightShadow(new THREE.Mesh(this.geo[r], KIT_MATERIAL));
    mesh.castShadow = true;
    mesh.scale.setScalar(1.25);
    at.add(mesh);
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

  private updateWolves(s: SimSnapshot, alpha: number, dt: number, motion: boolean): void {
    for (const w of s.wolves ?? []) {
      const v = this.wolfFor(w.id);
      const was = this.steps.prev?.wolves?.find((q) => q.id === w.id);
      // Still on its feet until the closing loop gets there.
      v.update(this.rope.holds(w.id) ? { ...w, mode: 'crouch' } : w, this.steps.at(was?.position.x, w.position.x, alpha), this.steps.at(was?.position.y, w.position.y, alpha), dt, motion);
    }
    for (const [id, v] of this.wolves) v.root.visible = s.wolves?.some((w) => w.id === id) ?? false;
  }

  // ------------------------------------------------------------------ camp

  private updateCamp(s: SimSnapshot, dt: number, motion: boolean): void {
    const c = s.camp;
    this.radius = ease(this.radius, c.outerRadius, 2.6, dt);
    const lit = c.buildings.furnace === 0 || c.fuel > 0;
    const fuel = c.buildings.furnace === 0 ? 0.7 : c.maxFuel > 0 ? clamp01(c.fuel / c.maxFuel) : 0;
    const heat = lit ? 0.6 + fuel * 0.4 : 0;
    this.warmth.length = 0;
    this.warmth.push({ x: c.position.x, z: c.position.y, radius: this.radius, heat });
    const flick = motion ? 1 + Math.sin(this.time * 11) * 0.05 + Math.sin(this.time * 17.3) * 0.04 : 1;
    // The flicker is applied to the eased level, never fed back into it: while the world holds still the
    // flicker is constant, and feeding it back would brighten the fire every frame until all is white.
    this.fireLevel = ease(this.fireLevel, heat * (c.buildings.furnace > 0 ? 30 : 13) * (1 + this.storm * 0.7), 5, dt);
    this.gust = Math.max(0, this.gust - dt * 0.7);
    const flare = 1 + this.ending.flare;
    this.fireLight.intensity = this.fireLevel * flick * (1 - this.gust * 0.75) * flare;
    const fpad = c.pads.find((p) => p.building === 'furnace' && p.level === 1);
    const pitGone = c.buildings.furnace > 0 || fpad?.state === 'building';
    this.pit.visible = !pitGone;
    this.fire.update(dt, pitGone ? 0 : 0.95 * flare, motion);
    this.fireHalo.set(c.position.x, pitGone ? 1.1 : 0.55, c.position.y + 0.3, heat * (pitGone ? 1 : 0.8) * flick * flare);
    this.mouthHalo.set(c.position.x + Math.sin(VIEW_YAW) * 0.85, 0.72, c.position.y + Math.cos(VIEW_YAW) * 0.85, pitGone && c.buildings.furnace > 0 ? heat * flick * flare : 0);

    for (const p of c.pads) {
      const v = this.pads.get(p.id);
      if (!v) continue;
      const later = this.waiting(s, p);
      const active = p.state === 'affordable' || p.state === 'confirming';
      v.mark.visible = p.state !== 'built' && p.state !== 'building' && !later;
      const mat = v.mark.material as THREE.MeshBasicMaterial;
      mat.color.setHex(p.state === 'locked' ? 0x7d93b5 : active ? 0x3ddc84 : 0xffffff);
      mat.opacity = p.state === 'locked' ? 0.5 : 1;
      v.mark.scale.setScalar(active && motion ? 1 + Math.sin(this.time * 6) * 0.05 : 1);
      v.ring.set(p.position.x, p.position.y, p.state === 'confirming' ? p.progress : null);

      const bridge = this.bridges.get(p.id);
      if (bridge) {
        bridge.update(p.state === 'built' ? 1 : p.state === 'building' ? p.progress * 0.9 : 0, this.started ? dt : 10, motion);
        continue;
      }
      if (p.state !== 'building' && p.state !== 'built') continue;
      let b = this.built.get(p.id);
      if (!b) {
        const g = building(p.building, p.level);
        g.position.set(p.position.x, 0, p.position.y);
        // Small huts face the fire; the furnace door faces the player.
        g.rotation.y = p.building === 'furnace' ? VIEW_YAW : buildingYaw(p.position.x, c.position.x);
        g.userData.scale = g.scale.x;
        this.scene.add(g);
        if (p.building === 'signalTower') this.addBeam(p.position.x, p.position.y);
        b = { group: g, t: p.state === 'built' && !this.started ? 1 : 0, finished: false };
        this.built.set(p.id, b);
        // An upgraded furnace replaces the previous one.
        for (const q of c.pads) if (q.id !== p.id && q.building === p.building && q.level < p.level && Math.hypot(q.position.x - p.position.x, q.position.y - p.position.y) < 1) {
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
    const bump = this.contact.update(s, this.modelOf, this.heroAt, VIEW_YAW, VIEW_PITCH, dt, motion);
    if (bump && bump.height > 0 && !this.opts.reducedParticles) {
      // Snow shaken off the edge of the roof, on the side that was hit.
      this.puffs.burst(bump.x - bump.dx * 0.7, bump.height * 0.75, bump.z - bump.dz * 0.7, { count: 9, color: 0xffffff, speed: 0.9, up: 0.5, size: 0.11, life: 0.75, spread: 0.45 });
    }
    if (c.buildings.furnace > 0 && c.fuel > 0 && !this.opts.reducedParticles) {
      this.smokeT += dt;
      if (this.smokeT > 0.22 / (1 + this.ending.flare * 5)) {
        this.smokeT = 0;
        this.smoke.burst(c.position.x + 0.1, 2.7, c.position.y - 0.12, { count: 1, color: 0xb9c4d6, speed: 0.3, up: 1.6, size: 0.15, life: 2.1, gravity: -0.35, drag: 0.7, grow: 0.2 });
        this.sparks.burst(c.position.x + 0.1, 2.7, c.position.y - 0.1, { count: 1, color: 0xffa63a, speed: 0.6, up: 2.2, size: 0.04, life: 0.9, gravity: 0.6 });
      }
    }
  }
  private smokeT = 0;
  /** The drawn model of a footprint. */
  private readonly modelOf = (id: string): THREE.Group | undefined => (id.startsWith('tent-') ? this.tents[Number(id.slice(5))]?.group : this.built.get(id)?.group);

  /** An upgrade that shares its spot with a building still to be built stays out of sight until it can be used. */
  private waiting(s: SimSnapshot, p: PadSnapshot): boolean {
    return s.camp.pads.some((q) => (q.state !== 'built' || p.state === 'locked') && q.level < p.level && q.building === p.building && q.position.x === p.position.x && q.position.y === p.position.y);
  }
  private readonly warmth: Warmth[] = [];

  /** Sweeping light of the signal tower. */
  private addBeam(x: number, z: number): void {
    const g = new THREE.ConeGeometry(0.75, 5, 14, 1, true);
    g.translate(0, -2.5, 0);
    g.rotateZ(Math.PI / 2 + 0.16);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    m.position.set(x, BEACON_HEIGHT, z);
    this.beams.push(m);
    this.scene.add(m);
  }

  // ------------------------------------------------------------------ sled, heaters, hazards

  private updateGear(s: SimSnapshot, x: number, z: number, dt: number, motion: boolean): void {
    const sl = s.sled;
    if (sl) {
      const g = this.sled;
      if (sl.attached) {
        const hx = Math.cos(sl.headingRad);
        const hz = Math.sin(sl.headingRad);
        const run = this.riding(s);
        const back = run ? RUN_SLED.back : SLED_BEHIND;
        if (run) g.scale.set(...RUN_SLED.scale);
        else g.scale.setScalar(1);
        this.sledLoad.visible = !run;
        // Left standing while its owner goes to celebrate.
        const parked = this.ending.won && !run;
        const jump = !parked && g.position.distanceToSquared(this.v.set(x, 0, z)) > 9;
        const k = jump ? 1e5 : 14;
        if (!parked) g.position.set(ease(g.position.x, x - hx * back, k, dt), s.player.moving && motion ? Math.abs(Math.sin(this.time * 13)) * 0.02 : 0, ease(g.position.z, z - hz * back, k, dt));
        if (!parked) g.rotation.y = Math.atan2(x - g.position.x, z - g.position.z);
      } else {
        g.scale.setScalar(1);
        this.sledLoad.visible = true;
        g.position.set(sl.position.x, sl.available && motion ? Math.abs(Math.sin(this.time * 3)) * 0.05 : 0, sl.position.y);
        g.rotation.y = 0.7;
      }
    }
    const heat = (id: string, small: boolean, px: number, pz: number, y: number, radius: number, on: boolean): THREE.Group => {
      let h = this.heaters.get(id);
      if (!h) {
        h = { group: heaterModel(small), halo: new Halo(this.haloTex, 0xff9a45, small ? 2.2 : 3, 0.6), heat: on ? 1 : 0 };
        this.heaters.set(id, h);
        this.scene.add(h.group, h.halo.sprite);
      }
      h.heat = ease(h.heat, on ? 1 : 0, 3, dt);
      h.group.position.set(px, y, pz);
      const glow = h.group.getObjectByName('glow');
      if (glow) glow.visible = on;
      h.halo.set(px, y + 0.75, pz + 0.2, h.heat * (motion ? 1 + Math.sin(this.time * 9 + px) * 0.06 : 1));
      if (h.heat > 0.03) this.warmth.push({ x: px, z: pz, radius: radius * h.heat, heat: 0.75 * h.heat });
      if (on && !this.opts.reducedParticles && hash(Math.floor(this.time * 8) + px) > 0.8) this.sparks.burst(px, y + 0.9, pz, { count: 1, color: 0xffb03a, speed: 0.4, up: 1.8, size: 0.035, life: 0.8, gravity: 0.5 });
      return h.group;
    };
    for (const h of s.heaters ?? []) heat(h.id, false, h.position.x, h.position.y, 0, h.outerRadius, h.lit);
    for (const h of s.portableHeaters ?? []) {
      const held = h.status === 'carried';
      const side = this.hero.root.rotation.y + Math.PI * 0.62;
      const bob = h.status === 'available' && motion ? Math.abs(Math.sin(this.time * 3)) * 0.12 : 0;
      const g = heat(h.id, true, held ? x + Math.sin(side) * 0.55 : h.position.x, held ? z + Math.cos(side) * 0.55 : h.position.y, held ? 0.38 : bob, h.outerRadius, h.status === 'placed');
      g.visible = h.status !== 'locked';
      g.scale.setScalar(held ? 0.62 : 0.78);
    }
    this.ground.setWarmth(this.warmth, motion ? this.time : 0);
    for (const b of this.beams) b.rotation.y = motion ? this.time * 0.9 : 0.4;
    for (const p of this.hazards.update(s.hazards, dt, motion)) this.puffs.burst(p.x, 0.3, p.z, { count: 7, color: 0xffffff, speed: 2.6, up: 3, size: 0.16, life: 0.7, spread: 0.3 });

    // Soft contact shadows keep everyone planted even when real shadows are switched off.
    let n = 0;
    const blob = (bx: number, bz: number, r: number): void => {
      if (n >= BLOBS) return;
      this.blobM.makeScale(r, 1, r).setPosition(bx, 0.016, bz);
      this.blobs.setMatrixAt(n++, this.blobM);
    };
    blob(x, z, 0.5);
    if (sl) blob(this.sled.position.x, this.sled.position.z, 0.75);
    for (const w of this.wolves.values()) if (w.root.visible) blob(w.root.position.x, w.root.position.z, 0.6);
    for (const f of this.folk.values()) if (f.fig.root.visible && f.fig.root.position.y < 0.2) blob(f.fig.root.position.x, f.fig.root.position.z, 0.45);
    this.blobs.count = n;
    this.blobs.instanceMatrix.needsUpdate = true;
  }
  private readonly blobM = new THREE.Matrix4();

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
          const m = lightShadow(new THREE.Mesh(this.geo[r.resource], KIT_MATERIAL));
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

  private updateRope(s: SimSnapshot, dt: number, motion: boolean): void {
    if (!this.level.rope) return;
    const show = !s.player.collapsed && s.phase !== 'won' && !this.riding(s);
    this.rope.update(s, this.hero.ropeHands.grip(this.grip), this.heroAt.speed, show, dt, motion, this.tear, () => this.onSnap?.());
  }
  /** Snow bursts up where the rope passes. */
  private readonly tear = (x: number, z: number): void => {
    if (!this.opts.reducedParticles) this.puffs.burst(x, 0.5, z, { count: 6, color: 0xffffff, speed: 2.6, up: 4.4, size: 0.15, life: 0.8, spread: 0.5 });
  };

  private updateWeather(s: SimSnapshot, dt: number, motion: boolean): void {
    const w = s.weather;
    const f = s.finale;
    // Endings other than the storm: dusk for the wolves, the storm closing in on the search, powder in the air for the escape.
    const ending = !f ? 0 : f.kind === 'wolves' ? 0.62 : f.kind === 'sled' ? 0.45 : 0.2 + 0.75 * (1 - (f.secondsLeft ?? 0) / Math.max(1, f.seconds ?? 1));
    const target = w.stage === 'blizzard' ? 1 : w.stage === 'finale' ? ending : w.stage === 'forecast' ? 0.35 : 0;
    this.storm = ease(this.storm, target, s.phase === 'won' ? 2.4 : 0.9, dt);
    const k = this.storm;
    this.bg.setHex(this.look.calm).lerp(this.tmp.setHex(this.look.storm), k);
    this.fog.color.copy(this.bg);
    this.sun.intensity = 2.75 - k * 2.15;
    this.sun.color.setHex(0xffedd2).lerp(this.tmp.setHex(0x9fbdf0), k);
    this.sky.intensity = 1.5 - k * 0.72;
    const warm = this.ending.warm;
    this.sun.color.lerp(this.tmp.setHex(0xffb765), warm * 0.6);
    this.sky.color.setHex(0xd9ecff).lerp(this.tmp.setHex(0xffdcb8), warm * 0.5);
    const cold = s.phase === 'won' ? 0 : clamp01((45 - s.player.condition) / 45);
    (this.mood.firstElementChild as HTMLElement).style.opacity = this.opts.highContrast ? '0' : Math.max(k * 0.6, cold).toFixed(2);
    this.flakes.update(dt, this.opts.reducedParticles ? 0 : Math.min(1, 0.07 + k * 0.93 + this.gust * 0.5) * Math.min(1, this.biome.weather.snowfallFactor), this.focus.x, this.focus.z, motion);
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
    const dist = this.viewDistance() * this.endZoom() * this.loopFrame.zoom;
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

  /** The camera draws nearer to a celebration, and a little to a loss. */
  private endZoom(): number {
    if (this.opts.reducedMotion) return 1;
    const win = this.winT * this.winT * (3 - 2 * this.winT);
    return 1 - win * 0.24 - this.ending.lost * 0.1;
  }

  private updateCamera(s: SimSnapshot, x: number, z: number, dt: number, motion: boolean): void {
    if (s.phase === 'won') this.winT = Math.min(1, this.winT + dt * 0.62);
    const win = this.winT * this.winT * (3 - 2 * this.winT);
    // Look a little ahead of the hero (up the screen), so there is more snow than ground in view.
    const ax = x * (1 - win) + this.winSpot().x * win - Math.sin(VIEW_YAW) * 0.6;
    const az = z * (1 - win) + this.winSpot().y * win - Math.cos(VIEW_YAW) * 0.6;
    if (!this.started) {
      this.focus.set(ax, 0, az);
      this.started = true;
    } else {
      // A closing loop shifts the view on top of following the hero.
      const f = this.loopFrame;
      const x0 = ease(this.focus.x - f.x, ax, motion ? 6 : 30, dt);
      const z0 = ease(this.focus.z - f.z, az, motion ? 6 : 30, dt);
      const half = this.viewDistance() * Math.tan((FOV * Math.PI) / 360);
      const { poly, k } = this.rope.frame;
      f.update(poly, motion && win === 0 ? k : 0, ax, az, VIEW_YAW, half * this.camera.aspect, half / Math.sin(VIEW_PITCH), dt);
      this.focus.set(x0 + f.x, 0, z0 + f.z);
    }
    this.punch = Math.max(0, this.punch - dt * 2.2);
    const dist = this.viewDistance() * this.endZoom() * this.loopFrame.zoom * (motion ? 1 - this.punch * this.punch * 0.07 : 1);
    const yaw = VIEW_YAW + (motion ? win * 0.35 : 0);
    const flat = Math.cos(VIEW_PITCH) * dist;
    this.camera.position.set(this.focus.x + Math.sin(yaw) * flat, Math.sin(VIEW_PITCH) * dist, this.focus.z + Math.cos(yaw) * flat);
    this.camera.lookAt(this.focus);
    this.shake = Math.max(0, this.shake - dt * 0.9);
    if (motion && this.shake > 0) {
      // Fades out gently, and slow enough to read as a thud instead of flicker.
      const a = this.shake * this.shake * 0.75;
      this.camera.position.x += Math.sin(this.time * 36) * a;
      this.camera.position.y += Math.sin(this.time * 43) * a * 0.6;
    }
    this.fog.near = dist + 7 - this.storm * 7;
    const blind = 1 - (s.visibilityFactor ?? 1);
    this.fog.near -= blind * 5;
    this.fog.far = dist + 30 - this.storm * 13 - blind * 10;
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
    const at = this.sun.target.position.copy(this.focus);
    for (const axis of [SUN_RIGHT, SUN_UP]) {
      const d = this.focus.dot(axis);
      at.addScaledVector(axis, Math.round(d / texel) * texel - d);
    }
    this.sun.position.copy(at).add(SUN_FROM);
  }

  // ------------------------------------------------------------------ labels

  private screen(x: number, y: number, z: number): { x: number; y: number; ok: boolean } {
    this.v.set(x, y, z).project(this.camera);
    return { x: (this.v.x * 0.5 + 0.5) * this.viewW, y: (0.5 - this.v.y * 0.5) * this.viewH, ok: Math.abs(this.v.x) < 1.25 && Math.abs(this.v.y) < 1.2 && this.v.z < 1 };
  }

  /** Points at something out of view: a label on the edge of the screen with an arrow, clear of the HUD. */
  private pointer(id: string, kind: 'help' | 'warn' | 'pad', text: string, x: number, z: number, opts: { state?: string; scale?: number } = {}): void {
    const dx = x - this.focus.x;
    const dz = z - this.focus.z;
    const c = Math.cos(VIEW_YAW);
    const n = Math.sin(VIEW_YAW);
    // Screen directions: right and down.
    const right = dx * c - dz * n;
    const down = dx * n + dz * c;
    const halfW = this.viewW / 2 - 62;
    const up = this.viewH / 2 - 205;
    const low = this.viewH / 2 - 130;
    const k = Math.min(halfW / Math.max(1e-3, Math.abs(right)), (down < 0 ? up : low) / Math.max(1e-3, Math.abs(down)));
    const arrow = ['\u2192', '\u2198', '\u2193', '\u2199', '\u2190', '\u2196', '\u2191', '\u2197'][(Math.round(Math.atan2(down, right) / (Math.PI / 4)) + 8) % 8]!;
    const px = this.viewW / 2 + right * k;
    let py = this.viewH / 2 + down * k + 12;
    // Several in the same direction are listed under each other.
    for (const q of this.pointers) if (Math.abs(q.x - px) < 112 && Math.abs(q.y - py) < 34) py = q.y + 34;
    this.pointers.push({ x: px, y: py });
    this.labels.put(id, kind, `${text} ${arrow}`, px, py, opts);
  }
  private readonly pointers: { x: number; y: number }[] = [];

  /** Inside the part of the screen the HUD leaves free. */
  private inView(at: { x: number; y: number; ok: boolean }): boolean {
    return at.ok && at.x > 10 && at.x < this.viewW - 10 && at.y > 70 && at.y < this.viewH - 40;
  }

  private finaleLabels(s: SimSnapshot): void {
    const f = s.finale;
    if (!f) return;
    const l = this.labels;
    const pulse = this.opts.reducedMotion ? 1 : 1 + Math.sin(this.time * 8) * 0.06;
    if (f.waiting) {
      const c = s.camp.position;
      const at = this.screen(c.x, 2.4, c.y);
      if (this.inView(at)) l.put('finale-camp', 'pad', pt('finale.sled.wait'), at.x, at.y, { state: 'affordable', scale: pulse });
      else this.pointer('finale-camp', 'pad', pt('finale.sled.wait'), c.x, c.y, { state: 'affordable', scale: pulse });
    }
    if (f.exit && (f.active || s.weather.stage === 'forecast')) {
      const at = this.screen(f.exit.x, 3, f.exit.y - 0.5);
      if (this.inView(at)) l.put('finale-gate', 'pad', pt('finale.gate'), at.x, at.y, { state: 'affordable', scale: pulse });
      else if (f.active) this.pointer('finale-gate', 'pad', pt('finale.gate'), f.exit.x, f.exit.y, { state: 'affordable', scale: pulse });
    }
    if (!f.active || f.kind !== 'wolves') return;
    for (const w of s.wolves ?? []) {
      if (w.mode === 'caught' || this.inView(this.screen(w.position.x, 0.6, w.position.y))) continue;
      this.pointer(`${w.id}-far`, 'warn', '!', w.position.x, w.position.y);
    }
  }

  private updateLabels(s: SimSnapshot, dt: number): void {
    const l = this.labels;
    this.camera.updateMatrixWorld();
    l.begin();
    this.pointers.length = 0;
    // Once the run is over nobody needs pointing at.
    if (s.phase === 'won' || s.phase === 'failed') {
      l.end();
      return;
    }
    for (const p of s.camp.pads) {
      if (p.state === 'built' || this.waiting(s, p)) continue;
      const at = this.screen(p.position.x, p.building === 'furnace' ? 1.75 : 1.0, p.position.y);
      if (!at.ok) continue;
      if (p.state === 'locked') l.put(p.id, 'pad', tk('a11y.world.locked'), at.x, at.y, { state: 'locked' });
      else if (p.state === 'building' || p.state === 'confirming') l.put(p.id, 'pad', tk('a11y.world.building', { pct: `${Math.round(p.progress * 100)}%` }), at.x, at.y - 40, { state: p.state });
      else l.put(p.id, 'pad', '', at.x, at.y, { state: p.state, cost: p.cost, have: s.camp.storage });
    }
    for (const i of s.hazards?.ice ?? []) {
      if (i.stage !== 'critical') continue;
      const at = this.screen(i.position.x, 0.5, i.position.y);
      if (at.ok) l.put(i.id, 'warn', '!', at.x, at.y);
    }
    for (const a of s.hazards?.avalanches ?? []) {
      if (a.phase !== 'warning') continue;
      const at = this.screen(a.rect.x + a.rect.width / 2, 0.6, a.rect.y + a.rect.height / 2);
      if (at.ok) l.put(a.id, 'warn', `! ${Math.ceil(a.remainingSec)}`, at.x, at.y, { scale: this.opts.reducedMotion ? 1 : 1 + Math.sin(this.time * 9) * 0.08 });
    }
    for (const w of s.wolves ?? []) {
      const says = w.mode === 'crouch' || w.mode === 'leap' ? '!' : w.mode === 'dizzy' ? pt('world.wolfDizzy') : '';
      if (!says) continue;
      const at = this.screen(w.position.x, 1.5, w.position.y);
      const pulse = this.opts.reducedMotion ? 1 : 1 + Math.sin(this.time * 14) * 0.1;
      if (at.ok) l.put(w.id, says === '!' ? 'warn' : 'pad', says, at.x, at.y, { scale: pulse, ...(says === '!' ? {} : { state: 'affordable' }) });
    }
    this.finaleLabels(s);
    // Coal thrown out by the storm is pointed out even past the edge of the screen: every second counts.
    if (s.weather.stage === 'blizzard' || s.finale?.active) {
      for (const r of s.resources) {
        if (r.remaining <= 0 || !r.id.startsWith('storm-')) continue;
        const at = this.screen(r.position.x, 0.9, r.position.y);
        l.put(r.id, 'pad', '', at.x, at.y, { state: 'affordable', cost: { coal: r.remaining }, scale: this.opts.reducedMotion ? 1 : 1 + Math.sin(this.time * 8) * 0.06 });
      }
    }
    for (const sv of s.survivors) {
      const calls = this.calling(s, sv) || sv.status === 'stranded' || sv.status === 'separated';
      const ice = calls && sv.freeze?.frozen === true;
      const f = this.folk.get(sv.id);
      if (f && f.thanks > 0) {
        // Rescued: a short thank you takes the place of the shout.
        f.thanks -= dt;
        const t = THANKS_SEC - f.thanks;
        const at = this.screen(f.mo.x, f.mo.y + 1.6, f.mo.z);
        if (at.ok) l.put(sv.id, 'thanks', pt('world.thanks'), at.x, at.y, { opacity: clamp01(f.thanks * 5), scale: this.opts.reducedMotion ? 1 : popOut(clamp01(t * 4)) });
        continue;
      }
      const text = ice ? pt('world.frozen') : calls ? tk('world.helpShout') : sv.status === 'collapsed' ? tk('a11y.world.collapsed') : this.jobLabel(sv);
      if (!text) continue;
      if (this.riding(s) && !calls) continue;
      const at = f ? this.screen(f.mo.x, (calls ? 1.55 : 1.65) + Math.max(0, f.mo.y), f.mo.z) : this.screen(sv.position.x, 1.65, sv.position.y);
      if (calls && isParty(sv) && !this.inView(at)) this.pointer(sv.id, 'help', text, sv.position.x, sv.position.y);
      else if (at.ok) l.put(sv.id, calls ? 'help' : 'role', text, at.x, at.y, { ...(ice ? { state: 'ice' } : sv.work?.idle ? { state: 'idle' } : {}), ...(calls && sv.freeze && !ice ? { meter: sv.freeze.left } : {}), scale: calls && !ice && !this.opts.reducedMotion ? 1 + Math.sin(this.time * 7 + sv.position.x) * 0.07 : 1 });
    }
    this.gains = this.gains.filter((g) => (g.t += dt) < (g.rip ? 1.6 : 1.1));
    this.gains.forEach((g, i) => {
      if (g.t < 0) return;
      const at = this.screen(g.x, g.y + g.t * 0.9, g.z);
      if (g.rip) {
        // Kept near the middle, clear of the panels and the hint line, wherever the loop was.
        const x = Math.min(this.viewW * 0.68, Math.max(this.viewW * 0.32, at.x));
        const y = Math.min(this.viewH * 0.55, Math.max(this.viewH * 0.36, at.y));
        const grow = this.opts.reducedMotion ? 1 : g.t < 0.12 ? 0.5 + g.t * 5.8 : Math.max(1, 1.196 - (g.t - 0.12) * 1.6);
        l.put(`gain-${i}`, 'shout', g.text, x, y, { state: g.rip, opacity: clamp01((1.6 - g.t) * 3), scale: grow });
        return;
      }
      if (at.ok) l.put(`gain-${i}`, 'gain', g.text, at.x, at.y, { opacity: clamp01((1.1 - g.t) * 3), scale: Math.min(1, 0.5 + g.t * 4) });
    });
    l.end();
  }

  /** The job, and what is missing when there is nothing to do. */
  private jobLabel(sv: SurvivorSnapshot): string {
    if (sv.status !== 'worker') return '';
    const why = sv.work?.idle ? pt(`workers.idle.${sv.work.idle}`) : '';
    if (!sv.role) return why;
    const role = tk(`a11y.world.role.${sv.role}`);
    return why ? `${role}: ${why}` : role;
  }

  /** Steps: lower resolution, then lower still with simpler snow, then no shadows, then the lowest resolution. */
  private applyQuality(): void {
    const q = this.quality.level;
    const r = this.baseRatio;
    this.renderer.setPixelRatio(q === 0 ? r : q === 1 ? Math.max(1, r * 0.75) : q < 4 ? Math.min(1, r) : 0.75);
    this.renderer.setSize(this.viewW, this.viewH, false);
    this.snow.setDetail(q < 2);
    this.sun.castShadow = q < 3;
  }

  /** For checks in the browser: renderer cost of the last frame. */
  get stats(): { calls: number; triangles: number; quality: number } {
    return { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, quality: this.quality.level };
  }
}
