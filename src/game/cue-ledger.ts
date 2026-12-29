// OWNER: phaser-render-input
// Ensures each simulation tick's event cues play at most once, whether the scene receives a
// snapshot through ingestStep (per step) or applySnapshot (per frame). Pure.

export interface CueLedger {
  /**
   * True when `tick` differs from the last claimed tick. A repeat of the same tick (several frames
   * between steps, or ingestStep followed by applySnapshot) returns false. A lower tick means the
   * sim rewound (restart / checkpoint restore) and is accepted.
   */
  claim(tick: number): boolean;
  /** Forget history (restart / checkpoint restore rewinds ticks). */
  reset(): void;
}

export function createCueLedger(): CueLedger {
  let last = -1;
  return {
    claim(tick) {
      if (tick === last) return false;
      last = tick;
      return true;
    },
    reset() {
      last = -1;
    },
  };
}
