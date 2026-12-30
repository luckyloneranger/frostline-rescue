// P1 completion summary (spec 7.5, P1-3). Owner: product.
// Pure: builds the persisted LevelSummaryStats from the final snapshot, and the rows, camp
// condition, highlight and personal-best note shown on the completion screen and level cards.
// No DOM, no clock. Every user-facing string goes through src/content/product-strings.ts.
import type { LevelData, SimSnapshot } from '../contracts';
import { pt } from '../content/product-strings';
import { starBits } from './stars';
import type { LevelRecord, LevelSummaryStats } from '../persist';
import { t } from './strings';

export type CampCondition = 'blazing' | 'steady' | 'low' | 'embers';

export interface SummaryRow {
  readonly id: 'rescued' | 'time' | 'caches' | 'camp' | 'inTime';
  readonly label: string;
  readonly value: string;
}

/** Ticks are 50 ms (SIM_TICK_MS); kept local so this stays a pure UI helper. */
const TICK_SEC = 0.05;

export function formatDuration(totalSec: number): string {
  const s = Math.max(0, Math.ceil(totalSec - 1e-9));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

export function formatTicks(ticks: number): string {
  return formatDuration(ticks * TICK_SEC);
}

export function optionalCacheIds(level: LevelData | null): Set<string> {
  return new Set((level?.entities ?? []).filter((e) => e.kind === 'resource' && !e.mandatory).map((e) => e.id));
}

/** Stats for a finished run. `collapses` comes from the HUD tracker (resets on restart and retry). */
export function summaryStats(snap: SimSnapshot, level: LevelData | null, collapses: number): LevelSummaryStats {
  const optional = optionalCacheIds(level);
  const rescued = snap.survivors.filter((s) => s.status === 'resting' || s.status === 'worker').length;
  const fuel = snap.camp.maxFuel > 0 ? Math.min(1, Math.max(0, snap.camp.fuel / snap.camp.maxFuel)) : 0;
  const stars = starBits(snap, level);
  return {
    ticks: Math.max(0, Math.floor(snap.tick)),
    survivorsRescued: rescued,
    survivorsTotal: snap.survivors.length,
    cachesFound: snap.resources.filter((r) => optional.has(r.id) && r.revealed).length,
    cachesTotal: optional.size,
    endFuelFraction: Math.round(fuel * 1000) / 1000,
    collapses: Math.max(0, Math.floor(collapses)),
    ...(snap.sled?.attached === true ? { sledUsed: true } : {}),
    ...(stars !== undefined ? { stars } : {}),
  };
}

export function campCondition(endFuelFraction: number): CampCondition {
  if (endFuelFraction >= 0.6) return 'blazing';
  if (endFuelFraction >= 0.3) return 'steady';
  if (endFuelFraction > 0) return 'low';
  return 'embers';
}

export function campConditionText(endFuelFraction: number): string {
  return pt('summary.campValue', { state: pt(`summary.camp.${campCondition(endFuelFraction)}`), pct: Math.round(endFuelFraction * 100) });
}

/**
 * One highlight per run, most notable first: every optional cache, the sled, no collapses, a
 * blazing fire, then the default line. Keys reuse the P0 `won.highlight.*` strings where they exist.
 */
export function highlightKey(stats: LevelSummaryStats): string {
  if (stats.cachesTotal > 0 && stats.cachesFound >= stats.cachesTotal) return 'summary.highlight.allCaches';
  if (stats.sledUsed === true) return 'summary.highlight.sled';
  if (stats.collapses === 0) return 'won.highlight.noCollapse';
  if (campCondition(stats.endFuelFraction) === 'blazing') return 'summary.highlight.blazing';
  return 'won.highlight.default';
}

export function highlightText(stats: LevelSummaryStats): string {
  return pt(highlightKey(stats));
}

export function summaryRows(stats: LevelSummaryStats): SummaryRow[] {
  return [
    { id: 'rescued', label: pt('summary.rescued'), value: pt('summary.count', { a: stats.survivorsRescued, b: stats.survivorsTotal }) },
    { id: 'time', label: pt('summary.time'), value: formatTicks(stats.ticks) },
    { id: 'caches', label: pt('summary.caches'), value: pt('summary.count', { a: stats.cachesFound, b: stats.cachesTotal }) },
    { id: 'camp', label: pt('summary.camp'), value: campConditionText(stats.endFuelFraction) },
  ];
}

/**
 * Personal-best note, comparing this run with the record from BEFORE it was saved:
 * "First clear!", "New best time!", or the standing best time. Null when there is nothing to say.
 */
export function personalBestNote(stats: LevelSummaryStats, before: LevelRecord | undefined): string | null {
  if (!before || before.completions === 0) return pt('summary.note.firstClear');
  if (before.bestTicks === null || stats.ticks < before.bestTicks) return pt('summary.note.newBest');
  return pt('summary.note.best', { time: formatTicks(before.bestTicks) });
}

/** Completion buttons in a fixed order: Next (when unlocked), Replay, Level select. */
export interface SummaryButton {
  readonly id: 'next' | 'replay' | 'level-select';
  readonly label: string;
}

export function summaryButtons(opts: { readonly next: string | null; readonly levelSelect: boolean }): SummaryButton[] {
  const out: SummaryButton[] = [];
  if (opts.next) out.push({ id: 'next', label: pt('summary.btn.next') });
  out.push({ id: 'replay', label: pt('summary.btn.replay') });
  if (opts.levelSelect) out.push({ id: 'level-select', label: pt('summary.btn.levels') });
  return out;
}

/** Re-exported so callers need one import for the title (P0 key). */
export function summaryTitle(): string {
  return t('won.title');
}
