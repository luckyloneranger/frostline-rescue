// OWNER: sim-base-flow
// Camp base logic: deposits, the three fixed build pads (furnace, shelter, workshop),
// furnace feeding, worker navigation and the Stoker job. Deterministic; fixed-step only.
import { RESOURCE_TYPES, SIM_TICK_MS, type BuildingType, type LevelData, type ResourceBag } from '../../contracts';
import type { SimSystem, SystemContext } from '../context';
import { bagTotal, campRadius, canAfford, requirementMet } from '../snapshot';
import type { GameState, SurvivorState } from '../state';

/** Distance within which the player counts as standing on a build pad. */
export const PAD_RADIUS = 1;
/** Worker walking speed inside camp, tiles per second. */
export const WORKER_SPEED = 2;

export const secToTicks = (sec: number): number => Math.max(0, Math.round((sec * 1000) / SIM_TICK_MS));
const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

export function addBag(target: ResourceBag, add: ResourceBag): void {
  for (const r of RESOURCE_TYPES) {
    const v = add[r] ?? 0;
    if (v > 0) target[r] = (target[r] ?? 0) + v;
  }
}

export function maxFuel(state: GameState, ctx: SystemContext): number {
  return ctx.balance.furnace.levels[state.camp.buildings.furnace]?.maxFuel ?? 0;
}

/** Player is in the camp deposit area (inner warm zone, never smaller than the campfire's, even when cold). */
export function playerInInnerZone(state: GameState, ctx: SystemContext): boolean {
  if (state.player.collapsed) return false;
  return dist(state.player.pos, ctx.level.camp) <= campRadius(state, ctx.balance);
}

/** Auto-refuel: at camp, stored coal tops the furnace up one unit at a time while fuel is at or below this ratio. */
export const AUTO_REFUEL_RATIO = 0.15;

function hasBuilder(state: GameState): boolean {
  return state.survivors.some((s) => s.status === 'worker' && s.role === 'builder');
}

function workers(state: GameState): SurvivorState[] {
  return state.survivors.filter((s) => s.status === 'worker');
}

/** Slot offsets around camp so workers do not stack. Deterministic by index. */
function workerPost(level: LevelData, index: number): { x: number; y: number } {
  const angle = (index * Math.PI * 2) / 6 + Math.PI / 4;
  return { x: level.camp.x + Math.cos(angle) * 0.9, y: level.camp.y + Math.sin(angle) * 0.9 };
}

/** Step 6 (second half): resting survivors recover into workers; workers walk to their camp post. */
export const stepWorkerNavigation: SimSystem = (state, ctx) => {
  const recoverTicks = secToTicks(ctx.balance.rescue.recoverySec);
  const inner = campRadius(state, ctx.balance);
  for (const s of state.survivors) {
    if (s.status !== 'resting') continue;
    if (dist(s.pos, ctx.level.camp) > inner) continue;
    s.timerTicks += 1;
    if (s.timerTicks >= recoverTicks) {
      s.status = 'worker';
      s.timerTicks = 0;
      s.condition = Math.max(s.condition, ctx.balance.player.conditionMax);
      ctx.emit({ type: 'SurvivorRecovered', survivorId: s.id });
    }
  }
  const step = WORKER_SPEED * ctx.dt;
  workers(state).forEach((s, i) => {
    const post = workerPost(ctx.level, i);
    if (s.role === 'gatherer' && gatherTarget(state, ctx) !== null) return; // walks its own trip (stepGathererJobs)
    const d = dist(s.pos, post);
    if (d <= step) {
      s.pos.x = post.x;
      s.pos.y = post.y;
    } else {
      s.pos.x += ((post.x - s.pos.x) / d) * step;
      s.pos.y += ((post.y - s.pos.y) / d) * step;
    }
  });
};

/** One coal from storage into the furnace when it is low and the player is at camp (no button needed). */
function autoRefuel(state: GameState, ctx: SystemContext): void {
  if (state.camp.buildings.furnace < 1 || !playerInInnerZone(state, ctx)) return;
  const max = maxFuel(state, ctx);
  const coal = state.camp.storage.coal ?? 0;
  if (max <= 0 || coal < 1 || state.camp.fuel > max * AUTO_REFUEL_RATIO || state.camp.fuel + 1 > max) return;
  state.camp.storage.coal = coal - 1;
  state.camp.fuel += 1;
  state.camp.fuelOutTicks = 0;
  ctx.emit({ type: 'FuelAdded', amount: 1 });
}

function feedFurnace(state: GameState, ctx: SystemContext): void {
  if (state.camp.buildings.furnace < 1) return;
  const room = Math.floor(maxFuel(state, ctx) - state.camp.fuel);
  const coal = state.camp.storage.coal ?? 0;
  const amount = Math.min(room, coal);
  if (amount <= 0) return;
  state.camp.storage.coal = coal - amount;
  state.camp.fuel += amount;
  state.camp.fuelOutTicks = 0;
  ctx.emit({ type: 'FuelAdded', amount });
}

