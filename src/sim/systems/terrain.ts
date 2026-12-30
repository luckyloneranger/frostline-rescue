// OWNER: sim-terrain-resources
// Spec 5.3, 5.4 and update-order steps 2-4: movement integration with collision, snow depth
// and clearing in a forward arc, and reveal of authored entities on depth-0 tiles.
// Pure functions of (state, ctx); no wall clock, no randomness.
// Contract types are reached through ../context and ../state: the purity check only allows
// single-level relative imports from src/sim (see docs/contract-requests/sim-terrain-resources.md).
import type { EventPayload, SimSystem, SystemContext } from '../context';
import { slide, solidsOf, withoutNotches, type Solid } from '../footprints';
import { heroBody, sledSpeedFactor, steerSled, swerve } from '../sled';
import { escaping, survivorSignalReady } from '../exposure';
import { plough, sledRunSpeed } from '../finale';
import { warmRadii } from '../snapshot';
import type { GameState, MutVec2 } from '../state';

type BalanceConfig = SystemContext['balance'];
type LevelData = SystemContext['level'];
type SnowDepth = Extract<EventPayload, { type: 'SnowDepthReduced' }>['depth'];
/** Mirrors MAX_SNOW_DEPTH in src/contracts/common.ts (spec 5.4). */
const MAX_SNOW_DEPTH = 3;

/** Half-angle of the shovel's forward arc, expressed as cos(60 deg). */
export const CLEAR_ARC_COS = 0.5;
/** Clearing points are tracked in integer milli-points so accumulation is exact. */
export const MILLI = 1000;
const EPS = 1e-9;

const SOLID_CHARS = new Set(['#', '~', 'x']);

export function tileIndex(level: LevelData, x: number, y: number): number {
  return y * level.width + x;
}

export function inBounds(level: LevelData, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < level.width && y < level.height;
}

/** Rock, water, debris and anything outside the map block movement (spec 5.3). */
export function isSolidTile(level: LevelData, x: number, y: number): boolean {
  if (!inBounds(level, x, y)) return true;
  const ch = level.collision[y]?.[x] ?? '.';
  return SOLID_CHARS.has(ch);
}

export function snowDepthAt(state: GameState, level: LevelData, x: number, y: number): SnowDepth {
  if (!inBounds(level, x, y)) return 0;
  return (state.snow[tileIndex(level, x, y)] ?? 0) as SnowDepth;
}

/** Depth 0 = full speed, depth 3 = deepSnowSpeedFactor, linear in between. */
export function snowSpeedFactor(depth: number, balance: BalanceConfig): number {
  const d = Math.max(0, Math.min(MAX_SNOW_DEPTH, depth));
  return 1 - (1 - balance.player.deepSnowSpeedFactor) * (d / MAX_SNOW_DEPTH);
}

/** Effective speed (tiles/sec) at a position: snow slowdown, or warm-path bonus on cleared ground. */
export function movementSpeedAt(state: GameState, level: LevelData, balance: BalanceConfig, pos: MutVec2): number {
  const tx = Math.floor(pos.x);
  const ty = Math.floor(pos.y);
  const depth = snowDepthAt(state, level, tx, ty);
  let speed = balance.player.moveSpeed * snowSpeedFactor(depth, balance);
  if (depth === 0) {
    const { outer } = warmRadii(state, balance);
    const dist = Math.hypot(pos.x - level.camp.x, pos.y - level.camp.y);
    if (outer > 0 && dist <= outer) speed *= 1 + balance.player.warmPathBonus;
  }
  return speed;
}

/** Deepest overlap of a circle with any solid tile (0 when free). */
export function penetration(level: LevelData, pos: MutVec2, radius: number): number {
  let worst = 0;
  const minX = Math.floor(pos.x - radius);
  const maxX = Math.floor(pos.x + radius);
  const minY = Math.floor(pos.y - radius);
  const maxY = Math.floor(pos.y + radius);
  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      if (!isSolidTile(level, tx, ty)) continue;
      const nx = Math.max(tx, Math.min(pos.x, tx + 1));
      const ny = Math.max(ty, Math.min(pos.y, ty + 1));
      const d = Math.hypot(pos.x - nx, pos.y - ny);
      // Centre inside the tile counts as full penetration.
      const inside = pos.x > tx && pos.x < tx + 1 && pos.y > ty && pos.y < ty + 1;
      const pen = inside ? radius + 1 : radius - d;
      if (pen > worst + EPS) worst = pen;
    }
  }
  return worst > EPS ? worst : 0;
}

/**
 * A candidate position is accepted when it is collision-free, or when the player is already
 * overlapping and the move does not deepen the overlap. This guarantees the player can never
 * be trapped between colliders (spec 5.3).
 */
