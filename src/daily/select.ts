// Deterministic daily selection keyed ONLY by the local calendar date string (YYYY-MM-DD).
import { DAILY_POOL, type DailyChallengeDef, type DailyModifier } from './pool';

/** Local calendar date as YYYY-MM-DD, from the Date's local getters. */
export function dateKey(d: Date): string {
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const day = d.getDate();
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidDateKey(s: unknown): s is string {
  if (typeof s !== 'string') return false;
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  const dim = [31, y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1] as number;
  return d <= dim;
}

/** 32-bit FNV-1a over UTF-16 code units. */
export function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export interface DailySelection {
  readonly date: string;
  readonly challenge: DailyChallengeDef;
  readonly modifier: DailyModifier;
  /** Seed for the run's deterministic RNG; same for everyone on this date. */
  readonly seed: number;
}

export function selectDailyForKey(date: string, pool: readonly DailyChallengeDef[] = DAILY_POOL): DailySelection | null {
  if (!isValidDateKey(date) || pool.length === 0) return null;
  const h = fnv1a(`frostline-daily:${date}`);
  const challenge = pool[h % pool.length] as DailyChallengeDef;
  const seed = fnv1a(`frostline-seed:${date}:${challenge.seedSalt}`) || 1;
  return { date, challenge, modifier: challenge.modifier, seed };
}

/** Pick today's challenge from a Date using its LOCAL calendar date only. */
export function selectDaily(now: Date, pool: readonly DailyChallengeDef[] = DAILY_POOL): DailySelection {
  const sel = selectDailyForKey(dateKey(now), pool);
  if (!sel) throw new Error('Daily pool is empty or date is invalid');
  return sel;
}
