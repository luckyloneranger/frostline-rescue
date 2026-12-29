// Whiteout visibility reduction (FR-10, Level 3 finale). Render-only. Prefers the sim's additive
// `snapshot.visibilityFactor` (eases in over 3 s); falls back to the level's `weather.whiteout` flag.
import type { LevelData, SimSnapshot } from '../contracts';

/** Lowest visibility the sim reports during a whiteout (matches src/sim/snapshot.ts WHITEOUT_VISIBILITY). */
const MIN_VISIBILITY = 0.35;

export function whiteoutAlpha(level: LevelData | null, snap: SimSnapshot): number {
  if (typeof snap.visibilityFactor === 'number') {
    const a = (1 - snap.visibilityFactor) / (1 - MIN_VISIBILITY);
    return Math.max(0, Math.min(1, a));
  }
  const flagged = level?.weather.whiteout === true;
  return flagged && snap.weather.stage === 'blizzard' ? 1 : 0;
}