function acceptable(level: LevelData, cand: MutVec2, radius: number, current: number): boolean {
  const p = penetration(level, cand, radius);
  return p === 0 || (current > 0 && p <= current + EPS);
}

/**
 * Integrate one step of movement with axis-separated sliding collision. Returns the new position.
 * P1 additive: `direction` overrides the intent (sled steering) and `speedFactor` scales speed;
 * both default to the P0 behaviour. Buildings and props (footprints.ts) are slid round, and someone
 * caught inside one is eased out even while standing still.
 */
export function integrateMovement(
  state: GameState,
  level: LevelData,
  balance: BalanceConfig,
  dt: number,
  direction?: MutVec2,
  speedFactor = 1,
): MutVec2 {
  const p = state.player;
  const ix = direction ? direction.x : p.intent.x;
  const iy = direction ? direction.y : p.intent.y;
  const mag = Math.hypot(ix, iy);
  const solids = solidsOf(state, level);
  if (mag <= EPS) return aroundSolids(state, level, balance, solids, { x: p.pos.x, y: p.pos.y });
  const scale = mag > 1 ? 1 / mag : 1;
  const speed = movementSpeedAt(state, level, balance, p.pos) * speedFactor;
  const dx = ix * scale * speed * dt;
  const dy = iy * scale * speed * dt;
  const r = balance.player.collisionRadius;
  const current = penetration(level, p.pos, r);
  const candidates: MutVec2[] = [
    { x: p.pos.x + dx, y: p.pos.y + dy },
    { x: p.pos.x + dx, y: p.pos.y },
    { x: p.pos.x, y: p.pos.y + dy },
  ];
  for (const c of candidates) if (acceptable(level, c, r, current)) return aroundSolids(state, level, balance, solids, c);
  return aroundSolids(state, level, balance, solids, { x: p.pos.x, y: p.pos.y });
}

/** A step that is free of rock and water, bent round whatever is built there. */
function aroundSolids(state: GameState, level: LevelData, balance: BalanceConfig, solids: readonly Solid[], to: MutVec2): MutVec2 {
  const from = state.player.pos;
  const r = balance.player.collisionRadius;
  const current = penetration(level, from, r);
  const run = escaping(state, level);
  // The racing sled finds its own way round: a dead stop against a hut would only be unfair.
  const a = state.player.sled?.headingRad ?? 0;
  const goal = run ? { x: from.x + Math.cos(a) * 6, y: from.y + Math.sin(a) * 6 } : undefined;
  const body = heroBody(state, r, run);
  // Where the whole sled does not fit, the hero alone still gets through.
  for (const parts of body.length > 1 ? [body, body.slice(0, 1)] : [body]) {
    const at = slide(run ? withoutNotches(solids) : solids, from, to, parts, goal);
    if (at === to) return to;
    if ((at.x !== from.x || at.y !== from.y) && acceptable(level, at, r, current)) return { x: at.x, y: at.y };
  }
  return { x: from.x, y: from.y };
}

/** Step 2: resolve movement intent and collisions. */
export const stepMovement: SimSystem = (state, ctx) => {
  if (state.player.collapsed) {
    // Someone lying where a building goes up is moved out of it too.
    const p = state.player.pos;
    const out = aroundSolids(state, ctx.level, ctx.balance, solidsOf(state, ctx.level), { x: p.x, y: p.y });
    p.x = out.x;
    p.y = out.y;
    return;
  }
  // P1 sled: while attached, travel follows a heading that turns at a limited rate.
  const run = sledRunSpeed(state, ctx.level, ctx.balance);
  if (run !== null) swerve(state, withoutNotches(solidsOf(state, ctx.level)));
  const steered = steerSled(state, ctx.balance, ctx.dt, run === null ? undefined : ctx.balance.finale?.sledTurnRate);
  const next = steered
    ? integrateMovement(state, ctx.level, ctx.balance, ctx.dt, steered, run === null ? sledSpeedFactor(state, ctx.balance) : run / movementSpeedAt(state, ctx.level, ctx.balance, state.player.pos))
    : integrateMovement(state, ctx.level, ctx.balance, ctx.dt);
  state.player.pos.x = next.x;
  state.player.pos.y = next.y;
};

