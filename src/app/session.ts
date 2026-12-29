// Pure game session: one sim plus the fixed-step runner, with the visibility pause rule (spec 7.4).
// No DOM, no clock: the caller supplies frame deltas. While hidden or paused, no step runs, so no
// fuel, countdown or weather timer can advance.
import type { BalanceConfig, Checkpoint, GameAction, LevelData, Sim, SimSnapshot } from '../contracts';
import { createSim } from '../sim';
import { createFixedStepRunner, type FixedStepRunner } from './fixed-step-runner';

export type SaveReason = 'deposit' | 'build' | 'rescue' | 'checkpoint' | 'pause';

export interface SessionFrame {
  readonly snapshot: SimSnapshot;
  readonly alpha: number;
  /** Every snapshot stepped this frame, in order. */
  readonly stepped: readonly SimSnapshot[];
  readonly saveReasons: readonly SaveReason[];
}

export interface Session {
  readonly sim: Sim;
  readonly runner: FixedStepRunner;
  readonly levelId: string;
  /** Advance by a frame delta. `input` is drained into the first step. */
  frame(deltaMs: number, input?: () => readonly GameAction[]): SessionFrame;
  /** Tab visibility change. Returns true when a resume overlay must be shown (hidden -> visible). */
  setHidden(hidden: boolean): boolean;
  readonly hidden: boolean;
  /** True from tab return until the player resumes. */
  readonly awaitingResume: boolean;
  /** True once the level is won: the run is over and must not be saved as in progress. */
  readonly finished: boolean;
  /** Player resumed from the compact overlay or the pause dialog. */
  resume(): void;
  /** Pre-finale retry checkpoint (null before the forecast). */
  retryCheckpoint(): Checkpoint | null;
  /** Route a HUD/UI action through the session so runner state and retry bookkeeping stay right. */
  dispatch(action: GameAction): void;
}

export interface SessionOptions {
  readonly level: LevelData;
  readonly balance: BalanceConfig;
  readonly current?: Checkpoint | null;
  readonly retry?: Checkpoint | null;
}

export function createSession(opts: SessionOptions): Session {
  const sim = createSim({ level: opts.level, balance: opts.balance });
  const runner = createFixedStepRunner();
  let retry: Checkpoint | null = opts.retry ?? null;
  let hidden = false;
  let awaitingResume = false;
  const pending: SaveReason[] = [];

  if (opts.current) sim.restore(opts.current, retry);
  const reasonsFor = (snap: SimSnapshot): SaveReason[] => {
    const out: SaveReason[] = [];
    for (const e of snap.events) {
      if (e.type === 'ResourcesDeposited') out.push('deposit');
      else if (e.type === 'BuildingCompleted') out.push('build');
      else if (e.type === 'SurvivorRescued') out.push('rescue');
      else if (e.type === 'CheckpointCreated') {
        retry = sim.checkpoint();
        out.push('checkpoint');
      } else if (e.type === 'LevelRestarted') retry = null;
      else if (e.type === 'Paused') out.push('pause');
    }
    return out;
  };

  // A restored run always opens paused so the player is ready (no time passes before they resume).
  const pauseNow = (): void => {
    if (sim.snapshot().phase === 'playing' || sim.snapshot().phase === 'blizzard') {
      sim.enqueue({ type: 'PAUSE' });
      pending.push(...reasonsFor(sim.step()));
    }
  };

  const session: Session = {
    sim,
    runner,
    levelId: opts.level.id,
    frame(deltaMs, input) {
      const { steps, alpha } = runner.advance(deltaMs);
      const stepped: SimSnapshot[] = [];
      const reasons: SaveReason[] = pending.splice(0);
      for (let i = 0; i < steps; i++) {
        const snap = sim.step(i === 0 && input ? input() : undefined);
        stepped.push(snap);
        reasons.push(...reasonsFor(snap));
      }
      return { snapshot: stepped.length > 0 ? (stepped[stepped.length - 1] as SimSnapshot) : sim.snapshot(), alpha, stepped, saveReasons: reasons };
    },
    setHidden(h) {
      if (h === hidden) return false;
      hidden = h;
      if (h) {
        runner.setPaused(true);
        pauseNow();
        return false;
      }
      awaitingResume = sim.snapshot().phase === 'paused';
      // Won and failed runs show no resume overlay, so nothing else would restart the runner and
      // Retry / Restart would never be processed.
      runner.setPaused(awaitingResume);
      return awaitingResume;
    },
    get hidden() {
      return hidden;
    },
    get awaitingResume() {
      return awaitingResume;
    },
    get finished() {
      return sim.snapshot().phase === 'won';
    },
    resume() {
      awaitingResume = false;
      if (hidden) return;
      runner.setPaused(false);
      if (sim.snapshot().phase === 'paused') {
        sim.enqueue({ type: 'RESUME' });
        pending.push(...reasonsFor(sim.step()));
      }
    },
    retryCheckpoint: () => retry,
    dispatch(action) {
      if (action.type === 'RESUME') {
        session.resume();
        return;
      }
      if (hidden) return;
      sim.enqueue(action);
    },
  };

  if (opts.current) {
    pauseNow();
    awaitingResume = sim.snapshot().phase === 'paused';
    runner.setPaused(awaitingResume); // a restored failed run must still accept Retry / Restart
  }
  return session;
}