/** Integration decision: a new furnace starts with the coal it cost (2) so the camp is not left cold. */
const FURNACE_SEED_FUEL = 2;

function applyBuildEffects(state: GameState, ctx: SystemContext, building: BuildingType, level: number): void {
  if (building === 'furnace') {
    const seed = Math.min(FURNACE_SEED_FUEL, maxFuel(state, ctx)) - state.camp.fuel;
    if (seed > 0) {
      state.camp.fuel += seed;
      state.camp.fuelOutTicks = 0;
      ctx.emit({ type: 'FuelAdded', amount: seed });
    }
  }
  if (building === 'workshop') {
    state.player.shovelLevel = Math.max(state.player.shovelLevel, level + 1);
    const cap = ctx.balance.player.capacityByWorkshop[level];
    if (cap !== undefined) state.player.capacity = Math.max(state.player.capacity, cap);
    ctx.emit({ type: 'ShovelUpgraded', level: state.player.shovelLevel });
  }
}

/** Step 7: deposits in the inner warm zone, furnace feeding, build-pad confirm/spend/assemble. */
export const stepDepositsAndBuild: SimSystem = (state, ctx) => {
  const { level, balance } = ctx;

  // --- actions: ASSIGN_WORKER, furnace feeding, explicit BUILD ---
  const explicitBuild = new Set<string>();
  for (const a of ctx.actions) {
    if (a.type === 'ASSIGN_WORKER') {
      const s = state.survivors.find((x) => x.id === a.survivorId);
      if (s && s.status === 'worker' && s.role !== a.role) {
        s.role = a.role;
        s.timerTicks = 0; // a new role starts its job fresh
        ctx.emit({ type: 'WorkerAssigned', survivorId: s.id, role: a.role });
      }
    } else if (a.type === 'BUILD') {
      explicitBuild.add(a.padId);
    } else if ((a.type === 'CONTEXT_ACTION' || a.type === 'INTERACT') && playerInInnerZone(state, ctx)) {
      // Tap/Space/Enter at camp (no target) or on the furnace pad adds all stored coal that fits.
      const id = a.targetId;
      const pad = id ? level.pads.find((p) => p.id === id) : undefined;
      if (id === undefined || (pad && pad.building === 'furnace')) feedFurnace(state, ctx);
    }
  }

  // --- deposit carried resources (0.4 s in the inner warm zone) ---
  if (playerInInnerZone(state, ctx) && bagTotal(state.player.inventory) > 0) {
    state.camp.depositTicks += 1;
    if (state.camp.depositTicks >= secToTicks(balance.camp.depositSec)) {
      const moved: ResourceBag = {};
      addBag(moved, state.player.inventory);
      addBag(state.camp.storage, moved);
      state.player.inventory = {};
      state.camp.depositTicks = 0;
      ctx.emit({ type: 'ResourcesDeposited', resources: moved });
    }
  } else {
    state.camp.depositTicks = 0;
  }
  autoRefuel(state, ctx);

  // --- build pads ---
  const baseConfirm = secToTicks(balance.camp.buildConfirmSec);
  const confirmNeeded = Math.max(1, hasBuilder(state) ? Math.round(baseConfirm * balance.camp.builderConfirmFactor) : baseConfirm);
  const assembleNeeded = Math.max(1, secToTicks(balance.camp.buildAssembleSec));

  for (const def of level.pads) {
    const ps = state.camp.pads.find((p) => p.id === def.id);
    if (!ps || ps.built) continue;

    if (ps.assembleTicks !== null) {
      ps.assembleTicks -= 1;
      if (ps.assembleTicks <= 0) {
        ps.assembleTicks = null;
        ps.built = true;
        state.camp.buildings[def.building] = Math.max(state.camp.buildings[def.building], def.level);
        applyBuildEffects(state, ctx, def.building, def.level);
        if (def.opensTiles && def.opensTiles.length > 0) {
          const opened = new Set(state.openedTiles ?? []);
          for (const t of def.opensTiles) opened.add(Math.trunc(t.y) * level.width + Math.trunc(t.x));
          state.openedTiles = [...opened].sort((a, b) => a - b);
        }
        ctx.emit({ type: 'BuildingCompleted', padId: def.id, building: def.building, level: def.level });
      }
      continue;
    }

    const unlocked = def.requires.every((id) => requirementMet(state, id)) && state.camp.buildings[def.building] === def.level - 1;
    const ready = unlocked && canAfford(state.camp.storage, def.cost);
    const present = dist(state.player.pos, { x: def.x, y: def.y }) <= PAD_RADIUS && !state.player.collapsed;
    if (!ready || !(present || explicitBuild.has(def.id))) {
      ps.confirmTicks = 0;
      continue;
    }
    ps.confirmTicks = explicitBuild.has(def.id) ? confirmNeeded : ps.confirmTicks + 1;
    if (ps.confirmTicks >= confirmNeeded) {
      for (const r of RESOURCE_TYPES) {
        const c = def.cost[r] ?? 0;
        if (c > 0) state.camp.storage[r] = (state.camp.storage[r] ?? 0) - c;
      }
      addBag(state.camp.spent, def.cost);
      ps.confirmTicks = 0;
      ps.assembleTicks = assembleNeeded;
      ctx.emit({ type: 'BuildStarted', padId: def.id, building: def.building, level: def.level });
    }
  }
};

