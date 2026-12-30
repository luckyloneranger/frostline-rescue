// OWNER: sim-survival
// Spec 5.8, 5.11, 5.12, update-order steps 6, 9, 10, 11: rescue/followers, furnace & warmth,
// weather & snow drift, condition/collapse/recovery.
//
// Deterministic: every system is a pure function of (state, ctx). No wall-clock time, no
// Math.random; iteration is always in authored survivor order and fixed neighbour order.
//
// Design choices where the spec is silent (documented in docs/contract-requests/sim-survival.md):
// - Outside both warm zones, condition declines only during the blizzard (mild or severe per
//   level severity). Calm, forecast and cleared weather do not drain condition.
// - A collapsed character revives at REVIVE_FRACTION of max condition. The player and survivors
//   recover in the inner zone; a collapsed player also recovers slowly wherever no cold loss applies.
// - "Hold position" means the player is inside the interaction radius with zero movement intent.
//   The warm-hold timer pauses (not resets) while the player moves inside the radius.
// - The retry checkpoint is requested on the last forecast tick, so the checkpoint is the state
//   immediately before the blizzard begins.
import { START_BLIZZARD_TARGET } from '../actions';
import type { SystemContext, SimSystem } from '../context';
import { circle, coveredTiles, FOLK_RADIUS, furnaceRadius, slide, solidsOf, wayClear } from '../footprints';
import type { GameState, MutVec2, SurvivorState } from '../state';
import { finaleWaits, startFinale } from '../finale';
import { emberGlow, escaping, exposureOf, playerLossPerSec, stepBlackout, stepCoalSupply, stepFreezing, warmHoldSec } from '../exposure';
import { activePortableHeaters } from '../portable-heater';
import { campRadius, litHeaters, requirementMet, warmRadii } from '../snapshot';

type LevelData = SystemContext['level'];

/** Collapsed characters stand up again at this fraction of max condition. */
export const REVIVE_FRACTION = 0.25;
/** Followers walk slightly faster than the player so they keep up. */
export const FOLLOW_SPEED_FACTOR = 1.1;
/** Trailing distance from the player for the first follower, plus spacing per extra follower. */
export const FOLLOW_BASE_DISTANCE = 0.8;
export const FOLLOW_SPACING = 0.6;
/** First wind drift after blizzard start, then repeated every interval (simulated seconds). */
export const DRIFT_FIRST_SEC = 5;
export const DRIFT_INTERVAL_SEC = 10;
/** Depth the wind deposits on cleared drift tiles ("shallow snow"). */
export const DRIFT_DEPTH = 1;

export type WarmZone = 'inner' | 'outer' | 'outside';

const ticksFor = (sec: number, dt: number): number => Math.max(1, Math.round(sec / dt));
const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

/** Which furnace zone a position is in (uses the shrinking radii from the snapshot helper). */
export function zoneAt(state: GameState, ctx: SystemContext, pos: { x: number; y: number }): WarmZone {
  if (escaping(state, ctx.level)) return 'outer';
  const { inner, outer } = warmRadii(state, ctx.balance);
  const d = dist(pos, ctx.level.camp);
  if ((inner > 0 && d <= inner) || emberGlow(state, ctx.level, ctx.balance, pos)) return 'inner';
  let zone: WarmZone = outer > 0 && d <= outer ? 'outer' : 'outside';
  // Additive (Level 3, FR-09): remote heaters add their own warm zones.
  for (const h of litHeaters(state, ctx.level, ctx.balance)) {
    const hd = dist(pos, h);
    if (hd <= h.inner) return 'inner';
    if (hd <= h.outer) zone = 'outer';
  }
  // Additive (P2, FR-16): placed portable heaters.
  for (const h of activePortableHeaters(state, ctx.level, ctx.balance)) {
    const hd = dist(pos, h);
    if (hd <= h.inner) return 'inner';
    if (hd <= h.outer) zone = 'outer';
  }
  return zone;
}

