// Draws the Level select pictures with the game's own models. Driven by render.mjs; not shipped.
import * as THREE from 'three';
import type { LevelData, SimSnapshot } from '../../../src/contracts';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { getBiome } from '../../../src/content/biomes';
import { getLevel } from '../../../src/content/levels';
import { Flame, Halo, haloTexture } from '../../../src/render3d/effects';
import { Figure, HERO_OUTFIT, SURVIVOR_OUTFITS } from '../../../src/render3d/figure';
import { Bridge, heaterModel, sledMesh } from '../../../src/render3d/gear';
import { Ground, type Warmth } from '../../../src/render3d/ground';
import { hash, KIT_MATERIAL } from '../../../src/render3d/kit';
import { boat, boulder, building, campfire, lanternString, pineGeometry, signpost, snowman, tent } from '../../../src/render3d/props';
import { Snowfield } from '../../../src/render3d/snowfield';
import { Wolf } from '../../../src/render3d/wolf';
import { World3D } from '../../../src/render3d/world';
import { createSim } from '../../../src/sim';
import { MAP_PITCH, mapAspect, trail, TREK_MAPS, type TrekMap } from '../../../src/ui/level-map';

const webp = (c: HTMLCanvasElement, q: number): string => c.toDataURL('image/webp', q);

