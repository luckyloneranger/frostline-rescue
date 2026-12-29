// Daily summary model, scoring, and local history persisted through the injectable KeyValueStorage.
import type { KeyValueStorage } from '../persist/storage';
import type { DailyChallengeDef, DailyModifierKind } from './pool';
import { getDailyChallenge } from './pool';
import { isValidDateKey } from './select';

export const DAILY_STORAGE_KEY = 'daily-history';
export const DAILY_HISTORY_VERSION = 1;
export const DAILY_HISTORY_MAX = 60;

export interface DailyResult {
  readonly completed: boolean;
  /** Game-time seconds; 0 when not completed. */
  readonly timeSec: number;
  readonly score: number;
  readonly stars: 0 | 1 | 2 | 3;
}

export interface DailySummary {
  readonly date: string;
  readonly challengeId: string;
  readonly modifier: DailyModifierKind;
  readonly result: DailyResult;
}

export interface DailyHistory {
  readonly version: 1;
  /** Newest first, one entry per date, at most DAILY_HISTORY_MAX. */
  readonly entries: readonly DailySummary[];
  /** Highest-scoring completed result ever recorded (survives history trimming). */
  readonly best: DailySummary | null;
}

export const EMPTY_DAILY_HISTORY: DailyHistory = { version: 1, entries: [], best: null };

/** Stars: 0 not completed, 1 completed, 2 within 1.5x par, 3 within par. Score: 1000 base + up to 1000 time bonus. */
export function scoreDaily(challenge: DailyChallengeDef, completed: boolean, timeSec: number): DailyResult {
  if (!completed || !Number.isFinite(timeSec) || timeSec < 0) return { completed: false, timeSec: 0, score: 0, stars: 0 };
  const t = Math.round(timeSec * 10) / 10;
  const stars = t <= challenge.parSec ? 3 : t <= challenge.parSec * 1.5 ? 2 : 1;
  const bonus = Math.max(0, Math.round(1000 * (1 - t / (challenge.parSec * 2))));
  return { completed: true, timeSec: t, score: 1000 + bonus, stars };
}

export function summarize(date: string, challenge: DailyChallengeDef, completed: boolean, timeSec: number): DailySummary {
  return { date, challengeId: challenge.id, modifier: challenge.modifier.kind, result: scoreDaily(challenge, completed, timeSec) };
}

/** Cap on stored history text, checked before JSON.parse (60 entries need well under 32 KB). */
export const DAILY_HISTORY_MAX_CHARS = 64 * 1024;
const CHALLENGE_ID_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;

const MODIFIERS: ReadonlySet<string> = new Set(['severe-blizzard', 'long-blizzard', 'short-forecast', 'whiteout', 'speed-run', 'fresh-start']);

function sanitizeResult(r: unknown): DailyResult | null {
  if (!r || typeof r !== 'object') return null;
  const o = r as Record<string, unknown>;
  const { completed, timeSec, score, stars } = o;
  if (typeof completed !== 'boolean' || typeof timeSec !== 'number' || typeof score !== 'number') return null;
  if (!Number.isFinite(timeSec) || !Number.isFinite(score) || timeSec < 0 || score < 0) return null;
  if (stars !== 0 && stars !== 1 && stars !== 2 && stars !== 3) return null;
  return { completed, timeSec, score, stars };
}

function sanitizeSummary(s: unknown): DailySummary | null {
  if (!s || typeof s !== 'object') return null;
  const o = s as Record<string, unknown>;
  if (!isValidDateKey(o.date) || typeof o.challengeId !== 'string' || !CHALLENGE_ID_PATTERN.test(o.challengeId) || typeof o.modifier !== 'string' || !MODIFIERS.has(o.modifier)) return null;
  const result = sanitizeResult(o.result);
  if (!result) return null;
  return { date: o.date, challengeId: o.challengeId, modifier: o.modifier as DailyModifierKind, result };
}

/** Parse stored text; any corruption yields an empty (or partially recovered) history, never a throw. */
export function parseHistory(raw: string | null): DailyHistory {
  if (typeof raw !== 'string' || raw.length > DAILY_HISTORY_MAX_CHARS) return EMPTY_DAILY_HISTORY;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return EMPTY_DAILY_HISTORY;
  }
  if (!data || typeof data !== 'object' || (data as { version?: unknown }).version !== DAILY_HISTORY_VERSION) return EMPTY_DAILY_HISTORY;
  const rawEntries = (data as { entries?: unknown }).entries;
  const seen = new Set<string>();
  const entries: DailySummary[] = [];
  if (Array.isArray(rawEntries)) {
    for (const e of rawEntries) {
      const s = sanitizeSummary(e);
      if (s && !seen.has(s.date)) {
        seen.add(s.date);
        entries.push(s);
      }
    }
  }
  entries.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const best = sanitizeSummary((data as { best?: unknown }).best);
  return { version: 1, entries: entries.slice(0, DAILY_HISTORY_MAX), best: best && best.result.completed ? best : null };
}

/** True when `a` should replace `b` for the same date or as overall best. */
export function isBetter(a: DailySummary, b: DailySummary | null): boolean {
  if (!b) return true;
  if (a.result.score !== b.result.score) return a.result.score > b.result.score;
  return a.result.completed && !b.result.completed;
}

/** Pure: add a result. One entry per date keeps the better attempt; history is bounded; best updates on completion. */
export function recordResult(history: DailyHistory, summary: DailySummary): DailyHistory {
  const existing = history.entries.find((e) => e.date === summary.date) ?? null;
  const keep = existing && !isBetter(summary, existing) ? existing : summary;
  const rest = history.entries.filter((e) => e.date !== summary.date);
  const entries = [keep, ...rest].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, DAILY_HISTORY_MAX);
  const best = summary.result.completed && isBetter(summary, history.best) ? summary : history.best;
  return { version: 1, entries, best };
}

export interface DailyStore {
  load(): Promise<DailyHistory>;
  /** Record and persist. Resolves to the new history; a storage failure is swallowed (in-memory result still returned). */
  record(summary: DailySummary): Promise<DailyHistory>;
  /** Entry for a date, or null. */
  get(date: string): Promise<DailySummary | null>;
  clear(): Promise<void>;
}

export function createDailyStore(storage: KeyValueStorage, key = DAILY_STORAGE_KEY): DailyStore {
  const load = async (): Promise<DailyHistory> => {
    try {
      return parseHistory(await storage.get(key));
    } catch {
      return EMPTY_DAILY_HISTORY;
    }
  };
  return {
    load,
    async record(summary) {
      const next = recordResult(await load(), summary);
      try {
        await storage.set(key, JSON.stringify(next));
      } catch {
        /* quota or unavailable: keep playing */
      }
      return next;
    },
    async get(date) {
      return (await load()).entries.find((e) => e.date === date) ?? null;
    },
    async clear() {
      try {
        await storage.remove(key);
      } catch {
        /* ignore */
      }
    },
  };
}

/** Resolve the challenge definition for a stored summary (null if the pool no longer has it). */
export function challengeFor(summary: DailySummary): DailyChallengeDef | null {
  return getDailyChallenge(summary.challengeId);
}
