// Star goals (levels with `LevelData.parSec`): survive, bring everyone home before they freeze, and beat
// the clock. Pure. Goals are kept as bits, because each one can be earned on a different run.
import type { FinaleKind, LevelData, SimSnapshot } from '../contracts';
import { pt } from '../content/product-strings';

export interface StarView {
  readonly id: 'survive' | 'everyone' | 'time';
  readonly label: string;
  /** Reached in this run. */
  readonly earned: boolean;
  /** Reached in an earlier run. */
  readonly before: boolean;
}

const IDS = ['survive', 'everyone', 'time'] as const;

export function starBits(snap: SimSnapshot, level: LevelData | null): number | undefined {
  if (!level?.parSec) return undefined;
  const everyone = snap.survivors.every((s) => (s.status === 'resting' || s.status === 'worker') && !s.reachedTooLate);
  return 1 | (everyone ? 2 : 0) | (snap.timeSec <= level.parSec ? 4 : 0);
}

export function starViews(bits: number, before: number, parSec: number, finale?: FinaleKind): StarView[] {
  const time = `${Math.floor(parSec / 60)}:${String(Math.floor(parSec % 60)).padStart(2, '0')}`;
  return IDS.map((id, i) => ({ id, label: pt(id === 'survive' && finale ? `finale.${finale}.star` : `stars.${id}`, { time }), earned: (bits & (1 << i)) !== 0, before: (before & (1 << i)) !== 0 }));
}

/** "★★☆" for a card. */
export function starLine(bits: number): string {
  return IDS.map((_, i) => ((bits & (1 << i)) !== 0 ? '\u2605' : '\u2606')).join('');
}
