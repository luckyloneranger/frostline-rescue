// Step 14: produce an immutable render snapshot from GameState. Read-only over state.
import {
  RESOURCE_TYPES,
  SIM_TICK_MS,
  STATE_SCHEMA_VERSION,
  type BalanceConfig,
  type DomainEvent,
  type LevelData,
  type PadSnapshot,
  type ResourceBag,
  type SimSnapshot,
} from '../contracts';
import { buildHazardsSnapshot } from './hazards';
import { portableHeaterAvailable, portableHeaterConfig, portableHeaterEntry, portableHeaterLifetimeSec } from './portable-heater';
import { sledAvailable, sledCapacityBonus, sledConfig, sledPosition } from './sled';
import type { GameState } from './state';
import { freezeView, playerExposed, warmHoldSec } from './exposure';
import { furnaceRadius } from './footprints';
import { finaleView } from './finale';
import { wolvesView } from './wolves';
import { upgradedBalance } from './upgrades';
import { workerWork } from './worker-jobs';

export function bagTotal(bag: ResourceBag): number {
  let t = 0;
  for (const r of RESOURCE_TYPES) t += bag[r] ?? 0;
  return t;
}

export function canAfford(storage: ResourceBag, cost: ResourceBag): boolean {
  return RESOURCE_TYPES.every((r) => (storage[r] ?? 0) >= (cost[r] ?? 0));
}

/** A requirement id is met if it is a built pad or a completed objective. */
export function requirementMet(state: GameState, id: string): boolean {
  const pad = state.camp.pads.find((p) => p.id === id);
  if (pad) return pad.built;
  const obj = state.objectives.find((o) => o.id === id);
  return obj ? obj.complete : false;
}

/** Warm-zone radii including the 5 s shrink when fuel runs out (spec 5.11). */
export function warmRadii(state: GameState, balance: BalanceConfig): { inner: number; outer: number } {
  const lvl = balance.furnace.levels[state.camp.buildings.furnace] ?? balance.furnace.levels[0];
  if (!lvl) return { inner: 0, outer: 0 };
  let factor = 1;
  if (state.camp.buildings.furnace > 0 && state.camp.fuel <= 0) {
    const shrinkTicks = (balance.furnace.shrinkSec * 1000) / SIM_TICK_MS;
    factor = Math.max(0, 1 - state.camp.fuelOutTicks / shrinkTicks);
  }
  return { inner: lvl.innerRadius * factor, outer: lvl.outerRadius * factor };
}

/**
 * Camp area where deposits, furnace refuelling and survivor arrival register. It never shrinks
 * below the weak campfire's inner radius, so a cold furnace cannot soft-lock the camp
 * (usability fix: deposits and rescue kept working only while the furnace was lit). It also always
 * reaches far enough past the furnace, which is solid, for the player to stand at it with someone behind.
 */
export function campRadius(state: GameState, balance: BalanceConfig): number {
  return Math.max(warmRadii(state, balance).inner, balance.furnace.levels[0]?.innerRadius ?? 0, furnaceRadius(state.camp.buildings.furnace) + 1.3);
}

/** Additive (Level 3): a heater is lit while its requirements are met and the camp furnace has fuel. */
export function heaterLit(state: GameState, requires: readonly string[]): boolean {
  return state.camp.buildings.furnace > 0 && state.camp.fuel > 0 && requires.every((id) => requirementMet(state, id));
}

/** Lit heaters with furnace level 1 radii (FR-09 second warm zone). Empty for levels without heaters. */
export function litHeaters(
  state: GameState,
  level: LevelData,
  balance: BalanceConfig,
): { x: number; y: number; inner: number; outer: number }[] {
  const out: { x: number; y: number; inner: number; outer: number }[] = [];
  const lvl = balance.furnace.levels[1];
  if (!level.heaters || !lvl) return out;
  for (const h of level.heaters) {
    if (heaterLit(state, h.requires)) out.push({ x: h.x, y: h.y, inner: lvl.innerRadius, outer: lvl.outerRadius });
  }
  return out;
}

/** Render-only visibility (FR-10): reduced during a whiteout blizzard, eased in over the first 3 s. */
export const WHITEOUT_VISIBILITY = 0.35;
export function visibilityFactor(state: GameState, level: LevelData, blizzardTicks: number): number {
  if (level.weather.whiteout !== true || state.weather.stage !== 'blizzard') return 1;
  const ramp = (3 * 1000) / SIM_TICK_MS;
  const elapsed = Math.max(0, blizzardTicks - state.weather.ticksRemaining);
  const t = Math.min(1, elapsed / ramp);
  return 1 - (1 - WHITEOUT_VISIBILITY) * t;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
  }
  return value;
}

