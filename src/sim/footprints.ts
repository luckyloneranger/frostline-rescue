// Buildings and camp props are solid. Each has a rounded footprint that matches its drawn model, and
// everyone slides round it: the hero, the sled, followers, workers and wolves.
//
// Footprints are derived from the level and from what stands right now, never stored, so old saves and
// checkpoints stay byte-identical. When a building goes up on top of someone (or a save has them inside),
// they are eased out over a few steps instead of being trapped or thrown.
//
// A footprint always leaves a lane wide enough to walk between it and the nearest rock or water, and
// shrinks if it has to. So hugging the walls always works, and no footprint can close off part of a map.
import type { BuildingType, LevelData, SimSnapshot, Vec2 } from '../contracts';
import type { GameState } from './state';

/** A rounded box on the ground, turned by the same yaw as its model. With hx = hy = 0 it is a circle. */
export interface Solid {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  /** Half sizes of the box inside, before the corner radius is added. */
  readonly hx: number;
  readonly hy: number;
  readonly r: number;
  readonly cos: number;
  readonly sin: number;
  /** Farthest any part of it is from its middle. */
  readonly reach: number;
  /** Itself and whatever stands too close to walk between: a group like that is passed as one. */
  readonly kin: readonly Solid[];
}

/** A circle that moves, relative to the mover's position. Most movers are one circle; a sled is two. */
export interface BodyPart { readonly x: number; readonly y: number; readonly r: number }

/** How fast someone caught inside is eased out (tiles per second). */
export const EASE_OUT = 2.4;
/** Free ground kept between any footprint and rock or water (tiles). The hero is 0.6 wide. */
export const LANE = 0.64;
/** Touching a building counts as standing at it within this distance (tiles). */
export const TOUCH = 0.35;
export const FOLK_RADIUS = 0.22;
export const WOLF_RADIUS = 0.28;
/** A gap narrower than this is closed: only a sled or a person stuck half way would find out it is too small. */
const GAP = 0.75;
/** Smaller than this is not worth bumping into. */
const LEAST = 0.08;
const EPS = 1e-6;
const DT = 0.05;

/** Where the stoker fetches coal, as an offset from the fire. */
export const COAL_PILE: Vec2 = { x: 1.8, y: 0.65 };

type Shape = readonly [hx: number, hy: number, r: number];
/** Sizes of the models in src/render3d/props.ts (hearth of the furnace, log walls of the huts, tower base). */
const FURNACE_RADIUS = [0, 0.89, 1.03, 1.17] as const;
const SHAPES: Readonly<Record<Exclude<BuildingType, 'furnace'>, Shape>> = {
  shelter: [0.56, 0.42, 0.36],
  workshop: [0.5, 0.34, 0.34],
  kitchen: [0.52, 0.32, 0.34],
  signalTower: [0.44, 0.44, 0.26],
};
/** Things standing beside a building, in its own axes: firewood, anvil and planks, the cook's pot and crate. */
const BESIDE: Readonly<Partial<Record<BuildingType, readonly (readonly [x: number, y: number, shape: Shape])[]>>> = {
  shelter: [[1.08, -0.2, [0, 0.12, 0.2]]],
  workshop: [[1.08, 0.1, [0, 0.4, 0.2]]],
  kitchen: [[0.42, 1.18, [0, 0.24, 0.27]], [-1, 0.52, [0, 0, 0.19]]],
};
export const furnaceRadius = (level: number): number => FURNACE_RADIUS[Math.max(0, Math.min(FURNACE_RADIUS.length - 1, level))]!;
const HEATER: Shape = [0, 0, 0.42];
const POST: Shape = [0, 0, 0.12];
const COAL_BIN: Shape = [0.18, 0.13, 0.17];
const TENT: Shape = [0.24, 0.3, 0.34];

/** How a building is turned: huts face the fire. The renderer uses the same angle. */
export const buildingYaw = (x: number, campX: number): number => (x < campX ? 0.55 : -0.2);
export const tentYaw = (x: number, campX: number): number => (x < campX ? 0.65 : -0.35);
export const COAL_BIN_YAW = -0.35;