/** Condition loss per second outside both zones for the current weather. */
export function outsideLossPerSec(state: GameState, ctx: SystemContext): number {
  if (state.weather.stage !== 'blizzard') return 0;
  return ctx.level.weather.severity === 'severe' ? ctx.balance.cold.severeLossPerSec : ctx.balance.cold.mildLossPerSec;
}

/** Condition change per second for a character standing in `zone` (spec 5.11). */
export function conditionRatePerSec(state: GameState, ctx: SystemContext, zone: WarmZone): number {
  if (zone === 'inner') return ctx.balance.cold.innerRecoveryPerSec;
  if (zone === 'outer') return 0;
  return -outsideLossPerSec(state, ctx);
}

// ---------- grid helpers ----------

function walkable(level: LevelData, tx: number, ty: number): boolean {
  if (tx < 0 || ty < 0 || tx >= level.width || ty >= level.height) return false;
  return (level.collision[ty]?.[tx] ?? '#') === '.';
}

function snowAt(state: GameState, level: LevelData, tx: number, ty: number): number {
  if (tx < 0 || ty < 0 || tx >= level.width || ty >= level.height) return 0;
  return state.snow[ty * level.width + tx] ?? 0;
}

const NEIGHBOURS: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Straight segment a->b crosses only walkable tiles (sampled every 0.2 tiles). */
function lineClear(level: LevelData, a: MutVec2, b: { x: number; y: number }): boolean {
  const d = dist(a, b);
  const steps = Math.max(1, Math.ceil(d / 0.2));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    if (!walkable(level, Math.floor(a.x + (b.x - a.x) * t), Math.floor(a.y + (b.y - a.y) * t))) return false;
  }
  return true;
}

/** BFS over walkable tiles; returns the centre of the first tile on the path, or null if unreachable. */
function nextPathTile(level: LevelData, from: MutVec2, to: { x: number; y: number }, avoid?: ReadonlySet<number>): { x: number; y: number } | null {
  const fx = Math.floor(from.x);
  const fy = Math.floor(from.y);
  const tx = Math.floor(to.x);
  const ty = Math.floor(to.y);
  if (fx === tx && fy === ty) return { x: to.x, y: to.y };
  if (!walkable(level, tx, ty)) return null;
  const w = level.width;
  const parent = new Int32Array(w * level.height).fill(-2);
  const start = fy * w + fx;
  const goal = ty * w + tx;
  parent[start] = -1;
  const queue: number[] = [start];
  for (let qi = 0; qi < queue.length; qi++) {
    const cur = queue[qi]!;
    if (cur === goal) break;
    const cx = cur % w;
    const cy = (cur - cx) / w;
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!walkable(level, nx, ny)) continue;
      const ni = ny * w + nx;
      if (parent[ni] !== -2 || (ni !== goal && avoid?.has(ni))) continue;
      parent[ni] = cur;
      queue.push(ni);
    }
  }
  if (parent[goal] === -2) return null;
  let step = goal;
  while (parent[step] !== start && parent[step] !== -1) step = parent[step]!;
  const sx = step % w;
  return { x: sx + 0.5, y: (step - sx) / w + 0.5 };
}

/** Nearest walkable, fully cleared tile centre (BFS, fixed neighbour order). Falls back to current pos. */
function nearestSafeTile(state: GameState, level: LevelData, from: MutVec2): { x: number; y: number } {
  const w = level.width;
  const fx = Math.min(w - 1, Math.max(0, Math.floor(from.x)));
  const fy = Math.min(level.height - 1, Math.max(0, Math.floor(from.y)));
  const seen = new Uint8Array(w * level.height);
  const start = fy * w + fx;
  seen[start] = 1;
  const queue: number[] = [start];
  for (let qi = 0; qi < queue.length; qi++) {
    const cur = queue[qi]!;
    const cx = cur % w;
    const cy = (cur - cx) / w;
    if (walkable(level, cx, cy) && snowAt(state, level, cx, cy) === 0) {
      if (cur === start) return { x: from.x, y: from.y };
      return { x: cx + 0.5, y: cy + 0.5 };
    }
    for (const [dx, dy] of NEIGHBOURS) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= level.height) continue;
      const ni = ny * w + nx;
      if (seen[ni]) continue;
      seen[ni] = 1;
      queue.push(ni);
    }
  }
  return { x: from.x, y: from.y };
}

