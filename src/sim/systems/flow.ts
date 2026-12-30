// OWNER: sim-base-flow
// Level flow: objective progression, blizzard forecast timeline, 30 s finale, failure states,
// completion and the pre-finale checkpoint trigger (spec 5.11, 5.12, 6, update step 12).
import { MAX_SNOW_DEPTH, type FailureReason, type ObjectiveDef } from '../../contracts';
import { START_BLIZZARD_TARGET } from '../actions';
import type { SimSystem, SystemContext } from '../context';
import { finaleFailure } from '../finale';
import { exposureOf } from '../exposure';
import { activePortableHeaters } from '../portable-heater';
import { litHeaters, requirementMet, warmRadii } from '../snapshot';
import type { GameState } from '../state';
import { secToTicks } from './base';

function objectiveSatisfied(def: ObjectiveDef, state: GameState): boolean {
  switch (def.type) {
    case 'building':
      return state.camp.buildings[def.building] >= def.level;
    case 'rescue':
      return state.survivors.filter((s) => s.status === 'resting' || s.status === 'worker').length >= def.count;
    case 'storage':
      return (state.camp.storage[def.resource] ?? 0) >= def.amount;
    case 'assign':
      return state.survivors.some((s) => s.status === 'worker' && s.role === def.role);
    case 'meals':
      return state.camp.meals >= def.count;
    case 'survive-blizzard':
      return state.weather.stage === 'cleared';
  }
}

/** Objectives latch: once complete they stay complete (spending coal later does not undo them). */
function evaluateObjectives(state: GameState, ctx: SystemContext): void {
  for (const def of ctx.level.objectives) {
    const os = state.objectives.find((o) => o.id === def.id);
    if (!os || os.complete) continue;
    if (!def.prerequisites.every((id) => requirementMet(state, id))) continue;
    if (objectiveSatisfied(def, state)) {
      os.complete = true;
      ctx.emit({ type: 'ObjectiveCompleted', objectiveId: def.id });
    }
  }
}

function allComplete(state: GameState, ids: readonly string[]): boolean {
  return ids.every((id) => state.objectives.find((o) => o.id === id)?.complete === true);
}

function startBlizzard(state: GameState, ctx: SystemContext): void {
  const { level } = ctx;
  state.weather.stage = 'blizzard';
  state.weather.ticksRemaining = secToTicks(level.weather.blizzardSec);
  state.phase = 'blizzard';
  state.resumePhase = 'blizzard';
  ctx.emit({ type: 'BlizzardStarted', durationSec: level.weather.blizzardSec });
  // Wind re-covers selected cleared tiles with shallow snow (idempotent: only depth 0 tiles change).
  const drifted: { x: number; y: number }[] = [];
  for (const t of level.weather.driftTiles) {
    const x = Math.trunc(t.x);
    const y = Math.trunc(t.y);
    if (x < 0 || y < 0 || x >= level.width || y >= level.height) continue;
    const i = y * level.width + x;
    if ((state.snow[i] ?? 0) === 0) {
      state.snow[i] = Math.min(1, MAX_SNOW_DEPTH);
      drifted.push({ x, y });
    }
  }
  if (drifted.length > 0) ctx.emit({ type: 'SnowDrifted', tiles: drifted });
  // Checkpoint is taken at the end of this step: world, inventory, workers and upgrades exactly.
  ctx.requestCheckpoint();
}

/** Forecast and finale timeline. Owns the countdown; see docs/contract-requests/sim-base-flow.md. */
export function stepTimeline(state: GameState, ctx: SystemContext): void {
  const w = state.weather;
  const { level } = ctx;
  if (w.stage === 'calm') {
    const after = level.weather.forecastAfterObjectives;
    if (after.length > 0 && allComplete(state, after)) {
      w.stage = 'forecast';
      w.ticksRemaining = Math.max(1, secToTicks(level.weather.forecastSec));
      ctx.emit({ type: 'ForecastStarted', blizzardInSec: level.weather.forecastSec });
    }
    return;
  }
  if (w.stage === 'forecast') {
    const early = ctx.actions.some((a) => a.type === 'CONTEXT_ACTION' && a.targetId === START_BLIZZARD_TARGET);
    w.ticksRemaining = early ? 0 : Math.max(0, w.ticksRemaining - 1);
    if (w.ticksRemaining === 0) startBlizzard(state, ctx);
    return;
  }
  if (w.stage === 'blizzard') {
    w.ticksRemaining = Math.max(0, w.ticksRemaining - 1);
    if (w.ticksRemaining === 0) {
      w.stage = 'cleared';
      state.phase = 'playing';
      state.resumePhase = 'playing';
      ctx.emit({ type: 'BlizzardEnded' });
    }
  }
}

function detectFailure(state: GameState, ctx: SystemContext): FailureReason | null {
  const { balance, level } = ctx;
  if (state.weather.stage === 'finale') return finaleFailure(state, ctx);
  if (
    state.weather.stage === 'blizzard' &&
    state.camp.buildings.furnace > 0 &&
    state.camp.fuel <= 0 &&
    state.camp.fuelOutTicks >= secToTicks(balance.furnace.outGraceSec)
  ) {
    return 'furnace-out';
  }
  // With the constant cold, a blackout outside the storm costs the load, not the run (see exposure.ts).
  if (exposureOf(level, balance) && state.weather.stage !== 'blizzard') return null;
  const inner = warmRadii(state, balance).inner;
  const heaters = [...litHeaters(state, level, balance), ...activePortableHeaters(state, level, balance)];
  const outside = (p: { x: number; y: number }): boolean =>
    Math.hypot(p.x - level.camp.x, p.y - level.camp.y) > inner && heaters.every((h) => Math.hypot(p.x - h.x, p.y - h.y) > h.inner);
  const active = state.survivors.filter((s) => s.status !== 'hidden' && s.status !== 'stranded' && s.status !== 'warming');
  if (state.player.collapsed && outside(state.player.pos) && active.every((s) => s.status === 'collapsed' && outside(s.pos))) {
    return 'all-collapsed';
  }
  return null;
}

/** Step 12: timeline, objectives, failure and completion. */
function runObjectives(state: GameState, ctx: SystemContext, withTimeline: boolean): void {
  if (state.phase === 'failed' || state.phase === 'won') return;
  if (withTimeline) stepTimeline(state, ctx);
  evaluateObjectives(state, ctx);

  const failure = detectFailure(state, ctx);
  if (failure) {
    state.failure = failure;
    state.phase = 'failed';
    ctx.emit({ type: 'LevelFailed', reason: failure });
    return;
  }
  if (state.weather.stage === 'cleared' && allComplete(state, ctx.level.completionObjectives)) {
    state.phase = 'won';
    ctx.emit({ type: 'LevelCompleted' });
  }
}

/** Standalone variant: also drives the forecast timeline (used by base-flow unit tests). */
export const stepObjectives: SimSystem = (state, ctx) => runObjectives(state, ctx, true);

/** Integrated variant: weather/forecast/blizzard timeline is owned by sim-survival's stepWeather. */
export const stepObjectivesNoTimeline: SimSystem = (state, ctx) => runObjectives(state, ctx, false);