// ---------- geometry ----------

/** Distance and outward direction from the last `probe` call. Reused, so probing allocates nothing. */
const hit = { d: 0, nx: 0, ny: 0 };

/** Signed distance from a point to a footprint (negative inside). The direction out is left in `hit`. */
function probe(s: Solid, px: number, py: number): number {
  const dx = px - s.x;
  const dy = py - s.y;
  const lx = dx * s.cos - dy * s.sin;
  const ly = dx * s.sin + dy * s.cos;
  const qx = Math.abs(lx) - s.hx;
  const qy = Math.abs(ly) - s.hy;
  // Dead centre goes to +y, which is the front door and the side nearest the camera.
  const sx = lx < 0 ? -1 : 1;
  const sy = ly < 0 ? -1 : 1;
  let nx = 0;
  let ny = 0;
  if (qx <= 0 && qy <= 0) {
    if (qx > qy) nx = sx;
    else ny = sy;
    hit.d = Math.max(qx, qy) - s.r;
  } else {
    const ax = Math.max(qx, 0);
    const ay = Math.max(qy, 0);
    const len = Math.hypot(ax, ay);
    nx = (ax / len) * sx;
    ny = (ay / len) * sy;
    hit.d = len - s.r;
  }
  hit.nx = nx * s.cos + ny * s.sin;
  hit.ny = -nx * s.sin + ny * s.cos;
  return hit.d;
}

export const distanceTo = (s: Solid, p: Vec2): number => probe(s, p.x, p.y);

/** Free distance from a point to the nearest footprint. */
export function clearance(solids: readonly Solid[], p: Vec2): number {
  let best = Infinity;
  for (const s of solids) best = Math.min(best, probe(s, p.x, p.y));
  return best;
}

/** Nearest solid tile to a footprint. The distance is convex, so each tile edge is searched exactly. */
function wallGap(level: LevelData, s: Solid): number {
  const far = s.reach + LANE;
  let best = Infinity;
  const along = (ax: number, ay: number, bx: number, by: number): void => {
    let lo = 0;
    let hi = 1;
    const at = (t: number): number => probe(s, ax + (bx - ax) * t, ay + (by - ay) * t);
    for (let i = 0; i < 24; i++) {
      const a = lo + (hi - lo) / 3;
      const b = hi - (hi - lo) / 3;
      if (at(a) < at(b)) hi = b;
      else lo = a;
    }
    best = Math.min(best, at((lo + hi) / 2));
  };
  for (let y = Math.floor(s.y - far); y <= Math.floor(s.y + far); y++) {
    for (let x = Math.floor(s.x - far); x <= Math.floor(s.x + far); x++) {
      if (level.collision[y]?.[x] === '.') continue;
      along(x, y, x + 1, y);
      along(x, y + 1, x + 1, y + 1);
      along(x, y, x, y + 1);
      along(x + 1, y, x + 1, y + 1);
    }
  }
  return best;
}

function make(id: string, x: number, y: number, [hx, hy, r]: Shape, yaw = 0): Solid {
  return { id, x, y, hx, hy, r, cos: Math.cos(yaw), sin: Math.sin(yaw), reach: Math.hypot(hx, hy) + r, kin: [] };
}

/** The footprint made small enough to leave a lane beside it, or null when there is no room for one. */
function fit(level: LevelData, s: Solid): Solid | null {
  if (level.collision[Math.floor(s.y)]?.[Math.floor(s.x)] !== '.') return null;
  let out: Solid = s;
  for (let i = 0; i < 8; i++) {
    const over = LANE - wallGap(level, out);
    if (over <= EPS) return out;
    // Take it off the box, or off the radius where nothing of the box is left.
    const box = Math.max(out.hx, out.hy);
    const k = box > EPS ? Math.max(0, 1 - over / box) : 0;
    const r = box > EPS ? out.r : out.r - over;
    if (r < LEAST) return null;
    out = { ...out, hx: out.hx * k, hy: out.hy * k, r, reach: Math.hypot(out.hx * k, out.hy * k) + r };
  }
  return wallGap(level, out) >= LANE - 1e-3 ? out : null;
}

