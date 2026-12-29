// P2 portable heater (FR-16). Owner: product.
// A level may author portable heaters. The player walks onto one to pick it up (one at a time),
// then places it with CONTEXT_ACTION targetId = heater id. A placed heater adds a temporary warm zone
// until its duration or its own fuel runs out. State is created on first pickup only, so levels and
// runs that never use it keep byte-identical state, checkpoints and hashes. Pure and deterministic.
import type { BalanceConfig, LevelData, PortableHeaterBalance, PortableHeaterDef } from '../contracts';
import type { SystemContext } from './context';
import type { GameState, PortableHeaterState } from './state';

/** Player centre within this distance (tiles) picks the heater up. */
export const PORTABLE_HEATER_REACH = 0.75;
const EPS = 1e-9;

export function portableHeaterConfig(
  level: LevelData,
  balance: BalanceConfig,
): { defs: readonly PortableHeaterDef[]; tuning: PortableHeaterBalance } | null {
  return level.portableHeaters && level.portableHeaters.length > 0 && balance.portableHeater
    ? { defs: level.portableHeaters, tuning: balance.portableHeater }
    : null;
}

/** Seconds a placed heater burns: the shorter of the balance duration and its own fuel. */
export function portableHeaterLifetimeSec(def: PortableHeaterDef, tuning: PortableHeaterBalance): number {
  const byFuel = def.fuel !== undefined && tuning.burnPerSec > 0 ? def.fuel / tuning.burnPerSec : Infinity;
  return Math.max(0, Math.min(tuning.durationSec, byFuel));
}

function requirementDone(state: GameState, id: string): boolean {
  const pad = state.camp.pads.find((p) => p.id === id);
  if (pad) return pad.built;
  const obj = state.objectives.find((o) => o.id === id);
  return obj ? obj.complete : false;
}

export function portableHeaterEntry(state: GameState, id: string): PortableHeaterState | undefined {
  return state.portableHeaters?.find((h) => h.id === id);
}

export function carriedPortableHeater(state: GameState): PortableHeaterState | undefined {
  return state.portableHeaters?.find((h) => h.status === 'carried');
}

/** Can be picked up now: requirements met, never picked up, and nothing else is being carried. */
export function portableHeaterAvailable(state: GameState, def: PortableHeaterDef): boolean {
  return !portableHeaterEntry(state, def.id) && (def.requires ?? []).every((id) => requirementDone(state, id));
}

/** Placed, still-burning warm zones (empty for levels without portable heaters). */
export function activePortableHeaters(
  state: GameState,
  level: LevelData,
  balance: BalanceConfig,
): { x: number; y: number; inner: number; outer: number }[] {
  const out: { x: number; y: number; inner: number; outer: number }[] = [];
  const tuning = balance.portableHeater;
  if (!tuning || !level.portableHeaters || !state.portableHeaters) return out;
  for (const h of state.portableHeaters) {
    if (h.status === 'placed' && h.ticksLeft > 0 && h.x !== undefined && h.y !== undefined) {
      out.push({ x: h.x, y: h.y, inner: tuning.innerRadius, outer: tuning.outerRadius });
    }
  }
  return out;
}

/** Pickup, placement and expiry for one fixed step. Called from stepPickups. */
export function stepPortableHeaters(state: GameState, ctx: SystemContext): void {
  const cfg = portableHeaterConfig(ctx.level, ctx.balance);
  if (!cfg) return;
  const p = state.player;

  // Countdown (placed heaters burn down; the step they reach zero they expire).
  for (const h of state.portableHeaters ?? []) {
    if (h.status !== 'placed') continue;
    h.ticksLeft -= 1;
    if (h.ticksLeft <= 0) {
      h.ticksLeft = 0;
      h.status = 'expired';
      ctx.emit({ type: 'PortableHeaterExpired', heaterId: h.id });
    }
  }

  // Placement: CONTEXT_ACTION aimed at the carried heater's id.
  const carried = carriedPortableHeater(state);
  if (carried && !p.collapsed) {
    const wants = ctx.actions.some((a) => a.type === 'CONTEXT_ACTION' && a.targetId === carried.id);
    if (wants) {
      carried.status = 'placed';
      carried.x = p.pos.x;
      carried.y = p.pos.y;
      ctx.emit({ type: 'PortableHeaterPlaced', heaterId: carried.id, x: carried.x, y: carried.y });
    }
  }

  // Pickup: walk onto an available heater (id order, one carried at a time).
  if (p.collapsed || carriedPortableHeater(state)) return;
  const defs = [...cfg.defs].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const def of defs) {
    if (!portableHeaterAvailable(state, def)) continue;
    if (Math.hypot(p.pos.x - def.x, p.pos.y - def.y) > PORTABLE_HEATER_REACH + EPS) continue;
    const ticks = Math.max(1, Math.round(portableHeaterLifetimeSec(def, cfg.tuning) / ctx.dt));
    (state.portableHeaters ??= []).push({ id: def.id, status: 'carried', ticksLeft: ticks });
    ctx.emit({ type: 'PortableHeaterPicked', heaterId: def.id });
    return;
  }
}
