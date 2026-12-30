// CONTRACTS-FROZEN: only the integrator may change files in src/contracts/.
// The renderer/input layer may send ONLY these typed actions to the simulation (spec 11.6).
import type { UpgradeId, WorkerRole } from './common';

export type GameAction =
  /** Movement intent vector; each component in [-1, 1], magnitude <= 1. */
  | { readonly type: 'MOVE'; readonly x: number; readonly y: number }
  | { readonly type: 'STOP_MOVE' }
  /** Explicit interaction with an entity (survivor in camp, etc.). Most interactions are proximity-automatic. */
  | { readonly type: 'INTERACT'; readonly targetId: string }
  /** Request to build/upgrade on a pad. Normally proximity-driven; this is the explicit/keyboard path. */
  | { readonly type: 'BUILD'; readonly padId: string }
  /** Contextual action button (e.g. start blizzard finale early). */
  | { readonly type: 'CONTEXT_ACTION'; readonly targetId?: string }
  | { readonly type: 'ASSIGN_WORKER'; readonly survivorId: string; readonly role: WorkerRole }
  /** Additive (upgrade choice): take one of the offered upgrades; the world waits until this arrives. */
  | { readonly type: 'CHOOSE_UPGRADE'; readonly upgrade: UpgradeId }
  | { readonly type: 'PAUSE' }
  | { readonly type: 'RESUME' }
  /** Restore the checkpoint created immediately before the blizzard finale. */
  | { readonly type: 'RETRY_FROM_CHECKPOINT' }
  /** Restart the level from its initial authored state. */
  | { readonly type: 'RESTART_LEVEL' };

export type GameActionType = GameAction['type'];

export const GAME_ACTION_TYPES: readonly GameActionType[] = [
  'MOVE',
  'STOP_MOVE',
  'INTERACT',
  'BUILD',
  'CONTEXT_ACTION',
  'ASSIGN_WORKER',
  'CHOOSE_UPGRADE',
  'PAUSE',
  'RESUME',
  'RETRY_FROM_CHECKPOINT',
  'RESTART_LEVEL',
];

export type ActionRejectReason =
  | 'unknown-action'
  | 'invalid-vector'
  | 'unknown-target'
  | 'invalid-role'
  | 'not-allowed-in-phase'
  | 'no-checkpoint';

export type ActionResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: ActionRejectReason };