// ---------- what stands in the camp ----------

/** Tents go up on free ground round the camp, clear of pads, gear, the rope post and walls: offsets from the fire. */
export function findTentSpots(level: LevelData): (readonly [number, number])[] {
  const taken = [...level.pads, ...(level.sled ? [level.sled] : []), ...(level.portableHeaters ?? []), ...(level.rope ? [level.rope] : [])];
  const out: (readonly [number, number])[] = [];
  const ring = [[-5.5, -1.1], [4.7, -1.2], [-5.4, 2.6], [5, 2.8], [-3.4, -2.4], [3.4, -2.6], [-6, 0.8], [6, 0.9], [-2.6, 3], [2.8, 3.1]] as const;
  for (const [dx, dy] of ring) {
    const x = level.camp.x + dx;
    const y = level.camp.y + dy;
    if (level.collision[Math.floor(y)]?.[Math.floor(x)] !== '.' || Number(level.snow[Math.floor(y)]?.[Math.floor(x)] ?? 1) > 0) continue;
    if (x < 1.4 || x > level.width - 1.4 || taken.some((p) => Math.hypot(p.x - x, p.y - y) < 1.75)) continue;
    out.push([dx, dy]);
  }
  return out.slice(0, 4);
}

/** A prop is solid only where it cannot get in the way of anything the player has to touch. */
function clearOfThings(level: LevelData, s: Solid, padId?: string): boolean {
  const things = [
    ...level.entities.filter((e) => e.kind !== 'clue'), ...level.pads.filter((p) => !p.opensTiles?.length && p.id !== padId),
    ...(level.portableHeaters ?? []), ...(level.sled ? [level.sled] : []), level.playerSpawn,
    ...(level.finale?.kind === 'sled' ? [level.finale.exit] : []),
  ];
  return things.every((t) => probe(s, t.x, t.y) > 0.5);
}

interface Fixed { readonly props: readonly Solid[]; readonly tents: readonly (Solid | null)[]; readonly sets: Map<string, readonly Solid[]> }
const cache = new WeakMap<LevelData, Fixed>();

function fixed(level: LevelData): Fixed {
  let f = cache.get(level);
  if (f) return f;
  const prop = (id: string, x: number, y: number, shape: Shape, yaw = 0): Solid | null => {
    const s = fit(level, make(id, x, y, shape, yaw));
    return s && clearOfThings(level, s) ? s : null;
  };
  const { camp } = level;
  const props = [
    // The coal bin stands on the hearth's edge, so it may come near the furnace pad but nothing else.
    fit(level, make('coal-bin', camp.x + COAL_PILE.x, camp.y + COAL_PILE.y, COAL_BIN, COAL_BIN_YAW)),
    ...(level.rope ? [prop('rope-post', level.rope.x, level.rope.y, POST)] : []),
    ...(level.heaters ?? []).map((h) => prop(h.id, h.x, h.y, HEATER)),
    ...level.entities.flatMap((e, i) => (e.kind === 'clue' && e.clue === 'signpost' ? [prop(`signpost-${i}`, e.x, e.y, POST)] : [])),
  ].filter((s) => s !== null);
  const tents = findTentSpots(level).map(([dx, dy], i) => prop(`tent-${i}`, camp.x + dx, camp.y + dy, TENT, tentYaw(camp.x + dx, camp.x)));
  f = { props, tents, sets: new Map() };
  cache.set(level, f);
  return f;
}

/** Free distance between two footprints: walks back and forth between their nearest points. */
function gapBetween(a: Solid, b: Solid): number {
  let x = b.x;
  let y = b.y;
  let d = 0;
  for (let i = 0; i < 12; i++) {
    const s = i % 2 === 0 ? a : b;
    d = probe(s, x, y);
    if (d <= 0) return 0;
    x -= hit.nx * d;
    y -= hit.ny * d;
  }
  return d;
}