/** Tiles inside the forward clearing arc, in row-major order (deterministic). */
export function tilesInClearArc(level: LevelData, balance: BalanceConfig, pos: MutVec2, facing: MutVec2): number[] {
  const r = balance.player.clearRadius;
  const fm = Math.hypot(facing.x, facing.y);
  const fx = fm > EPS ? facing.x / fm : 0;
  const fy = fm > EPS ? facing.y / fm : 1;
  const out: number[] = [];
  const minX = Math.max(0, Math.floor(pos.x - r));
  const maxX = Math.min(level.width - 1, Math.floor(pos.x + r));
  const minY = Math.max(0, Math.floor(pos.y - r));
  const maxY = Math.min(level.height - 1, Math.floor(pos.y + r));
  const ownX = Math.floor(pos.x);
  const ownY = Math.floor(pos.y);
  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      if (tx === ownX && ty === ownY) {
        out.push(tileIndex(level, tx, ty));
        continue;
      }
      // Nearest point of the tile within the clear radius.
      const nx = Math.max(tx, Math.min(pos.x, tx + 1));
      const ny = Math.max(ty, Math.min(pos.y, ty + 1));
      if (Math.hypot(pos.x - nx, pos.y - ny) > r + EPS) continue;
      // Tile centre inside the forward arc.
      const cx = tx + 0.5 - pos.x;
      const cy = ty + 0.5 - pos.y;
      const cm = Math.hypot(cx, cy);
      if (cm <= EPS || (cx * fx + cy * fy) / cm >= CLEAR_ARC_COS - EPS) out.push(tileIndex(level, tx, ty));
    }
  }
  return out;
}

/** Clearing milli-points applied to each arc tile per step at the given shovel level. */
export function clearMilliPerStep(balance: BalanceConfig, shovelLevel: number, dt: number): number {
  const table = balance.player.clearPowerPerSec;
  const idx = Math.max(0, Math.min(table.length - 1, shovelLevel - 1));
  const perSec = table[idx] ?? 0;
  return Math.round(perSec * dt * MILLI);
}

/** Step 3: apply snow clearing in the forward arc (automatic while moving or facing snow). */
export const stepSnowClearing: SimSystem = (state, ctx) => {
  const p = state.player;
  if (p.collapsed) return;
  const { level, balance } = ctx;
  plough(state, ctx);
  const power = clearMilliPerStep(balance, p.shovelLevel, ctx.dt);
  const perLayer = Math.max(1, Math.round(balance.player.snowPointsPerLayer * MILLI));
  if (power <= 0) return;
  for (const idx of tilesInClearArc(level, balance, p.pos, p.facing)) {
    const tx = idx % level.width;
    const ty = (idx - tx) / level.width;
    if (isSolidTile(level, tx, ty)) continue;
    let depth = state.snow[idx] ?? 0;
    const key = String(idx);
    if (depth <= 0) {
      if (key in p.clearProgress) delete p.clearProgress[key];
      continue;
    }
    let acc = (p.clearProgress[key] ?? 0) + power;
    while (acc >= perLayer && depth > 0) {
      acc -= perLayer;
      depth -= 1;
      state.snow[idx] = depth;
      ctx.emit({ type: 'SnowDepthReduced', x: tx, y: ty, depth: depth as SnowDepth });
    }
    if (depth <= 0) delete p.clearProgress[key];
    else p.clearProgress[key] = acc;
  }
};

/**
 * Step 4: reveal authored entities on depth-0 tiles. Resources become collectable; hidden
 * survivors become stranded (after their signalAfter prerequisite). Reveals are authored data,
 * never randomised (spec 5.4). Re-checked every step, so deferred reveals fire once ready.
 */
export const stepReveal: SimSystem = (state, ctx) => {
  const { level } = ctx;
  const byTile = new Map<number, string[]>();
  const found: string[] = [];
  const mark = (pos: MutVec2, id: string) => {
    const idx = tileIndex(level, Math.floor(pos.x), Math.floor(pos.y));
    const list = byTile.get(idx) ?? [];
    list.push(id);
    byTile.set(idx, list);
  };
  const clearAt = (pos: MutVec2) => {
    const tx = Math.floor(pos.x);
    const ty = Math.floor(pos.y);
    return inBounds(level, tx, ty) && (state.snow[tileIndex(level, tx, ty)] ?? 0) === 0;
  };
  for (const r of state.resources) {
    if (!r.revealed && clearAt(r.pos)) {
      r.revealed = true;
      mark(r.pos, r.id);
    }
  }
  for (const s of state.survivors) {
    if (s.status === 'hidden' && clearAt(s.pos) && survivorSignalReady(state, level, s.id)) {
      s.status = 'stranded';
      s.timerTicks = 0;
      mark(s.pos, s.id);
      found.push(s.id);
    }
  }
  for (const idx of [...byTile.keys()].sort((a, b) => a - b)) {
    const tx = idx % level.width;
    const ids = byTile.get(idx) ?? [];
    ctx.emit({ type: 'TileRevealed', x: tx, y: (idx - tx) / level.width, entityIds: [...ids].sort() });
  }
  for (const id of found) ctx.emit({ type: 'SurvivorFound', survivorId: id });
};