function renderer(w: number, h: number, alpha = false): THREE.WebGLRenderer {
  const r = new THREE.WebGLRenderer({ antialias: true, alpha, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setSize(w, h, false);
  r.toneMapping = THREE.NeutralToneMapping;
  r.toneMappingExposure = 1.04;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap;
  return r;
}
const sky = (): THREE.HemisphereLight => new THREE.HemisphereLight(0xd9ecff, 0x7f9fd8, 1.5);
const sunFrom = new THREE.Vector3(-9, 19, -6);

/** Something standing by a stop: [level, dx, dz, what]. dx points away from the middle of the map. */
type Thing = readonly [level: number, dx: number, dz: number, make: () => THREE.Object3D];
const scaled = (o: THREE.Object3D, s: number, yaw = 0): THREE.Object3D => {
  o.scale.multiplyScalar(s);
  o.rotation.y += yaw;
  return o;
};
const person = (i: number, pose: Figure['pose']): THREE.Object3D => {
  const f = new Figure(SURVIVOR_OUTFITS[i % SURVIVOR_OUTFITS.length]!, false);
  f.pose = pose;
  f.face(0, 1, 1);
  for (let k = 0; k < 30; k++) f.update(0.04, 0, 0, true);
  return f.root;
};
const wolf = (yaw: number): THREE.Object3D => scaled(new Wolf().root, 1.35, yaw);
const THINGS: Record<TrekMap['id'], readonly Thing[]> = {
  tall: [
    [1, 2.7, 0.4, () => tent(0)], [1, -2.6, 0.7, () => scaled(campfire(), 0.9)],
    [2, 5.6, 0.6, () => signpost()], [3, -4, -0.6, () => scaled(building('signalTower', 1), 0.85)], [4, -3.7, 0.9, () => person(1, 'help')],
    [5, 3.6, 0.6, () => wolf(-1)], [5, -3.6, 1.2, () => wolf(1)], [6, 3.3, -0.2, () => scaled(sledMesh(null), 1.1, 0.5)],
    [8, -3.6, 0.6, () => scaled(boulder(3), 1.5)], [9, -3.5, 0.2, () => building('kitchen', 1)], [10, 3.2, 0.6, () => scaled(campfire(), 0.9)],
    [10, 5, -0.6, () => tent(2)], [11, -3.6, 0.6, () => lanternString()], [11, 3.4, 1, () => heaterModel(true)],
    [13, 3.6, 0.2, () => wolf(-1.2)], [13, -3.4, 0.9, () => wolf(1)], [14, 3.6, -0.6, () => scaled(building('furnace', 3), 0.9)], [14, -3.6, 0, () => tent(1)],
  ],
  wide: [
    [1, -2.4, 1.6, () => tent(0)], [1, 0.4, 2.7, () => scaled(campfire(), 0.9)], [2, 1.8, -2.4, () => signpost()],
    [3, 0.6, -2.8, () => scaled(building('signalTower', 1), 0.9)], [4, 3.2, 1.8, () => person(1, 'help')], [5, 2.6, 1.4, () => wolf(-0.8)], [5, 0.2, -2.6, () => wolf(0.6)],
    [6, 0.4, 2.4, () => scaled(sledMesh(null), 1.1, 0.5)], [8, -2.8, 0.4, () => scaled(boulder(3), 1.6)], [9, -2.8, -0.8, () => building('kitchen', 1)],
    [10, 0.6, -2.5, () => scaled(campfire(), 0.9)], [10, 2.8, -2.7, () => tent(2)], [11, 0.2, 2.7, () => lanternString()], [11, -1.4, -2.3, () => heaterModel(true)],
    [13, 3, -1, () => wolf(-1)], [13, 1.6, 2.3, () => wolf(0.3)], [14, -3.4, 0, () => scaled(building('furnace', 3), 1)], [14, -5.8, 0.8, () => tent(1)], [14, -3.4, 3, () => snowman()],
  ],
};
/** Lakes as [level it belongs to, dx, dz, half width, half depth]. */
const LAKES: Record<TrekMap['id'], readonly (readonly [number, number, number, number, number])[]> = {
  tall: [[4, 3.4, -2.2, 3.2, 2.6], [7, -5, -0.4, 3.2, 2.4], [7, 5.6, 1, 2.6, 1.8]],
  wide: [[4, 5.6, -3.4, 4, 3], [7, -0.6, 3.6, 3.4, 1.7], [7, 0.2, -3.8, 3.4, 1.8]],
};
/** Lit fires: warm ground and glow. */
const FIRES: Record<TrekMap['id'], readonly (readonly [number, number, number])[]> = {
  tall: [[1, -2.6, 0.7], [10, 3.2, 0.6], [14, 3.6, 0.1]],
  wide: [[1, 0.4, 2.7], [10, 0.6, -2.5], [14, -3.4, 0.7]],
};

function samples(m: TrekMap): readonly (readonly [number, number])[] {
  return trail(m.stops).flatMap(([ax, az, bx, bz, cx, cz, dx, dz]) => Array.from({ length: 24 }, (_, i) => {
    const t = i / 23;
    const u = 1 - t;
    const f = (a: number, b: number, c: number, d: number): number => u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d;
    return [f(ax, bx, cx, dx), f(az, bz, cz, dz)] as const;
  }));
}

/** The whole trek from above, `w` pixels wide. */
export function map(id: TrekMap['id'], w: number, quality: number): string {
  const m = TREK_MAPS.find((q) => q.id === id)!;
  const stop = (n: number): readonly [number, number] => m.stops[n - 1]!;
  const line = samples(m);
  const toLine = (x: number, z: number): number => Math.min(...line.map(([a, b]) => Math.hypot(x - a, z - b)));
  const lakes = LAKES[id].map(([n, dx, dz, rx, rz]) => [stop(n)[0] + dx, stop(n)[1] + dz, rx, rz] as const);
  const things = THINGS[id].map(([n, dx, dz, make]) => ({ x: stop(n)[0] + dx, z: stop(n)[1] + dz, make }));
  // The river runs between levels 11 and 12, and the trail crosses it on a bridge.
  const [r1, r2] = [stop(11), stop(12)];
  const river = id === 'tall' ? (_x: number, z: number): boolean => z >= 14 && z < 16 : (x: number, z: number): boolean => x >= 23 && x < 25 && z > 8.5 && z < 17;
  const cross = id === 'tall' ? { x: Math.floor(r1[0] + (r2[0] - r1[0]) * 0.5), z: 14 } : { x: 23, z: Math.floor((r1[1] + r2[1]) / 2) - 1 };
  const span = (x: number, z: number): boolean => (id === 'tall' ? x >= cross.x && x < cross.x + 2 && z >= 14 && z < 16 : x >= 23 && x < 25 && z >= cross.z && z < cross.z + 2);
  const water = (x: number, z: number): boolean => river(x, z) || lakes.some(([lx, lz, rx, rz]) => ((x + 0.5 - lx) / rx) ** 2 + ((z + 0.5 - lz) / rz) ** 2 < 1 && toLine(x + 0.5, z + 0.5) > 1.7);
  const collision = Array.from({ length: m.depth }, (_, z) => Array.from({ length: m.width }, (_q, x) => (water(x, z) ? '~' : '.')).join(''));
  const pad = { id: 'pad-bridge', building: 'shelter', level: 1, x: cross.x, y: cross.z, cost: {}, requires: [], opensTiles: [0, 1].flatMap((a) => [0, 1].map((b) => ({ x: cross.x + a, y: cross.z + b }))) };
  const level = { width: m.width, height: m.depth, collision, pads: [] } as unknown as LevelData;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xbcdcf6);
  const ground = new Ground(level, 0xffffff);
  const snow = new Snowfield(level, getBiome('tundra'), (x, y) => ground.isWater(x, y));
  // Snow piles up smoothly away from the trail and from whatever stands beside it.
  const pillars = (snow as unknown as { pillars: { x: number; z: number; h: number; target: number; jitter: number }[] }).pillars;
  for (const p of pillars) {
    const d = Math.min(toLine(p.x, p.z) - 0.95, ...m.stops.map(([x, z]) => Math.hypot(p.x - x, p.z - z) - 1.45), ...things.map((t) => Math.hypot(p.x - t.x, p.z - t.z) - 1.25));
    p.h = p.target = d <= 0 || (p.x > 0 && p.z > 0 && river(Math.floor(p.x), Math.floor(p.z))) ? 0 : Math.min(1.1, 0.3 + d * 0.55) + p.jitter;
  }
  const tiles = Array.from({ length: m.width * m.depth }, (_, i) => (toLine((i % m.width) + 0.5, Math.floor(i / m.width) + 0.5) > 1.5 ? 1 : 0));
  ground.setTiles(tiles, new Set());
  const warm: Warmth[] = FIRES[id].map(([n, dx, dz]) => ({ x: stop(n)[0] + dx, z: stop(n)[1] + dz, radius: 1.35, heat: 0.9 }));
  ground.setWarmth(warm, 3);
  scene.add(ground.mesh, snow.mesh, sky());
  const tex = haloTexture();
  for (const f of warm) {
    const flame = new Flame();
    flame.group.position.set(f.x, 0.16, f.z);
    const halo = new Halo(tex, 0xff8a35, 3.4, 0.5);
    halo.sprite.position.set(f.x, 0.7, f.z);
    const light = new THREE.PointLight(0xffa048, 22, 8, 1.5);
    light.position.set(f.x, 1.7, f.z + 0.4);
    scene.add(light, halo.sprite);
    if (f !== warm[2]) scene.add(flame.group);
    for (let i = 0; i < 12; i++) flame.update(0.05, 1, true);
  }
  for (const t of things) {
    const o = t.make();
    o.position.x += t.x;
    o.position.z += t.z;
    scene.add(o);
  }
  const bridge = new Bridge(pad as never);
  for (let i = 0; i < 80; i++) bridge.update(1, 0.1, true);
  if (id === 'wide') bridge.group.rotation.y = Math.PI / 2;
  scene.add(bridge.group);
  if (id === 'wide' || id === 'tall') {
    const b = boat();
    const [lx, lz] = lakes[0]!;
    b.position.set(id === 'wide' ? 29.6 : lx - 0.4, 0.2, lz);
    b.rotation.set(0.04, 1.1, 0.07);
    b.scale.setScalar(id === 'wide' ? 0.8 : 0.62);
    scene.add(b);
  }
  // Woods wherever there is room, with a few boulders.
  const spots: THREE.Matrix4[] = [];
  const taken: [number, number][] = things.map((t) => [t.x, t.z]);
  for (let i = 0; i < m.width * m.depth * 1.6; i++) {
    const x = hash(i * 3.3 + 1) * (m.width + 2) - 1;
    const z = hash(i * 7.9 + 2) * (m.depth + 3) - 0.5;
    const inside = x >= 0 && x < m.width && z >= 0 && z < m.depth;
    if (inside && (water(Math.floor(x), Math.floor(z)) || water(Math.floor(x), Math.floor(z - 0.6)))) continue;
    // Trees reach up the picture, so one in front of the trail needs more room than one behind it.
    if (line.some(([a, b]) => Math.abs(a - x) < 1.75 && z - b > -1.5 && z - b < 3.4)) continue;
    if (taken.some(([a, b]) => Math.abs(a - x) < 1.35 && z - b > -1.2 && z - b < 1.9)) continue;
    taken.push([x, z]);
    if (hash(i * 1.7) < 0.17) {
      const b = boulder(i);
      b.position.set(x, 0, z);
      scene.add(b);
      continue;
    }
    const s = 0.62 + hash(i + 0.5) * 0.4;
    spots.push(new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), i), new THREE.Vector3(s, s, s)));
  }
  const pines = new THREE.InstancedMesh(pineGeometry(), KIT_MATERIAL, spots.length);
  spots.forEach((at, i) => pines.setMatrixAt(i, at));
  pines.castShadow = pines.receiveShadow = true;
  pines.frustumCulled = false;
  scene.add(pines);

  // Drawn in strips, because the snowfield only fills the view it is asked for.
  const h = Math.round(w * mapAspect(m));
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const g = out.getContext('2d')!;
  const px = w / m.width;
  const stripTiles = 200 / m.width / Math.sin(MAP_PITCH) > 8 ? 8 : 5;
  const strips = Math.ceil(m.depth / stripTiles);
  const stripH = Math.ceil(stripTiles * Math.sin(MAP_PITCH) * px);
  const r = renderer(w, stripH);
  const sun = new THREE.DirectionalLight(0xffedd2, 2.75);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = 3;
  const R = m.width / 2 + 6;
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 60 });
  scene.add(sun, sun.target);
  for (let i = 0; i < strips; i++) {
    // Pixel rows of this strip, measured from the top of the picture, back to tiles on the ground.
    const mid = (i * stripH + stripH / 2) / px / Math.sin(MAP_PITCH);
    const half = stripH / px / 2;
    const cam = new THREE.OrthographicCamera(-m.width / 2, m.width / 2, half, -half, 1, 120);
    cam.position.set(m.width / 2, Math.sin(MAP_PITCH) * 50, mid + Math.cos(MAP_PITCH) * 50);
    cam.lookAt(m.width / 2, 0, mid);
    sun.target.position.set(m.width / 2, 0, mid);
    sun.position.copy(sun.target.position).add(sunFrom);
    snow.update({ dt: 0, heroX: -99, heroZ: -99, centerX: m.width / 2, centerZ: mid, yaw: 0, halfW: 60, far: stripTiles / 2 + 0.8, near: stripTiles / 2 + 2.4, highContrast: false });
    r.render(scene, cam);
    g.drawImage(r.domElement, 0, i * stripH);
  }
  r.dispose();
  return webp(out, quality);
}