/** Link what stands too close to walk between. With `closing`, the gaps are filled as well. */
function group(level: LevelData, list: readonly Solid[], closing: boolean): readonly Solid[] {
  const out = [...list];
  const of = list.map((_, i) => i);
  const link = (i: number, j: number): void => {
    const [from, to] = [of[i]!, of[j]!];
    of.forEach((g, k) => { if (g === from) of[k] = to; });
  };
  for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) {
    const a = list[i]!;
    const b = list[j]!;
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d < EPS || d > a.reach + b.reach + GAP) continue;
    if (gapBetween(a, b) >= GAP) continue;
    link(i, j);
    if (!closing) continue;
    const r = Math.min(Math.min(a.hx, a.hy) + a.r, Math.min(b.hx, b.hy) + b.r) * 0.8;
    const fill = fit(level, make('gap', (a.x + b.x) / 2, (a.y + b.y) / 2, [d / 2, 0, r], -Math.atan2(b.y - a.y, b.x - a.x)));
    if (!fill) continue;
    of.push(of[i]!);
    out.push(fill);
  }
  const kin = new Map<number, Solid[]>();
  return out.map((s, i) => {
    const k = kin.get(of[i]!) ?? [];
    kin.set(of[i]!, k);
    const own = { ...s, kin: k };
    k.push(own);
    return own;
  });
}

/**
 * The same camp for a racing sled, which cannot back out of a notch: narrow gaps are closed, and a woodpile
 * or anvil that all but blocks the way to the next building is run over.
 */
const forSled = new WeakMap<readonly Solid[], readonly Solid[]>();
export const withoutNotches = (solids: readonly Solid[]): readonly Solid[] => forSled.get(solids) ?? solids;

/** Which way round `s` is shorter for someone at (x, y) heading along (vx, vy): 1 for a positive turn, -1 for a negative one. */
export function shortSide(s: Solid, x: number, y: number, vx: number, vy: number): 1 | -1 {
  const len = Math.max(EPS, Math.hypot(vx, vy));
  let plus = -Infinity;
  let minus = -Infinity;
  for (const k of s.kin) {
    const across = ((k.y - y) * vx - (k.x - x) * vy) / len;
    plus = Math.max(plus, across + k.reach);
    minus = Math.max(minus, k.reach - across);
  }
  return plus >= minus ? -1 : 1;
}

/**
 * Everything solid with these pads standing (finished or going up) and this many people home. The result is
 * cached, so the same camp always gives the same list object.
 */
export function solidsWith(level: LevelData, standing: (padId: string) => boolean, home: number): readonly Solid[] {
  const f = fixed(level);
  const up = level.pads.filter((p) => !p.opensTiles?.length && standing(p.id));
  const tents = Math.min(home, f.tents.length);
  const key = `${up.map((p) => p.id).join()}|${tents}`;
  const known = f.sets.get(key);
  if (known) return known;
  const list: (Solid | null)[] = [];
  const inTheWay = new Set<Solid>();
  for (const p of up) {
    // An upgrade takes the place of the building it stands on.
    if (up.some((q) => q !== p && q.building === p.building && q.level > p.level && Math.hypot(q.x - p.x, q.y - p.y) < 1)) continue;
    const shape: Shape = p.building === 'furnace' ? [0, 0, furnaceRadius(p.level)] : SHAPES[p.building];
    const yaw = p.building === 'furnace' ? 0 : buildingYaw(p.x, level.camp.x);
    list.push(fit(level, make(p.id, p.x, p.y, shape, yaw)));
    for (const [x, y, extra] of BESIDE[p.building] ?? []) {
      const s = make(`${p.id}+`, p.x + x * Math.cos(yaw) + y * Math.sin(yaw), p.y - x * Math.sin(yaw) + y * Math.cos(yaw), extra, yaw);
      const fits = fit(level, s);
      if (!fits || !clearOfThings(level, fits, p.id)) continue;
      list.push(fits);
      const next = (q: LevelData['pads'][number]): number => 0.95 + (q.building === 'furnace' ? furnaceRadius(3) : 1);
      if (up.some((q) => (q.x !== p.x || q.y !== p.y) && probe(fits, q.x, q.y) < next(q))) inTheWay.add(fits);
    }
  }
  // The stones of the unlit campfire stay open ground: on level 1 the very first step leads straight over them.
  list.push(...f.props, ...f.tents.slice(0, tents));
  const all = list.filter((s) => s !== null);
  const out = group(level, all, false);
  forSled.set(out, group(level, all.filter((s) => !inTheWay.has(s)), true));
  f.sets.set(key, out);
  return out;
}

