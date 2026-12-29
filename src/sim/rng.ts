// Seeded deterministic RNG (mulberry32). The RNG state lives in GameState.rngState so
// checkpoints restore it exactly. Never use Math.random or wall-clock time in src/sim/.

export function normalizeSeed(seed: number): number {
  return (Math.trunc(seed) >>> 0) || 0x9e3779b9;
}

/** Advance the state and return [nextState, value in [0, 1)]. Pure. */
export function rngNext(state: number): [number, number] {
  const next = (state + 0x6d2b79f5) >>> 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [next, value];
}

/** Mutable RNG view bound to a holder object (GameState). */
export interface Rng {
  next(): number;
  /** Integer in [min, maxExclusive). */
  int(min: number, maxExclusive: number): number;
}

export function bindRng(holder: { rngState: number }): Rng {
  return {
    next() {
      const [s, v] = rngNext(holder.rngState);
      holder.rngState = s;
      return v;
    },
    int(min, maxExclusive) {
      return min + Math.floor(this.next() * (maxExclusive - min));
    },
  };
}
