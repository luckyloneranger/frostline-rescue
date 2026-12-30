// Action validation at the sim trust boundary (spec 11.6). Invalid actions are rejected
// without changing state.
import { GAME_ACTION_TYPES, WORKER_ROLES, type ActionResult, type GameAction, type LevelData } from '../contracts';
import type { GameState } from './state';

/** CONTEXT_ACTION target that starts the finale early during the forecast. */
export const START_BLIZZARD_TARGET = 'start-blizzard';

const EPS = 1e-6;
const PAUSE_SAFE: readonly GameAction['type'][] = ['PAUSE', 'RESUME', 'RETRY_FROM_CHECKPOINT', 'RESTART_LEVEL'];

function isFiniteNum(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n);
}

function knownTarget(state: GameState, level: LevelData, id: string): boolean {
  return (
    id === START_BLIZZARD_TARGET ||
    state.survivors.some((s) => s.id === id) ||
    state.resources.some((r) => r.id === id) ||
    level.pads.some((p) => p.id === id) ||
    level.entities.some((e) => e.id === id) ||
    (level.portableHeaters?.some((h) => h.id === id) ?? false)
  );
}

export function validateAction(state: GameState, level: LevelData, action: unknown, hasCheckpoint: boolean): ActionResult {
  if (action === null || typeof action !== 'object') return { ok: false, reason: 'unknown-action' };
  const a = action as GameAction;
  if (!GAME_ACTION_TYPES.includes(a.type)) return { ok: false, reason: 'unknown-action' };
  // Paused: nothing may change state except the pause/resume/retry/restart controls.
  if (state.phase === 'paused' && !PAUSE_SAFE.includes(a.type)) return { ok: false, reason: 'not-allowed-in-phase' };
  const frozen = state.phase === 'won' || state.phase === 'failed';
  switch (a.type) {
    case 'MOVE': {
      if (!isFiniteNum(a.x) || !isFiniteNum(a.y)) return { ok: false, reason: 'invalid-vector' };
      if (Math.abs(a.x) > 1 + EPS || Math.abs(a.y) > 1 + EPS || Math.hypot(a.x, a.y) > 1 + EPS) {
        return { ok: false, reason: 'invalid-vector' };
      }
      return frozen ? { ok: false, reason: 'not-allowed-in-phase' } : { ok: true };
    }
    case 'STOP_MOVE':
    case 'PAUSE':
    case 'RESUME':
      return { ok: true };
    case 'INTERACT':
      if (typeof a.targetId !== 'string' || !knownTarget(state, level, a.targetId)) return { ok: false, reason: 'unknown-target' };
      return frozen ? { ok: false, reason: 'not-allowed-in-phase' } : { ok: true };
    case 'BUILD':
      if (typeof a.padId !== 'string' || !level.pads.some((p) => p.id === a.padId)) return { ok: false, reason: 'unknown-target' };
      return frozen ? { ok: false, reason: 'not-allowed-in-phase' } : { ok: true };
    case 'CONTEXT_ACTION':
      if (a.targetId !== undefined && (typeof a.targetId !== 'string' || !knownTarget(state, level, a.targetId))) {
        return { ok: false, reason: 'unknown-target' };
      }
      return frozen ? { ok: false, reason: 'not-allowed-in-phase' } : { ok: true };
    case 'ASSIGN_WORKER':
      if (typeof a.survivorId !== 'string' || !state.survivors.some((s) => s.id === a.survivorId)) {
        return { ok: false, reason: 'unknown-target' };
      }
      if (!WORKER_ROLES.includes(a.role)) return { ok: false, reason: 'invalid-role' };
      return frozen ? { ok: false, reason: 'not-allowed-in-phase' } : { ok: true };
    case 'CHOOSE_UPGRADE':
      return state.upgrades?.offer.includes(a.upgrade) ? { ok: true } : { ok: false, reason: 'unknown-target' };
    case 'RETRY_FROM_CHECKPOINT':
      return hasCheckpoint ? { ok: true } : { ok: false, reason: 'no-checkpoint' };
    case 'RESTART_LEVEL':
      return { ok: true };
  }
}