export function solidsOf(state: GameState, level: LevelData): readonly Solid[] {
  let home = 0;
  for (const s of state.survivors) if (s.status === 'resting' || s.status === 'worker') home += 1;
  return solidsWith(level, (id) => {
    const p = state.camp.pads.find((q) => q.id === id);
    return p !== undefined && (p.built || p.assembleTicks !== null);
  }, home);
}

/** The same list from what the player can see (renderer and scripted players). */
export function solidsSeen(snap: SimSnapshot, level: LevelData): readonly Solid[] {
  return solidsWith(level, (id) => {
    const p = snap.camp.pads.find((q) => q.id === id);
    return p?.state === 'built' || p?.state === 'building';
  }, snap.survivors.filter((s) => s.status === 'resting' || s.status === 'worker').length);
}

// ---------- moving round it ----------

export const circle = (r: number): readonly BodyPart[] => [{ x: 0, y: 0, r }];

/** Distance a body part must keep from a footprint: its radius, or a little more than now while it is being eased out. */
const keep = (s: Solid, from: Vec2, b: BodyPart): number => Math.min(b.r, probe(s, from.x + b.x, from.y + b.y) + EASE_OUT * DT);

/** Move `p` out of every footprint it may not be in. False when things on both sides leave no room. */
function settle(near: readonly Solid[], from: Vec2, p: { x: number; y: number }, body: readonly BodyPart[]): boolean {
  for (let pass = 0; pass < 6; pass++) {
    let ok = true;
    for (const s of near) for (const b of body) {
      const need = keep(s, from, b);
      const d = probe(s, p.x + b.x, p.y + b.y);
      if (d >= need - EPS) continue;
      p.x += hit.nx * (need - d);
      p.y += hit.ny * (need - d);
      ok = false;
    }
    if (ok) return true;
  }
  return near.every((s) => body.every((b) => probe(s, p.x + b.x, p.y + b.y) >= keep(s, from, b) - 1e-3));
}

/**
 * Where a step from `from` to `to` ends with the footprints in the way. Returns `to` itself when nothing is.
 * Without a `goal` (the player's own steering) walking straight at a wall stops, and any slant glides along it.
 * With a `goal` the mover finds its own way round, on the side that is shorter.
 */
