// Context passed to every fixed-step system. Systems mutate GameState and emit events only
// through `emit`; they must be pure functions of (state, ctx) for determinism.
import type { BalanceConfig, DomainEvent, GameAction, LevelData } from '../contracts';
import type { Rng } from './rng';
import type { GameState } from './state';

/** Distributive omit so each event variant keeps its own fields. */
export type EventPayload = DomainEvent extends infer E ? (E extends DomainEvent ? Omit<E, 'tick'> : never) : never;

export interface SystemContext {
  readonly level: LevelData;
  readonly balance: BalanceConfig;
  readonly rng: Rng;
  /** Seconds per fixed step (0.05). */
  readonly dt: number;
  /**
   * Validated actions applied this step. The core already handled MOVE, STOP_MOVE, PAUSE,
   * RESUME, RETRY_FROM_CHECKPOINT and RESTART_LEVEL; systems react to INTERACT, BUILD,
   * CONTEXT_ACTION and ASSIGN_WORKER.
   */
  readonly actions: readonly GameAction[];
  emit(event: EventPayload): void;
  /** Ask the core to store the retry checkpoint at the end of this step (call right before the finale). */
  requestCheckpoint(): void;
}

export type SimSystem = (state: GameState, ctx: SystemContext) => void;