/** Cook: with a kitchen, turns one stored food into one prepared meal every cookMealSec. */
function stepCookJobs(state: GameState, ctx: SystemContext): void {
  const ticksPerMeal = Math.max(1, secToTicks(ctx.balance.workers.cookMealSec));
  for (const s of workers(state)) {
    if (s.role !== 'cook') continue;
    if (state.camp.buildings.kitchen < 1 || (state.camp.storage.food ?? 0) < 1) {
      s.timerTicks = 0;
      continue;
    }
    s.timerTicks += 1;
    if (s.timerTicks >= ticksPerMeal) {
      s.timerTicks = 0;
      state.camp.storage.food = (state.camp.storage.food ?? 0) - 1;
      state.camp.meals += 1;
    }
  }
}

/** Gatherer reach: revealed nodes within this distance of camp. */
export const GATHER_RADIUS = 6;

/** Nearest revealed node with stock within GATHER_RADIUS of camp; ties keep authored order. */
function gatherTarget(state: GameState, ctx: SystemContext): GameState['resources'][number] | null {
  let best: GameState['resources'][number] | null = null;
  let bestD = Number.POSITIVE_INFINITY;
  for (const r of state.resources) {
    if (!r.revealed || r.remaining <= 0) continue;
    const d = dist(r.pos, ctx.level.camp);
    if (d <= GATHER_RADIUS && d < bestD) {
      best = r;
      bestD = d;
    }
  }
  return best;
}

/**
 * Gatherer (FR-08, spec 5.10): walks out to the nearest revealed node near camp and back over
 * gathererTripSec, then moves 1 unit into camp storage. The walk is the visible world action.
 */
function stepGathererJobs(state: GameState, ctx: SystemContext): void {
  const tripTicks = Math.max(2, secToTicks(ctx.balance.workers.gathererTripSec));
  const half = tripTicks / 2;
  workers(state).forEach((s, i) => {
    if (s.role !== 'gatherer') return;
    const node = gatherTarget(state, ctx);
    if (!node) {
      s.timerTicks = 0;
      return;
    }
    const post = workerPost(ctx.level, i);
    s.timerTicks += 1;
    const tt = s.timerTicks;
    const f = tt <= half ? tt / half : Math.max(0, (tripTicks - tt) / half);
    s.pos.x = post.x + (node.pos.x - post.x) * f;
    s.pos.y = post.y + (node.pos.y - post.y) * f;
    if (tt >= tripTicks) {
      s.timerTicks = 0;
      node.remaining -= 1;
      state.camp.storage[node.resource] = (state.camp.storage[node.resource] ?? 0) + 1;
      ctx.emit({ type: 'ResourcesDeposited', resources: { [node.resource]: 1 } });
    }
  });
}

/** Step 8: worker jobs. Stoker moves coal from storage into the furnace; cook and gatherer as above. */
export const stepWorkerJobs: SimSystem = (state, ctx) => {
  stepCookJobs(state, ctx);
  stepGathererJobs(state, ctx);
  const rate = ctx.balance.workers.stokerCoalPerSec;
  const ticksPerCoal = rate > 0 ? Math.max(1, Math.round(1 / (rate * ctx.dt))) : Number.POSITIVE_INFINITY;
  for (const s of workers(state)) {
    if (s.role !== 'stoker') continue;
    const canWork = state.camp.buildings.furnace > 0 && (state.camp.storage.coal ?? 0) >= 1 && state.camp.fuel + 1 <= maxFuel(state, ctx);
    if (!canWork) {
      s.timerTicks = 0;
      continue;
    }
    s.timerTicks += 1;
    if (s.timerTicks >= ticksPerCoal) {
      s.timerTicks = 0;
      state.camp.storage.coal = (state.camp.storage.coal ?? 0) - 1;
      state.camp.fuel += 1;
      state.camp.fuelOutTicks = 0;
      ctx.emit({ type: 'FuelAdded', amount: 1 });
    }
  }
};