export function buildSnapshot(
  state: GameState,
  level: LevelData,
  baseBalance: BalanceConfig,
  events: readonly DomainEvent[],
  checkpointAvailable: boolean,
): SimSnapshot {
  const balance = upgradedBalance(baseBalance, state);
  const radii = warmRadii(state, balance);
  const furnaceLvl = balance.furnace.levels[state.camp.buildings.furnace];
  const confirmTicks = (balance.camp.buildConfirmSec * 1000) / SIM_TICK_MS;
  const assembleTicks = (balance.camp.buildAssembleSec * 1000) / SIM_TICK_MS;

  const pads: PadSnapshot[] = level.pads.map((def) => {
    const ps = state.camp.pads.find((p) => p.id === def.id);
    let st: PadSnapshot['state'];
    let progress = 0;
    if (ps?.built) st = 'built';
    else if (ps && ps.assembleTicks !== null) {
      st = 'building';
      progress = 1 - ps.assembleTicks / assembleTicks;
    } else if (!def.requires.every((id) => requirementMet(state, id))) st = 'locked';
    else if (ps && ps.confirmTicks > 0) {
      st = 'confirming';
      progress = Math.min(1, ps.confirmTicks / confirmTicks);
    } else st = canAfford(state.camp.storage, def.cost) ? 'affordable' : 'unaffordable';
    return { id: def.id, building: def.building, level: def.level, position: { x: def.x, y: def.y }, cost: { ...def.cost }, state: st, progress };
  });

  const finale = finaleView(state, level, balance);
  const objectives = level.objectives.map((def) => {
    const os = state.objectives.find((o) => o.id === def.id);
    const complete = os?.complete ?? false;
    let progress = complete ? 1 : 0;
    let target = 1;
    if (def.type === 'rescue') {
      target = def.count;
      progress = state.survivors.filter((s) => s.status === 'resting' || s.status === 'worker').length;
    } else if (def.type === 'meals') {
      target = def.count;
      progress = state.camp.meals;
    } else if (def.type === 'storage') {
      target = def.amount;
      progress = state.camp.storage[def.resource] ?? 0;
    }
    if (def.type === 'survive-blizzard' && finale) {
      if (finale.total > 0) target = finale.total;
      progress = complete ? target : finale.done;
    }
    return {
      id: def.id,
      labelKey: def.type === 'survive-blizzard' && finale ? `finale.${finale.kind}.goal` : def.labelKey,
      complete,
      available: def.prerequisites.every((id) => requirementMet(state, id)),
      progress: Math.min(progress, target),
      target,
    };
  });

  const w = state.weather;
  const tickSec = SIM_TICK_MS / 1000;
  const snapshot: SimSnapshot = {
    schemaVersion: STATE_SCHEMA_VERSION,
    levelId: state.levelId,
    tick: state.tick,
    timeSec: state.tick * tickSec,
    phase: state.phase,
    width: level.width,
    height: level.height,
    snow: Array.from(state.snow),
    player: {
      position: { ...state.player.pos },
      facing: { ...state.player.facing },
      moving: state.player.intent.x !== 0 || state.player.intent.y !== 0,
      condition: state.player.condition,
      collapsed: state.player.collapsed,
      inventory: { ...state.player.inventory },
      carried: bagTotal(state.player.inventory),
      // P1: includes the sled bonus while attached (equals the stored capacity otherwise).
      capacity: state.player.capacity + sledCapacityBonus(state, balance),
      shovelLevel: state.player.shovelLevel,
    },
    survivors: state.survivors.map((s) => ({
      id: s.id,
      position: { ...s.pos },
      status: s.status,
      condition: s.condition,
      role: s.role,
      progress: s.status === 'warming'
        ? Math.min(1, (s.timerTicks * tickSec) / warmHoldSec(balance, s))
        : s.status === 'resting'
          ? Math.min(1, (s.timerTicks * tickSec) / balance.rescue.recoverySec)
          : 0,
      ...freezeView(state, level, balance, s),
      ...(s.status === 'worker' ? { work: workerWork(state, level, balance, s) } : {}),
    })),
    resources: state.resources.map((r) => ({ id: r.id, position: { ...r.pos }, resource: r.resource, remaining: r.remaining, revealed: r.revealed })),
    clues: level.entities.flatMap((e) => (e.kind === 'clue' ? [{ id: e.id, position: { x: e.x, y: e.y }, clue: e.clue }] : [])),
    camp: {
      position: { ...level.camp },
      storage: { ...state.camp.storage },
      buildings: { ...state.camp.buildings },
      fuel: state.camp.fuel,
      maxFuel: furnaceLvl?.maxFuel ?? 0,
      innerRadius: radii.inner,
      outerRadius: radii.outer,
      meals: state.camp.meals,
      pads,
    },
    weather: {
      stage: w.stage,
      severity: level.weather.severity,
      countdownSec: w.stage === 'forecast' ? w.ticksRemaining * tickSec : null,
      blizzardRemainingSec: w.stage === 'blizzard' ? w.ticksRemaining * tickSec : null,
    },
    objectives,
    tutorial: { activePromptIds: [...state.tutorial.active], completedPromptIds: [...state.tutorial.completed] },
    failure: state.failure ? { reason: state.failure } : null,
    checkpointAvailable,
    events: events.map((e) => ({ ...e })),
  };
  // Additive Level 3 fields are attached only when the level uses them, so other snapshots are unchanged.
  const extra: { finale?: SimSnapshot['finale']; heaters?: SimSnapshot['heaters']; visibilityFactor?: number; sled?: SimSnapshot['sled']; rope?: SimSnapshot['rope']; portableHeaters?: SimSnapshot['portableHeaters']; hazards?: SimSnapshot['hazards']; cold?: SimSnapshot['cold']; upgrades?: SimSnapshot['upgrades']; wolves?: SimSnapshot['wolves'] } = {};
  if (level.heaters && level.heaters.length > 0) {
    const lvl1 = balance.furnace.levels[1];
    extra.heaters = level.heaters.map((h) => ({
      id: h.id,
      position: { x: h.x, y: h.y },
      lit: heaterLit(state, h.requires),
      innerRadius: lvl1?.innerRadius ?? 0,
      outerRadius: lvl1?.outerRadius ?? 0,
    }));
  }
  if (level.weather.whiteout === true) {
    extra.visibilityFactor = visibilityFactor(state, level, Math.max(1, Math.round((level.weather.blizzardSec * 1000) / SIM_TICK_MS)));
  }
  // P1 sled: only for levels that author one (and a balance that tunes it).
  const sled = sledConfig(level, balance);
  if (sled) {
    extra.sled = {
      id: sled.def.id,
      position: sledPosition(state, level),
      attached: state.player.sled?.attached === true,
      available: sledAvailable(state, level, balance),
      headingRad: state.player.sled?.headingRad ?? 0,
      capacityBonus: Math.max(0, Math.floor(sled.tuning.capacityBonus)),
    };
  }
  if (level.rope) extra.rope = { post: { ...level.rope }, trail: [...(state.player.rope?.trail ?? [])] };
  // P2 portable heaters (FR-16): only for levels that author them.
  const ph = portableHeaterConfig(level, balance);
  if (ph) {
    const tickSec = SIM_TICK_MS / 1000;
    extra.portableHeaters = [...ph.defs].map((def) => {
      const entry = portableHeaterEntry(state, def.id);
      const life = portableHeaterLifetimeSec(def, ph.tuning);
      const status = !entry
        ? portableHeaterAvailable(state, def) ? ('available' as const) : ('locked' as const)
        : entry.status;
      const position =
        entry?.status === 'carried'
          ? { x: state.player.pos.x, y: state.player.pos.y }
          : entry && entry.x !== undefined && entry.y !== undefined
            ? { x: entry.x, y: entry.y }
            : { x: def.x, y: def.y };
      return {
        id: def.id,
        position,
        status,
        remainingSec: entry ? entry.ticksLeft * tickSec : life,
        durationSec: life,
        innerRadius: ph.tuning.innerRadius,
        outerRadius: ph.tuning.outerRadius,
      };
    });
  }
  // P2 hazards (FR-17): only for levels that author them.
  const hz = buildHazardsSnapshot(state, level, balance, SIM_TICK_MS / 1000);
  if (hz) extra.hazards = hz;
  const cold = playerExposed(state, level, balance);
  if (cold) extra.cold = cold;
  const wolves = wolvesView(state, level);
  if (wolves) extra.wolves = wolves;
  if (finale) extra.finale = finale;
  if (level.upgrades) {
    const offer = state.upgrades?.offer ?? [];
    extra.upgrades = { owned: [...(state.upgrades?.owned ?? [])], offer: offer.length > 0 ? [...offer] : null };
  }
  return deepFreeze(Object.keys(extra).length > 0 ? { ...snapshot, ...extra } : snapshot);
}