export function slide(solids: readonly Solid[], from: Vec2, to: Vec2, body: readonly BodyPart[], goal?: Vec2): Vec2 {
  let size = 0;
  for (const b of body) size = Math.max(size, Math.hypot(b.x, b.y) + b.r);
  const near = solids.filter((s) => Math.hypot(s.x - to.x, s.y - to.y) < s.reach + size + 0.3);
  if (near.length === 0) return to;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  let best: Vec2 | null = null;
  let bestGain = -1;
  let blocked = false;
  for (const s of near) for (const b of body) {
    const need = keep(s, from, b);
    if (probe(s, to.x + b.x, to.y + b.y) >= need - EPS) continue;
    blocked = true;
    const { nx, ny } = hit;
    const into = dx * nx + dy * ny;
    let tx = dx - nx * into;
    let ty = dy - ny * into;
    // Nobody means to stop at a thin post: even the player steps round it.
    if ((goal || s.reach <= POST[2]) && len > EPS) {
      // Pass on the side of the line to the goal that has less of the building in the way.
      const vx = goal ? goal.x - from.x : dx;
      const vy = goal ? goal.y - from.y : dy;
      const facing = (nx * vx + ny * vy) / Math.max(EPS, Math.hypot(vx, vy));
      const side = shortSide(s, from.x + b.x, from.y + b.y, vx, vy);
      const turn = (facing < -0.3 ? facing * side : nx * vy - ny * vx) >= 0 ? 1 : -1;
      tx = -ny * turn * len;
      ty = nx * turn * len;
    } else if (into < 0 && len > EPS) {
      // Glancing contact keeps most of the speed, so corners and curves never feel sticky.
      const k = 2 - Math.min(1, Math.hypot(tx, ty) / len);
      tx *= k;
      ty *= k;
    }
    const p = { x: from.x + tx, y: from.y + ty };
    // Stay in touch with the surface instead of hopping off it and back.
    const d = probe(s, p.x + b.x, p.y + b.y);
    p.x += hit.nx * (need - d);
    p.y += hit.ny * (need - d);
    if (!settle(near, from, p, body)) continue;
    const gain = Math.hypot(p.x - from.x, p.y - from.y);
    if (gain > bestGain) {
      bestGain = gain;
      best = p;
    }
  }
  if (!blocked) return to;
  if (best) return best;
  const out = { x: from.x, y: from.y };
  return settle(near, from, out, body) ? out : { x: from.x, y: from.y };
}

/** The footprint a circle at `p` is deepest in, or null. */
export function bumps(solids: readonly Solid[], p: Vec2, r: number): { readonly solid: Solid; readonly depth: number } | null {
  let solid: Solid | null = null;
  let depth = 0;
  for (const s of solids) {
    const d = r - probe(s, p.x, p.y);
    if (d <= depth) continue;
    depth = d;
    solid = s;
  }
  return solid && { solid, depth };
}

/** The nearest free spot for something of radius `r`. For places people are sent to, not for moving them. */
export function pushedOut(solids: readonly Solid[], p: Vec2, r: number): Vec2 {
  if (clearance(solids, p) >= r) return p;
  const out = { x: p.x, y: p.y };
  for (let pass = 0; pass < 8; pass++) for (const s of solids) {
    const d = probe(s, out.x, out.y);
    if (d >= r - EPS) continue;
    out.x += hit.nx * (r - d);
    out.y += hit.ny * (r - d);
  }
  return out;
}

/** True when `spot` is covered by something solid that a body of radius `r` at `p` is touching. */
export function touches(solids: readonly Solid[], spot: Vec2, p: Vec2, r: number): boolean {
  return solids.some((s) => probe(s, spot.x, spot.y) < 0 && probe(s, p.x, p.y) <= r + TOUCH);
}

/** The straight way from a to b keeps clear of every footprint. */
export function wayClear(solids: readonly Solid[], a: Vec2, b: Vec2, r: number): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.2));
  for (let i = 0; i <= n; i++) {
    const x = a.x + ((b.x - a.x) * i) / n;
    const y = a.y + ((b.y - a.y) * i) / n;
    for (const s of solids) if (probe(s, x, y) < r - 0.06) return false;
  }
  return true;
}

const tiles = new WeakMap<readonly Solid[], Set<number>>();
/** Tiles (row-major index) whose middle nobody can stand on, for finding a way by tiles. */
export function coveredTiles(solids: readonly Solid[], width: number): ReadonlySet<number> {
  let out = tiles.get(solids);
  if (out) return out;
  out = new Set();
  for (const s of solids) {
    const m = s.reach + 0.3;
    for (let y = Math.floor(s.y - m); y <= Math.floor(s.y + m); y++) for (let x = Math.floor(s.x - m); x <= Math.floor(s.x + m); x++) {
      if (x >= 0 && x < width && probe(s, x + 0.5, y + 0.5) < 0.3) out.add(y * width + x);
    }
  }
  tiles.set(solids, out);
  return out;
}