/** One posed moment per level: what a player would remember it by. Positions are level tiles. */
interface Shot {
  readonly at: readonly [x: number, y: number];
  readonly face?: readonly [number, number];
  /** Corners of the path already dug. */
  readonly dug?: readonly (readonly [number, number])[];
  readonly built?: readonly string[];
  /** Survivors in view, in level order; the rest stay out of the picture. */
  readonly folk?: readonly (readonly [x: number, y: number, status: 'stranded' | 'resting'])[];
  readonly wolves?: readonly (readonly [x: number, y: number, fx: number, fy: number])[];
  readonly heaters?: readonly (readonly [number, number])[];
  readonly load?: Readonly<Record<string, number>>;
  readonly towing?: boolean;
  readonly rope?: readonly number[];
  readonly avalanche?: number;
  readonly storm?: 'forecast' | 'blizzard';
}
const SHOTS: Readonly<Record<string, Shot>> = {
  'level-1': { at: [8.6, 17.6], face: [-0.2, 1], dug: [[7.5, 19.5], [8.6, 17.6], [8.6, 16]], load: { wood: 3 }, folk: [[5, 15.6, 'stranded']] },
  'level-2': { at: [11.2, 13.9], face: [0, -1], dug: [[8.5, 18], [11.2, 14], [11.8, 9.6]], built: ['pad-bridge'], load: { wood: 2 }, folk: [[13.8, 8.4, 'stranded']] },
  'level-3': { at: [9.4, 8.2], face: [-0.5, -1], dug: [[8, 13], [9.4, 8.2], [7.5, 7]], built: ['pad-signal-tower'], load: { scrap: 3 }, folk: [[4.5, 5.4, 'stranded']] },
  'level-4': { at: [9.2, 2.6], face: [0.6, 0.8], dug: [[8, 7], [9.2, 2.6]], load: { coal: 2 }, folk: [[12.6, 3, 'stranded']] },
  'level-5': { at: [9.5, 7.6], face: [0.3, 1], dug: [[9.5, 12], [9.5, 7.6]], wolves: [[6.4, 6.4, 1, 0.4], [12.4, 5.8, -1, 0.6], [12, 9.2, -1, -0.4]] },
  'level-6': { at: [6.4, 20.4], face: [-1, 0.15], dug: [[7.5, 25], [10, 20.6], [6.4, 20.4], [5.4, 18.4]], towing: true, load: { coal: 7, wood: 3 }, folk: [[3.4, 18.9, 'stranded']] },
  'level-7': { at: [9, 7.6], face: [0.2, 1], dug: [[9, 13.5], [9, 7.6]], load: { coal: 2 } },
  'level-8': { at: [8.6, 17.4], face: [1, -0.6], dug: [[8.5, 22], [8.6, 17.4]], avalanche: 2, folk: [[5, 17.8, 'stranded']] },
  'level-9': { at: [9.2, 15], face: [0, 1], dug: [[8, 15], [12, 15]], built: ['pad-furnace1', 'pad-kitchen'], load: { food: 4 }, folk: [[8.9, 13.7, 'resting'], [11.9, 14, 'resting'], [12.4, 12.8, 'resting'], [6, 14, 'resting'], [10.8, 14.6, 'resting']] },
  'level-10': { at: [9.6, 9.2], face: [-0.2, -1], dug: [[7.5, 13], [9.6, 9.2], [8.5, 7]], built: ['pad-tower'], heaters: [[6.8, 8.2]], storm: 'forecast', folk: [[12.4, 7.4, 'stranded']] },
  'level-11': { at: [8.4, 10.4], face: [0.1, -1], dug: [[8, 15], [6.4, 12.4], [8.4, 10.4], [9.6, 8]], heaters: [[6.4, 12.4], [9.8, 8.4]], storm: 'forecast' },
  'level-12': { at: [7.6, 13.4], face: [1, 0.1], dug: [[4, 14], [7.8, 13.4]], load: { wood: 4, scrap: 2 }, folk: [[12.8, 12.2, 'stranded']] },
  'level-13': { at: [10, 11], face: [0, 1], dug: [[10.5, 14], [10, 11]], load: { scrap: 2 }, wolves: [[6.6, 9.8, 1, 0.3], [13.4, 9.6, -1, 0.4], [7.4, 12.8, 1, -0.5], [13, 12.8, -1, -0.4], [10.2, 7.8, 0, 1]] },
  'level-14': { at: [12.8, 17.6], face: [-0.5, 1], dug: [[9, 18.6], [13, 18]], built: ['pad-furnace1', 'pad-furnace2', 'pad-furnace3'], storm: 'blizzard', load: { coal: 6 }, folk: [[8.4, 17.8, 'resting'], [9.4, 18.9, 'resting'], [11.4, 19, 'resting'], [7.6, 16.4, 'resting'], [13.4, 16, 'resting'], [10.4, 19.4, 'resting']] },
};
export const shots = Object.keys(SHOTS);