function moveToward(pos: MutVec2, target: { x: number; y: number }, maxStep: number): void {
  const d = dist(pos, target);
  if (d <= maxStep || d === 0) {
    pos.x = target.x;
    pos.y = target.y;
    return;
  }
  pos.x += ((target.x - pos.x) / d) * maxStep;
  pos.y += ((target.y - pos.y) / d) * maxStep;
}

function playerHolding(state: GameState): boolean {
  return state.player.intent.x === 0 && state.player.intent.y === 0;
}

function escortCount(state: GameState): number {
  let n = 0;
  for (const s of state.survivors) if (s.status === 'following' || s.status === 'warming') n++;
  return n;
}

function separate(state: GameState, ctx: SystemContext, s: SurvivorState): void {
  const safe = nearestSafeTile(state, ctx.level, s.pos);
  s.pos.x = safe.x;
  s.pos.y = safe.y;
  s.status = 'separated';
  s.timerTicks = 0;
  ctx.emit({ type: 'SurvivorSeparated', survivorId: s.id });
}

function startResting(ctx: SystemContext, s: SurvivorState): void {
  s.status = 'resting';
  s.timerTicks = 0;
  ctx.emit({ type: 'SurvivorRescued', survivorId: s.id });
}

function moveFollower(state: GameState, ctx: SystemContext, s: SurvivorState, rank: number): void {
  const p = state.player.pos;
  const d = dist(s.pos, p);
  if (d > ctx.balance.rescue.separationDistance) {
    separate(state, ctx, s);
    return;
  }
  const trail = FOLLOW_BASE_DISTANCE + FOLLOW_SPACING * rank;
  const depth = snowAt(state, ctx.level, Math.floor(s.pos.x), Math.floor(s.pos.y));
  const speed =
    ctx.balance.player.moveSpeed * FOLLOW_SPEED_FACTOR * (depth > 0 ? ctx.balance.player.deepSnowSpeedFactor : 1);
  const maxStep = speed * ctx.dt;
  const solids = solidsOf(state, ctx.level);
  if (lineClear(ctx.level, s.pos, p) && wayClear(solids, s.pos, p, FOLK_RADIUS)) {
    stepRound(state, ctx, s, p, d > trail ? Math.min(maxStep, d - trail) : 0);
    return;
  }
  // By tiles round buildings, or squeezing past one where only a narrow lane is left.
  const next = nextPathTile(ctx.level, s.pos, p, coveredTiles(solids, ctx.level.width)) ?? nextPathTile(ctx.level, s.pos, p);
  if (!next) {
    separate(state, ctx, s);
    return;
  }
  stepRound(state, ctx, s, next, maxStep);
}

const FOLK = circle(FOLK_RADIUS);

/** One step toward `target`, round whatever is built in between. */
function stepRound(state: GameState, ctx: SystemContext, s: SurvivorState, target: { x: number; y: number }, maxStep: number): void {
  const to = { x: s.pos.x, y: s.pos.y };
  if (maxStep > 0) moveToward(to, target, maxStep);
  const at = slide(solidsOf(state, ctx.level), s.pos, to, FOLK, target);
  if (at !== to && !walkable(ctx.level, Math.floor(at.x), Math.floor(at.y))) return;
  s.pos.x = at.x;
  s.pos.y = at.y;
}

// ---------- step 6: followers ----------

