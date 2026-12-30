// Daily authored challenge pool (P2-2). Pure data + pure derivation; no UI, no network.
// Each challenge reuses an existing level and applies a modifier through additive weather/seed
// overrides on a COPY of the level, so registered levels and their hashes never change.
import type { LevelData } from '../contracts';
import { withStorm } from '../sim';
import { getLevel } from '../content/levels';

export type DailyModifierKind = 'severe-blizzard' | 'long-blizzard' | 'short-forecast' | 'whiteout' | 'speed-run' | 'fresh-start';

export interface DailyModifier {
  readonly kind: DailyModifierKind;
  /** Plain English label; i18n keys are added by the UI owner. */
  readonly label: string;
}

export interface DailyChallengeDef {
  readonly id: string;
  readonly levelId: string;
  readonly modifier: DailyModifier;
  readonly title: string;
  /** Completion time (seconds of game time) for three stars. */
  readonly parSec: number;
  /** Salt mixed into the date hash to derive the run's rngSeed. */
  readonly seedSalt: number;
}

export const DAILY_POOL: readonly DailyChallengeDef[] = [
  { id: 'daily-first-flame-storm', levelId: 'level-1', modifier: { kind: 'severe-blizzard', label: 'Severe blizzard' }, title: 'Storm at First Flame', parSec: 420, seedSalt: 101 },
  { id: 'daily-first-flame-rush', levelId: 'level-1', modifier: { kind: 'speed-run', label: 'Speed run' }, title: 'First Flame Rush', parSec: 300, seedSalt: 102 },
  { id: 'daily-first-flame-long-night', levelId: 'level-1', modifier: { kind: 'long-blizzard', label: 'Long blizzard' }, title: 'The Long Night', parSec: 480, seedSalt: 103 },
  { id: 'daily-second-camp-short-warning', levelId: 'level-2', modifier: { kind: 'short-forecast', label: 'Short forecast' }, title: 'Little Warning', parSec: 540, seedSalt: 104 },
  { id: 'daily-second-camp-storm', levelId: 'level-2', modifier: { kind: 'severe-blizzard', label: 'Severe blizzard' }, title: 'Second Camp Storm', parSec: 600, seedSalt: 105 },
  { id: 'daily-whiteout-watch', levelId: 'level-3', modifier: { kind: 'whiteout', label: 'Whiteout finale' }, title: 'Whiteout Watch', parSec: 660, seedSalt: 106 },
  { id: 'daily-third-camp-fresh', levelId: 'level-3', modifier: { kind: 'fresh-start', label: 'Fresh snow layout' }, title: 'Fresh Tracks', parSec: 640, seedSalt: 107 },
  { id: 'daily-coast-rush', levelId: 'level-4', modifier: { kind: 'speed-run', label: 'Speed run' }, title: 'Coast Rush', parSec: 600, seedSalt: 108 },
  { id: 'daily-coast-long-night', levelId: 'level-4', modifier: { kind: 'long-blizzard', label: 'Long blizzard' }, title: 'Coast Long Night', parSec: 720, seedSalt: 109 },
];

export function getDailyChallenge(id: string): DailyChallengeDef | null {
  return DAILY_POOL.find((c) => c.id === id) ?? null;
}

/**
 * Derive the playable level for a challenge. Returns a new object; the registered level is untouched.
 * `seed` should come from selectDaily(...).seed so the run is the same for everyone on that date.
 * Returns null if the base level is not registered.
 */
export function buildDailyLevel(challenge: DailyChallengeDef, seed: number): LevelData | null {
  const authored = getLevel(challenge.levelId);
  if (!authored) return null;
  // Challenges change the storm, so they always end in one.
  const base = withStorm(authored);
  const w = base.weather;
  let weather = w;
  switch (challenge.modifier.kind) {
    case 'severe-blizzard':
      weather = { ...w, severity: 'severe', blizzardSec: Math.max(w.blizzardSec, 45) };
      break;
    case 'long-blizzard':
      weather = { ...w, blizzardSec: 60 };
      break;
    case 'short-forecast':
      weather = { ...w, forecastSec: Math.max(5, Math.floor(w.forecastSec / 2)) };
      break;
    case 'whiteout':
      weather = { ...w, whiteout: true };
      break;
    case 'speed-run':
    case 'fresh-start':
      break;
  }
  return { ...base, weather, rngSeed: (seed >>> 0) || base.rngSeed };
}