function fromSegment(px: number, py: number, [ax, ay]: readonly [number, number], [bx, by]: readonly [number, number]): number {
  const l = (bx - ax) ** 2 + (by - ay) ** 2;
  const t = l === 0 ? 0 : Math.min(1, Math.max(0, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / l));
  return Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay));
}

export function shot(id: string, quality: number): string {
  const at = SHOTS[id]!;
  const level = getLevel(id)!;
  const stage = document.getElementById('stage')!;
  stage.textContent = '';
  const world = new World3D(stage, level);
  const base = createSim({ level, balance: DEFAULT_BALANCE }).snapshot();
  const dug = at.dug ?? [at.at];
  const clear = (x: number, y: number): boolean =>
    dug.some((p, i) => fromSegment(x, y, p, dug[i + 1] ?? p) < 0.95) || (at.folk ?? []).some(([fx, fy, st]) => st === 'resting' && Math.hypot(fx - x, fy - y) < 1.1)
    || [...(at.wolves ?? []), ...(at.heaters ?? [])].some(([wx, wy]) => Math.hypot(wx - x, wy - y) < 0.9) || level.pads.some((p) => at.built?.includes(p.id) && !p.opensTiles && Math.hypot(p.x - x, p.y - y) < 1.7);
  const built = level.pads.filter((p) => at.built?.includes(p.id));
  const player = { x: at.at[0], y: at.at[1] };
  const s = {
    ...base,
    snow: base.snow.map((d, i) => (clear((i % base.width) + 0.5, Math.floor(i / base.width) + 0.5) ? 0 : d)),
    player: { ...base.player, position: player, facing: { x: at.face?.[0] ?? 0, y: at.face?.[1] ?? 1 }, inventory: { ...base.player.inventory, ...at.load } },
    survivors: (at.folk ?? []).map(([x, y, status], i) => ({ ...base.survivors[i]!, position: { x, y }, status, condition: 80, progress: 0, freeze: undefined })),
    resources: base.resources.map((r) => ({ ...r, revealed: true })),
    camp: {
      ...base.camp,
      fuel: 10,
      maxFuel: 10,
      buildings: { ...base.camp.buildings, ...Object.fromEntries(built.filter((p) => !p.opensTiles).map((p) => [p.building, p.level])) },
      pads: base.camp.pads.map((p) => ({ ...p, state: at.built?.includes(p.id) ? 'built' : 'locked' })),
    },
    weather: { ...base.weather, stage: at.storm ?? 'calm' },
    ...(at.wolves ? { wolves: at.wolves.map(([x, y, fx, fy], i) => ({ id: `w${i}`, position: { x, y }, facing: { x: fx, y: fy }, mode: 'stalk' })) } : {}),
    ...(at.heaters ? { portableHeaters: at.heaters.map(([x, y], i) => ({ id: `h${i}`, position: { x, y }, status: 'placed', remainingSec: 30, durationSec: 30, innerRadius: 1.2, outerRadius: 1.9 })) } : {}),
    ...(base.sled && at.towing ? { sled: { ...base.sled, attached: true, headingRad: Math.PI * 0.95 } } : {}),
    ...(base.hazards && at.avalanche !== undefined ? { hazards: { ...base.hazards, avalanches: base.hazards.avalanches.map((a, i) => (i === at.avalanche ? { ...a, phase: 'warning', remainingSec: 3 } : a)) } } : {}),
  } as unknown as SimSnapshot;
  // The corner marks of plans still to build only make sense in play.
  for (const p of (world as unknown as { pads: Map<string, { mark: THREE.Mesh }> }).pads.values()) p.mark.scale.setScalar(0);
  for (let i = 0; i < 90; i++) {
    const t = { ...s, tick: base.tick + i };
    world.ingestStep(t);
    if (i > 60 || i % 6 === 0) world.applySnapshot(t, 1, 100);
  }
  // Closer than in play: the middle of the frame, so the people read at card size.
  const out = document.createElement('canvas');
  out.width = 600;
  out.height = 375;
  const { width, height } = world.canvas;
  out.getContext('2d')!.drawImage(world.canvas, width * 0.13, height * 0.12, width * 0.74, height * 0.74, 0, 0, out.width, out.height);
  world.destroy();
  return webp(out, quality);
}

/** The hero on clear glass, for "you are here". */
export function hero(w: number, h: number): string {
  const scene = new THREE.Scene();
  const f = new Figure(HERO_OUTFIT, true);
  f.pose = 'idle';
  f.face(0.25, 1, 1);
  for (let i = 0; i < 40; i++) {
    f.face(0.25, 1, 0.1);
    f.update(0.03, 0, 0, true);
  }
  const sun = new THREE.DirectionalLight(0xffedd2, 2.9);
  sun.position.set(-6, 14, 8);
  scene.add(f.root, sky(), sun);
  const box = new THREE.Box3().setFromObject(f.root);
  const c = box.getCenter(new THREE.Vector3());
  const half = (box.max.y - box.min.y) * 0.56;
  const cam = new THREE.OrthographicCamera((-half * w) / h, (half * w) / h, half, -half, 0.1, 50);
  cam.position.set(c.x, c.y + 6, c.z + 12);
  cam.lookAt(c);
  const r = renderer(w, h, true);
  r.setClearColor(0, 0);
  r.render(scene, cam);
  return webp(r.domElement, 0.86);
}

Object.assign(window, { bake: { map, shot, hero, shots } });
