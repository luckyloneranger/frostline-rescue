// Where each worker stands, what they carry and why they are idle (FR-08, spec 5.10: jobs are visible
// in the world). Pure functions of GameState, shared by the job systems and the snapshot.
import { SIM_TICK_MS, type BalanceConfig, type LevelData, type BuildPadDef as PadDef, type ResourceType, type Vec2, type WorkerIdleReason, type WorkerWork } from '../contracts';
import { COAL_PILE, FOLK_RADIUS, pushedOut, solidsOf } from './footprints';
import { canAfford, requirementMet } from './snapshot';
import type { GameState, ResourceNodeState, SurvivorState } from './state';

/** Gatherer reach: revealed nodes within this distance of camp. */
export const GATHER_RADIUS = 6;
/** Builders leave camp only for sites within this distance of it. */
export const BUILD_RADIUS = 6;
/** A builder this close to their spot is at work. */
const AT_SITE = 0.3;

export { COAL_PILE };
/** Offsets from the camp fire. */
const PILE_STAND: Vec2 = { x: 1.35, y: 0.9 };
const DOOR_STAND: Vec2 = { x: 0.4, y: 1.15 };

const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
const between = (a: Vec2, b: Vec2, f: number): Vec2 => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
const ticks = (sec: number): number => Math.round((sec * 1000) / SIM_TICK_MS);

export function stokerTicks(balance: BalanceConfig): number {
  const rate = balance.workers.stokerCoalPerSec;
  return rate > 0 ? Math.max(1, Math.round(1000 / (rate * SIM_TICK_MS))) : Number.POSITIVE_INFINITY;
}

export function gathererTicks(balance: BalanceConfig): number {
  return Math.max(2, ticks(balance.workers.gathererTripSec));
}

/** Nearest revealed node with stock within GATHER_RADIUS of camp; ties keep authored order. */
export function gatherTarget(state: GameState, level: LevelData): ResourceNodeState | null {
  let best: ResourceNodeState | null = null;
  let bestD = Number.POSITIVE_INFINITY;
  for (const r of state.resources) {
    if (!r.revealed || r.remaining <= 0) continue;
    const d = dist(r.pos, level.camp);
    if (d <= GATHER_RADIUS && d < bestD) {
      best = r;
      bestD = d;
    }
  }
  return best;
}

/** Resting place beside the fire, one per worker. */
function post(level: LevelData, state: GameState, s: SurvivorState): Vec2 {
  const i = Math.max(0, state.survivors.filter((x) => x.status === 'worker').indexOf(s));
  const angle = Math.PI * 0.75 + i * 0.52;
  return { x: level.camp.x + Math.cos(angle) * 1.25, y: level.camp.y + Math.sin(angle) * 1.25 };
}

export function padUnlocked(state: GameState, def: PadDef): boolean {
  return def.requires.every((id) => requirementMet(state, id)) && state.camp.buildings[def.building] === def.level - 1;
}

/** The site a builder works on: one being built, else the first that is unlocked and paid for in storage. */
export function builderSite(state: GameState, level: LevelData): PadDef | null {
  const near = level.pads.filter((p) => dist(p, level.camp) <= BUILD_RADIUS);
  const of = (p: PadDef) => state.camp.pads.find((q) => q.id === p.id);
  return (
    near.find((p) => (of(p)?.assembleTicks ?? null) !== null) ??
    near.find((p) => of(p)?.built === false && padUnlocked(state, p) && canAfford(state.camp.storage, p.cost)) ??
    null
  );
}

function siteStand(level: LevelData, def: PadDef): Vec2 {
  const side = def.x < level.camp.x ? 1 : -1;
  return { x: def.x + side * 1.05, y: def.y + 0.75 };
}

/** True while some builder stands ready at this pad. */
export function builderAt(state: GameState, level: LevelData, def: PadDef): boolean {
  if (builderSite(state, level)?.id !== def.id) return false;
  return state.survivors.some((s) => s.status === 'worker' && s.role === 'builder' && dist(s.pos, workerPlan(state, level, s).stand) <= AT_SITE);
}

