// OWNER: sim-base-flow
// Camp base logic: deposits, the three fixed build pads (furnace, shelter, workshop),
// furnace feeding, worker navigation and the Stoker job. Deterministic; fixed-step only.
import { RESOURCE_TYPES, SIM_TICK_MS, type BuildingType, type ResourceBag } from '../../contracts';
import type { SimSystem, SystemContext } from '../context';
import { bagTotal, campRadius, canAfford } from '../snapshot';
import type { GameState, SurvivorState } from '../state';
import { earnUpgrade } from '../upgrades';
import { builderAt, gathererTicks, gatherTarget, padUnlocked, stokerTicks, workerStand } from '../worker-jobs';

/** Distance within which the player counts as standing on a build pad. */
export const PAD_RADIUS = 1;
/** Fastest a worker walks, tiles per second. */
export const WORKER_SPEED = 3;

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

/** Step 6 (second half): resting survivors recover into workers. Workers move in stepWorkerJobs. */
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
        earnUpgrade(state, level);
        ctx.emit({ type: 'BuildingCompleted', padId: def.id, building: def.building, level: def.level });
      }
      continue;
    }

    const ready = padUnlocked(state, def) && canAfford(state.camp.storage, def.cost);
    const present = dist(state.player.pos, { x: def.x, y: def.y }) <= PAD_RADIUS && !state.player.collapsed;
    // A builder at the site starts it alone, at the normal pace.
    const byBuilder = ready && !present && !explicitBuild.has(def.id) && builderAt(state, level, def);
    const needed = byBuilder ? baseConfirm : confirmNeeded;
    if (!ready || !(present || byBuilder || explicitBuild.has(def.id))) {
      ps.confirmTicks = 0;
      continue;
    }
    ps.confirmTicks = explicitBuild.has(def.id) ? needed : ps.confirmTicks + 1;
    if (ps.confirmTicks >= needed) {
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

/** Gatherer (FR-08, spec 5.10): one unit from the nearest revealed node per walk out and back. */
function stepGathererJobs(state: GameState, ctx: SystemContext): void {
  const tripTicks = gathererTicks(ctx.balance);
  for (const s of workers(state)) {
    if (s.role !== 'gatherer') continue;
    const node = gatherTarget(state, ctx.level);
    if (!node) {
      s.timerTicks = 0;
      continue;
    }
    s.timerTicks += 1;
    if (s.timerTicks >= tripTicks) {
      s.timerTicks = 0;
      node.remaining -= 1;
      state.camp.storage[node.resource] = (state.camp.storage[node.resource] ?? 0) + 1;
      ctx.emit({ type: 'ResourcesDeposited', resources: { [node.resource]: 1 } });
    }
  }
}

/** Every worker walks toward the place where their job happens now (see worker-jobs.ts). */
function moveWorkers(state: GameState, ctx: SystemContext): void {
  const step = WORKER_SPEED * ctx.dt;
  for (const s of workers(state)) {
    const to = workerStand(state, ctx.level, ctx.balance, s);
    const d = dist(s.pos, to);
    const k = d <= step ? 1 : step / d;
    s.pos.x += (to.x - s.pos.x) * k;
    s.pos.y += (to.y - s.pos.y) * k;
  }
}

/** Step 8: worker jobs. Stoker moves coal from storage into the furnace; cook and gatherer as above. */
export const stepWorkerJobs: SimSystem = (state, ctx) => {
  stepCookJobs(state, ctx);
  stepGathererJobs(state, ctx);
  const ticksPerCoal = stokerTicks(ctx.balance);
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
  moveWorkers(state, ctx);
};