/** Step 6: survivor warming, following, separation (follower navigation). */
export const stepFollowers: SimSystem = (state, ctx) => {
  const { rescue, player: pb } = ctx.balance;
  const recoveryTicks = ticksFor(rescue.recoverySec, ctx.dt);
  const reviveAt = pb.conditionMax * REVIVE_FRACTION;
  const player = state.player;
  let rank = 0;

  for (const s of state.survivors) {
    const holdTicks = ticksFor(warmHoldSec(ctx.balance, s), ctx.dt);
    const near = !player.collapsed && dist(s.pos, player.pos) <= rescue.interactRadius;
    switch (s.status) {
      case 'hidden': {
        // Reveal is normally done by the terrain module (step 4); this is an idempotent fallback.
        if (snowAt(state, ctx.level, Math.floor(s.pos.x), Math.floor(s.pos.y)) === 0) {
          s.status = 'stranded';
          ctx.emit({ type: 'SurvivorFound', survivorId: s.id });
        }
        break;
      }
      case 'stranded':
      case 'collapsed': {
        if (s.status === 'collapsed' && zoneAt(state, ctx, s.pos) === 'inner') break; // recovers on its own
        if (near && escortCount(state) < pb.followerCapacity) {
          s.status = 'warming';
          s.timerTicks = playerHolding(state) ? 1 : 0;
          ctx.emit({ type: 'SurvivorWarmingStarted', survivorId: s.id });
          if (s.timerTicks >= holdTicks) finishWarming(ctx, s, reviveAt);
        }
        break;
      }
      case 'warming': {
        if (!near) {
          s.status = s.condition <= 0 && !s.froze ? 'collapsed' : 'stranded';
          s.timerTicks = 0;
          break;
        }
        if (playerHolding(state)) s.timerTicks += 1;
        if (s.timerTicks >= holdTicks) finishWarming(ctx, s, reviveAt);
        break;
      }
      case 'following': {
        moveFollower(state, ctx, s, rank);
        if (s.status === 'following') {
          rank++;
          // Rescue registers when the follower reaches camp, lit or cold (usability fix).
          // A cold furnace is solid too: whoever trails a player standing against it has arrived.
          const beside = state.camp.buildings.furnace > 0 ? furnaceRadius(state.camp.buildings.furnace) + FOLLOW_BASE_DISTANCE + 0.8 : 0;
          if (dist(s.pos, ctx.level.camp) <= Math.max(campRadius(state, ctx.balance), beside)) startResting(ctx, s);
        }
        break;
      }
      case 'separated': {
        stepRound(state, ctx, s, s.pos, 0);
        if (near && escortCount(state) < pb.followerCapacity) {
          s.status = 'following';
          s.timerTicks = 0;
        }
        break;
      }
      case 'resting': {
        stepRound(state, ctx, s, s.pos, 0); // a building may go up where they sat down
        s.timerTicks += 1;
        if (s.timerTicks >= recoveryTicks) {
          s.status = 'worker';
          s.timerTicks = 0;
          s.condition = pb.conditionMax;
          ctx.emit({ type: 'SurvivorRecovered', survivorId: s.id });
        }
        break;
      }
      case 'worker':
        break; // worker navigation belongs to sim-base-flow
    }
  }
};

function finishWarming(ctx: SystemContext, s: SurvivorState, reviveAt: number): void {
  const wasCollapsed = s.condition <= 0 && !s.froze;
  if (s.froze) s.froze = 'thawed';
  s.status = 'following';
  s.timerTicks = 0;
  if (s.condition < reviveAt) s.condition = reviveAt;
  if (wasCollapsed) ctx.emit({ type: 'SurvivorRecovered', survivorId: s.id });
}

// ---------- step 9: furnace ----------