function idleReason(state: GameState, level: LevelData, s: SurvivorState, maxFuel: number): WorkerIdleReason | null {
  const { buildings, storage, fuel } = state.camp;
  switch (s.role) {
    case 'stoker':
      return buildings.furnace < 1 ? 'noFurnace' : (storage.coal ?? 0) < 1 ? 'noCoal' : fuel + 1 > maxFuel ? 'furnaceFull' : null;
    case 'cook':
      return buildings.kitchen < 1 ? 'noKitchen' : (storage.food ?? 0) < 1 ? 'noFood' : null;
    case 'gatherer':
      return gatherTarget(state, level) ? null : 'nothingNearby';
    case 'builder': {
      if (builderSite(state, level)) return null;
      const open = level.pads.filter((p) => state.camp.pads.find((q) => q.id === p.id)?.built === false && padUnlocked(state, p));
      if (open.length === 0) return 'nothingToBuild';
      return open.some((p) => dist(p, level.camp) <= BUILD_RADIUS) ? 'needsSupplies' : 'siteTooFar';
    }
    default:
      return 'noJob';
  }
}

interface Plan { stand: Vec2; focus: Vec2; carrying: ResourceType | null }

/** Where the worker should be this step, what they face and what they hold. `maxFuel` and `balance` only matter for jobs. */
function workerPlan(state: GameState, level: LevelData, s: SurvivorState, balance?: BalanceConfig, idle: WorkerIdleReason | null = null): Plan {
  const plan = jobPlan(state, level, s, balance, idle);
  // Beside a building, never in it.
  return { ...plan, stand: pushedOut(solidsOf(state, level), plan.stand, FOLK_RADIUS) };
}

function jobPlan(state: GameState, level: LevelData, s: SurvivorState, balance?: BalanceConfig, idle: WorkerIdleReason | null = null): Plan {
  const c = level.camp;
  const at = (o: Vec2): Vec2 => ({ x: c.x + o.x, y: c.y + o.y });
  const peers = state.survivors.filter((x) => x.status === 'worker' && x.role === s.role);
  const row = Math.max(0, peers.indexOf(s)) * 0.5; // people who share a job stand side by side
  const rest = { stand: post(level, state, s), focus: c, carrying: null };
  switch (s.role) {
    case 'stoker': {
      const pile = at({ x: PILE_STAND.x + row, y: PILE_STAND.y + row });
      const door = at({ x: DOOR_STAND.x, y: DOOR_STAND.y + row });
      if (idle === 'noFurnace') return rest;
      if (idle || !balance) return { stand: pile, focus: idle === 'noCoal' ? at(COAL_PILE) : c, carrying: null };
      // One trip per coal: to the pile, load, back to the furnace door, throw it in.
      const f = s.timerTicks / stokerTicks(balance);
      const stand = f < 0.35 ? between(door, pile, f / 0.35) : f < 0.5 ? pile : f < 0.85 ? between(pile, door, (f - 0.5) / 0.35) : door;
      return { stand, focus: f < 0.5 ? at(COAL_PILE) : c, carrying: f >= 0.43 ? 'coal' : null };
    }
    case 'cook': {
      const k = level.pads.find((p) => p.building === 'kitchen' && state.camp.pads.some((q) => q.id === p.id && q.built));
      if (!k) return rest;
      return { stand: { x: k.x - 0.45 - row, y: k.y + 1.35 }, focus: { x: k.x + 0.2, y: k.y + 1.3 }, carrying: null };
    }
    case 'builder': {
      const site = builderSite(state, level);
      if (!site) return rest;
      const stand = siteStand(level, site);
      return { stand: { x: stand.x, y: stand.y + row }, focus: site, carrying: null };
    }
    case 'gatherer': {
      const node = gatherTarget(state, level);
      if (!node || !balance) return rest;
      const f = s.timerTicks / gathererTicks(balance);
      const out = f <= 0.5 ? f * 2 : Math.max(0, (1 - f) * 2);
      return { stand: between(rest.stand, node.pos, out), focus: node.pos, carrying: f > 0.5 ? node.resource : null };
    }
    default:
      return rest;
  }
}

const maxFuelOf = (state: GameState, balance: BalanceConfig): number => balance.furnace.levels[state.camp.buildings.furnace]?.maxFuel ?? 0;

export function workerStand(state: GameState, level: LevelData, balance: BalanceConfig, s: SurvivorState): Vec2 {
  return workerPlan(state, level, s, balance, idleReason(state, level, s, maxFuelOf(state, balance))).stand;
}

export function workerWork(state: GameState, level: LevelData, balance: BalanceConfig, s: SurvivorState): WorkerWork {
  const idle = idleReason(state, level, s, maxFuelOf(state, balance));
  const plan = workerPlan(state, level, s, balance, idle);
  return { idle, carrying: plan.carrying, focus: { x: plan.focus.x, y: plan.focus.y }, atSpot: dist(s.pos, plan.stand) <= AT_SITE };
}
