// Integrator-owned. Fixed 50 ms accumulator with max 5 catch-up steps (spec 11.2).
// Pure: the caller supplies frame deltas; no wall-clock reads here.
import { MAX_CATCH_UP_STEPS, SIM_TICK_MS } from '../contracts';

export interface FixedStepRunner {
  /** Returns how many sim steps to run for this frame and the interpolation alpha. */
  advance(frameDeltaMs: number): { steps: number; alpha: number; dropped: boolean };
  setPaused(paused: boolean): void;
  readonly paused: boolean;
}

export function createFixedStepRunner(): FixedStepRunner {
  let acc = 0;
  let paused = false;
  return {
    advance(frameDeltaMs) {
      if (paused || !Number.isFinite(frameDeltaMs) || frameDeltaMs <= 0) return { steps: 0, alpha: 0, dropped: false };
      acc += frameDeltaMs;
      let steps = Math.floor(acc / SIM_TICK_MS);
      let dropped = false;
      if (steps > MAX_CATCH_UP_STEPS) {
        steps = MAX_CATCH_UP_STEPS;
        acc = 0; // drop backlog instead of a large variable delta
        dropped = true;
      } else acc -= steps * SIM_TICK_MS;
      return { steps, alpha: dropped ? 0 : acc / SIM_TICK_MS, dropped };
    },
    setPaused(p) {
      paused = p;
      if (p) acc = 0;
    },
    get paused() {
      return paused;
    },
  };
}
