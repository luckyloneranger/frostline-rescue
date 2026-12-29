// OWNER: daily-challenge-ui (P2 stage B, P2-2). Pure view model for the Daily Challenge screen and
// summary. No DOM, no clock reads: the caller passes `now` and the stored history.
import { format, registerLocaleStrings } from '../../i18n/runtime';
import { registerStrings, t } from '../../ui/strings';
import { DAILY_STRINGS_EN, DAILY_STRINGS_ES } from './strings';
import { formatDuration } from '../../ui/summary';
import { getLevel } from '../../content/levels';
import type { DailyHistory, DailyResult, DailySummary } from '../history';
import type { DailyChallengeDef } from '../pool';
import { getDailyChallenge } from '../pool';
import { selectDailyForKey, dateKey, type DailySelection } from '../select';

let stringsRegistered = false;
/** Register the daily.* tables once (English base table and Spanish locale table). */
export function ensureDailyStrings(): void {
  if (stringsRegistered) return;
  stringsRegistered = true;
  registerStrings(DAILY_STRINGS_EN);
  registerLocaleStrings('es', DAILY_STRINGS_ES);
}

export const dx = (key: string, vars?: Readonly<Record<string, string | number>>): string => format(t(key), vars);

export const challengeTitle = (c: DailyChallengeDef): string => dx(`daily.challenge.${c.id}`);
export const modifierLabel = (kind: string): string => dx(`daily.modifier.${kind}`);
export const modifierDesc = (kind: string): string => dx(`daily.modifier.${kind}.desc`);

/** "3 of 3 stars, 5:12, 1520 points" or "Not finished". */
export function resultText(r: DailyResult): string {
  if (!r.completed) return dx('daily.result.notDone');
  return dx('daily.result.done', { stars: r.stars, time: formatDuration(r.timeSec), score: r.score });
}

/** Three star glyphs, filled for earned stars (decorative; pair with an aria label). */
export const starGlyphs = (n: number): string => '\u2605'.repeat(n) + '\u2606'.repeat(Math.max(0, 3 - n));

export interface HistoryRow {
  readonly date: string;
  readonly text: string;
  readonly stars: number;
  readonly today: boolean;
}

export interface DailyModel {
  readonly selection: DailySelection | null;
  readonly date: string;
  readonly title: string;
  readonly levelName: string;
  readonly modifier: string;
  readonly modifierDesc: string;
  readonly objective: string;
  readonly today: DailySummary | null;
  readonly playedToday: boolean;
  readonly best: string | null;
  readonly history: readonly HistoryRow[];
}

const rowText = (key: 'daily.historyRow' | 'daily.bestRow', s: DailySummary): string => {
  const c = getDailyChallenge(s.challengeId);
  return dx(key, { date: s.date, title: c ? challengeTitle(c) : s.challengeId, result: resultText(s.result) });
};

export function dailyModel(now: Date, history: DailyHistory): DailyModel {
  ensureDailyStrings();
  const date = dateKey(now);
  const selection = selectDailyForKey(date);
  const today = history.entries.find((e) => e.date === date) ?? null;
  const c = selection?.challenge ?? null;
  const base = c ? getLevel(c.levelId) : null;
  return {
    selection,
    date,
    title: c ? challengeTitle(c) : dx('daily.unavailable'),
    levelName: base ? t(base.nameKey) : '',
    modifier: c ? modifierLabel(c.modifier.kind) : '',
    modifierDesc: c ? modifierDesc(c.modifier.kind) : '',
    objective: c ? dx('daily.objective', { par: formatDuration(c.parSec) }) : '',
    today,
    playedToday: today !== null,
    best: history.best ? rowText('daily.bestRow', history.best) : null,
    history: history.entries.map((e) => ({ date: e.date, text: rowText('daily.historyRow', e), stars: e.result.stars, today: e.date === date })),
  };
}

export interface SummaryModel {
  readonly heading: string;
  readonly completed: boolean;
  readonly time: string;
  readonly score: string;
  readonly stars: number;
  readonly starsText: string;
  /** "New best result!" / "Your better attempt today is kept." / null. */
  readonly note: string | null;
}

/** `attempt` is this run; `before`/`after` are the stored history around recording it. */
export function summaryModel(attempt: DailySummary, before: DailyHistory, after: DailyHistory): SummaryModel {
  ensureDailyStrings();
  const r = attempt.result;
  const kept = after.entries.find((e) => e.date === attempt.date) ?? null;
  const newBest = r.completed && after.best === attempt && before.best !== attempt;
  const keptOther = kept !== null && kept !== attempt;
  return {
    heading: dx(r.completed ? 'daily.summary.done' : 'daily.summary.notDone'),
    completed: r.completed,
    time: r.completed ? formatDuration(r.timeSec) : '\u2013',
    score: String(r.score),
    stars: r.stars,
    starsText: dx('daily.summary.starsValue', { n: r.stars }),
    note: newBest ? dx('daily.summary.newBest') : keptOther ? dx('daily.summary.kept') : null,
  };
}
