// CONTRACTS-FROZEN: only the integrator may change files in src/contracts/.
// Public API of the deterministic simulation consumed by the app, renderer and tests.
import type { ActionResult, GameAction } from './actions';
import type { BalanceConfig, LevelData } from './level-schema';
import type { Checkpoint, SimSnapshot } from './snapshots';

export interface SimOptions {
  readonly level: LevelData;
  readonly balance: BalanceConfig;
  /** Overrides level.rngSeed (tests/replays). */
  readonly seed?: number;
}

export interface Sim {
  /** Validate and queue an action for the next step. Invalid actions are rejected without changing state. */
  enqueue(action: GameAction): ActionResult;
  /** Advance exactly one fixed 50 ms step (no-op for time while paused). Optional actions are enqueued first. */
  step(actions?: readonly GameAction[]): SimSnapshot;
  /** Latest immutable snapshot. */
  snapshot(): SimSnapshot;
  /** Serialize current state. */
  checkpoint(): Checkpoint;
  /** Replace current state with a checkpoint. The optional second argument also reinstates the pre-finale retry checkpoint (persisted retry, FR-11); omitted keeps the current one. Throws on schema/level mismatch or corrupt data. */
  restore(checkpoint: Checkpoint, retryCheckpoint?: Checkpoint | null): void;
  /** Hash of the canonical serialized state (determinism checks). */
  stateHash(): string;
}

export type CreateSim = (options: SimOptions) => Sim;
