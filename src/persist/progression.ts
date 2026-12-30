// Pure progression model (spec 7.1, 7.3, 7.5, FR-12). No storage, no clock.
// `order` is the level registry's id list (first entry is Level 1).
import type { LevelRecord, LevelSummaryStats, ProfileData, RunData } from './schema';

export type LevelOrder = readonly string[];

const EMPTY_RECORD: LevelRecord = { completions: 0, bestTicks: null, checkpointRetries: 0 };

export function isCompleted(profile: ProfileData, levelId: string): boolean {
  return profile.completedLevels.includes(levelId);
}

/** Level 1 is always unlocked; any other level unlocks when the one before it is completed. */
export function isUnlocked(profile: ProfileData, order: LevelOrder, levelId: string): boolean {
  const i = order.indexOf(levelId);
  if (i < 0) return false;
  if (i === 0 || isCompleted(profile, levelId)) return true;
  return isCompleted(profile, order[i - 1] as string);
}

export function unlockedLevels(profile: ProfileData, order: LevelOrder): string[] {
  return order.filter((id) => isUnlocked(profile, order, id));
}

/** Title shows Level Select only after Level 1 is completed (spec 7.1). */
export function canShowLevelSelect(profile: ProfileData, order: LevelOrder): boolean {
  const first = order[0];
  return first !== undefined && isCompleted(profile, first);
}

export function nextLevelId(order: LevelOrder, levelId: string): string | null {
  const i = order.indexOf(levelId);
  return i >= 0 && i + 1 < order.length ? (order[i + 1] as string) : null;
}

/** First unlocked level not yet completed; null when every level is complete. */
export function frontierLevelId(profile: ProfileData, order: LevelOrder): string | null {
  return order.find((id) => isUnlocked(profile, order, id) && !isCompleted(profile, id)) ?? null;
}

export type ContinueTarget =
  | { readonly kind: 'resume'; readonly levelId: string }
  | { readonly kind: 'start'; readonly levelId: string };

/**
 * Continue: resume a saved in-progress run, otherwise start the frontier level.
 * Null on a fresh profile (nothing to continue) or when all levels are done and no run is saved.
 */
export function continueTarget(profile: ProfileData, run: RunData | null, order: LevelOrder): ContinueTarget | null {
  if (run && order.includes(run.levelId) && isUnlocked(profile, order, run.levelId)) {
    return { kind: 'resume', levelId: run.levelId };
  }
  if (profile.completedLevels.length === 0) return null;
  const frontier = frontierLevelId(profile, order);
  return frontier ? { kind: 'start', levelId: frontier } : null;
}

/** Play: first launch goes straight to Level 1 (spec 7.1); later it starts the frontier level. */
export function playTarget(profile: ProfileData, order: LevelOrder): string | null {
  return frontierLevelId(profile, order) ?? order[0] ?? null;
}

export interface CompletionOptions {
  /** Unlocked next level, or null after the final level. */
  readonly next: string | null;
  readonly replay: string;
  readonly levelSelect: boolean;
}

/** Completion screen buttons (spec 7.5). Call with the profile after recordCompletion. */
export function completionOptions(profile: ProfileData, order: LevelOrder, levelId: string): CompletionOptions {
  const next = nextLevelId(order, levelId);
  return {
    next: next !== null && isUnlocked(profile, order, next) ? next : null,
    replay: levelId,
    levelSelect: canShowLevelSelect(profile, order),
  };
}

/** Tutorials may be turned off only when replaying a completed level (spec 7.3). */
export function canDisableTutorials(profile: ProfileData, levelId: string): boolean {
  return isCompleted(profile, levelId);
}

/** Whether tutorials run for this attempt, given the player's setting. */
export function tutorialsEnabledFor(profile: ProfileData, levelId: string, tutorialsSetting: boolean): boolean {
  return tutorialsSetting || !canDisableTutorials(profile, levelId);
}

function withRecord(profile: ProfileData, levelId: string, f: (r: LevelRecord) => LevelRecord): ProfileData {
  const prev = profile.levels[levelId] ?? EMPTY_RECORD;
  return { ...profile, levels: { ...profile.levels, [levelId]: f(prev) } };
}

/**
 * P1: which of two summaries is the better run. More survivors rescued wins, then more optional
 * caches, then the faster time. Deterministic; ties keep the existing best.
 */
export function betterSummary(prev: LevelSummaryStats | undefined, next: LevelSummaryStats): LevelSummaryStats {
  if (!prev) return next;
  if (next.survivorsRescued !== prev.survivorsRescued) return next.survivorsRescued > prev.survivorsRescued ? next : prev;
  if (next.cachesFound !== prev.cachesFound) return next.cachesFound > prev.cachesFound ? next : prev;
  return next.ticks < prev.ticks ? next : prev;
}

/**
 * Record a level completion. Returns a new profile; the input is not mutated.
 * P1 additive: an optional summary becomes `lastSummary` and, when better, `bestSummary`.
 */
export function recordCompletion(profile: ProfileData, levelId: string, ticks: number, summary?: LevelSummaryStats): ProfileData {
  const completedLevels = isCompleted(profile, levelId) ? profile.completedLevels : [...profile.completedLevels, levelId];
  const t = Number.isInteger(ticks) && ticks >= 0 ? ticks : null;
  return withRecord({ ...profile, completedLevels, lastPlayedLevelId: levelId }, levelId, (r) => ({
    ...r,
    completions: r.completions + 1,
    bestTicks: t === null ? r.bestTicks : r.bestTicks === null ? t : Math.min(r.bestTicks, t),
    ...(summary ? { lastSummary: summary, bestSummary: betterSummary(r.bestSummary, summary) } : {}),
    // Stars add up over runs, so one replay can go for speed and another for saving everyone.
    ...(summary?.stars !== undefined ? { stars: (r.stars ?? 0) | summary.stars } : {}),
  }));
}

export function recordLevelStarted(profile: ProfileData, levelId: string): ProfileData {
  return profile.lastPlayedLevelId === levelId ? profile : { ...profile, lastPlayedLevelId: levelId };
}

export function recordCheckpointRetry(profile: ProfileData, levelId: string): ProfileData {
  return withRecord(profile, levelId, (r) => ({ ...r, checkpointRetries: r.checkpointRetries + 1 }));
}