/** Step 9: furnace fuel burn, low-fuel thresholds, warm-zone shrink. */
export const stepFurnace: SimSystem = (state, ctx) => {
  const camp = state.camp;
  const level = camp.buildings.furnace;
  const lvl = ctx.balance.furnace.levels[level];
  if (level <= 0 || !lvl) {
    camp.fuelOutTicks = 0;
    camp.lowFuelAnnounced = -1;
    return;
  }
  if (camp.fuel > 0) {
    const mult = state.weather.stage === 'blizzard' ? ctx.balance.furnace.blizzardBurnMultiplier : 1;
    // Additive (Level 3): each lit heater burns furnace level 1 fuel from the same supply.
    const heaterBurn = litHeaters(state, ctx.level, ctx.balance).length * (ctx.balance.furnace.levels[1]?.burnPerSec ?? 0);
    const next = camp.fuel - (lvl.burnPerSec + heaterBurn) * mult * ctx.dt;
    camp.fuel = next < 1e-9 ? 0 : next;
  }
  if (camp.fuel > 0) {
    camp.fuelOutTicks = 0;
  } else {
    camp.fuelOutTicks += 1;
    if (camp.fuelOutTicks === 1) ctx.emit({ type: 'FurnaceOut' });
  }

  // Escalating low-fuel feedback (thresholds descending, e.g. 0.3, 0.15, 0.05).
  const ratio = lvl.maxFuel > 0 ? camp.fuel / lvl.maxFuel : 0;
  const thresholds = ctx.balance.furnace.lowFuelThresholds;
  let reached = -1;
  for (let i = 0; i < thresholds.length; i++) if (ratio <= thresholds[i]!) reached = i;
  if (reached > camp.lowFuelAnnounced) {
    ctx.emit({ type: 'FuelLow', threshold: thresholds[reached]! });
    camp.lowFuelAnnounced = reached;
  } else if (reached < camp.lowFuelAnnounced) {
    camp.lowFuelAnnounced = reached; // refuelled: re-arm higher thresholds
  }
};

// ---------- step 10: weather ----------

function driftSnow(state: GameState, ctx: SystemContext): void {
  const level = ctx.level;
  const tiles: { x: number; y: number }[] = [];
  for (const t of level.weather.driftTiles) {
    const tx = Math.floor(t.x);
    const ty = Math.floor(t.y);
    if (!walkable(level, tx, ty)) continue;
    if (snowAt(state, level, tx, ty) !== 0) continue;
    if (zoneAt(state, ctx, { x: tx + 0.5, y: ty + 0.5 }) === 'inner') continue; // warmth keeps camp clear
    state.snow[ty * level.width + tx] = DRIFT_DEPTH;
    tiles.push({ x: tx, y: ty });
  }
  if (tiles.length > 0) ctx.emit({ type: 'SnowDrifted', tiles });
}

/** Step 10: forecast/blizzard timeline and snow deposition. */
export const stepWeather: SimSystem = (state, ctx) => {
  const w = state.weather;
  const def = ctx.level.weather;
  switch (w.stage) {
    case 'calm': {
      if (def.forecastAfterObjectives.every((id) => requirementMet(state, id))) {
        w.stage = 'forecast';
        w.ticksRemaining = ticksFor(def.forecastSec, ctx.dt);
        ctx.emit({ type: 'ForecastStarted', blizzardInSec: def.forecastSec });
        if (w.ticksRemaining <= 1) ctx.requestCheckpoint();
      }
      break;
    }
    case 'forecast': {
      // Only the explicit target: an untargeted press (Space at camp) means "feed the furnace".
      const early = ctx.actions.some((a) => a.type === 'CONTEXT_ACTION' && a.targetId === START_BLIZZARD_TARGET);
      if (w.ticksRemaining <= 1) {
        // The checkpoint was stored at the end of the previous tick; the finale starts now.
        if (ctx.level.finale && ctx.balance.finale) {
          startFinale(state, ctx);
          break;
        }
        w.stage = 'blizzard';
        w.ticksRemaining = ticksFor(def.blizzardSec, ctx.dt);
        state.phase = 'blizzard';
        ctx.emit({ type: 'BlizzardStarted', durationSec: def.blizzardSec });
        break;
      }
      if (finaleWaits(state, ctx) && (early || w.ticksRemaining <= 2)) break; // the sled leaves from the fire
      if (early) w.ticksRemaining = 1;
      else w.ticksRemaining -= 1;
      if (w.ticksRemaining <= 1) ctx.requestCheckpoint();
      break;
    }
    case 'blizzard': {
      const total = ticksFor(def.blizzardSec, ctx.dt);
      w.ticksRemaining -= 1;
      const elapsed = total - w.ticksRemaining;
      const first = ticksFor(DRIFT_FIRST_SEC, ctx.dt);
      const interval = ticksFor(DRIFT_INTERVAL_SEC, ctx.dt);
      if (elapsed >= first && (elapsed - first) % interval === 0) driftSnow(state, ctx);
      if (w.ticksRemaining <= 0) {
        w.ticksRemaining = 0;
        w.stage = 'cleared';
        if (state.phase === 'blizzard') state.phase = 'playing';
        ctx.emit({ type: 'BlizzardEnded' });
      }
      break;
    }
    case 'finale': // see finale.ts
    case 'cleared':
      break;
  }
};

// ---------- step 11: condition ----------

function clampCondition(v: number, max: number): number {
  return v < 0 ? 0 : v > max ? max : v;
}

/** Step 11: condition, collapse and recovery for player and survivors. */
export const stepCondition: SimSystem = (state, ctx) => {
  const max = ctx.balance.player.conditionMax;
  const reviveAt = max * REVIVE_FRACTION;
  const dt = ctx.dt;

  // Player.
  const p = state.player;
  const pZone = zoneAt(state, ctx, p.pos);
  const cold = exposureOf(ctx.level, ctx.balance);
  const base = conditionRatePerSec(state, ctx, pZone);
  const pRate = cold && pZone === 'outside' ? -playerLossPerSec(cold, -base) : base;
  const before = p.condition;
  if (p.collapsed) {
    const recover = pZone === 'inner' ? ctx.balance.cold.innerRecoveryPerSec : pRate >= 0 ? ctx.balance.cold.mildLossPerSec : 0;
    p.condition = clampCondition(p.condition + recover * dt, max);
    if (p.condition >= reviveAt) p.collapsed = false;
  } else {
    p.condition = clampCondition(p.condition + pRate * dt, max);
    if (p.condition <= 0) {
      p.collapsed = true;
      ctx.emit({ type: 'PlayerCollapsed' });
    } else if (cold && before >= cold.chilledBelow && p.condition < cold.chilledBelow) ctx.emit({ type: 'PlayerChilled' });
  }
  if (cold) {
    stepBlackout(state, ctx, cold, pZone === 'inner');
    stepFreezing(state, ctx, cold);
    stepCoalSupply(state, ctx);
  }

  // Survivors.
  for (const s of state.survivors) {
    if (s.status === 'hidden' || s.status === 'stranded' || s.status === 'warming') continue; // waiting / sharing warmth
    const zone = zoneAt(state, ctx, s.pos);
    if (s.status === 'collapsed') {
      if (zone !== 'inner') continue; // needs the player to re-warm them
      s.condition = clampCondition(s.condition + ctx.balance.cold.innerRecoveryPerSec * dt, max);
      if (s.condition >= reviveAt) {
        s.status = 'resting';
        s.timerTicks = 0;
        ctx.emit({ type: 'SurvivorRecovered', survivorId: s.id });
      }
      continue;
    }
    s.condition = clampCondition(s.condition + conditionRatePerSec(state, ctx, zone) * dt, max);
    if (s.condition <= 0) {
      s.status = 'collapsed';
      s.timerTicks = 0;
      ctx.emit({ type: 'SurvivorCollapsed', survivorId: s.id });
    }
  }
};
