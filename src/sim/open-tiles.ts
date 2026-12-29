// Additive (Level 2): derives the effective level for a step. Tiles opened by a pad with
// `opensTiles` become ground ('.'). With no opened tiles the authored level is returned as is,
// so Level 1 behaviour and checkpoints are unchanged.
import type { LevelData } from '../contracts';

let cacheKey = '';
let cacheBase: LevelData | null = null;
let cacheOut: LevelData | null = null;

export function effectiveLevel(level: LevelData, opened: readonly number[] | undefined, broken?: readonly number[]): LevelData {
  const hasBroken = broken !== undefined && broken.length > 0;
  if ((!opened || opened.length === 0) && !hasBroken) return level;
  const key = `${opened ? opened.join(',') : ''}|${hasBroken ? broken.join(',') : ''}`;
  if (cacheBase === level && cacheKey === key && cacheOut) return cacheOut;
  const rows = level.collision.map((r) => r.split(''));
  for (const i of opened ?? []) {
    const x = i % level.width;
    const y = (i - x) / level.width;
    if (rows[y] && rows[y]![x] === 'x') rows[y]![x] = '.';
  }
  // P2 (FR-17): broken fragile ice becomes open water.
  for (const i of broken ?? []) {
    const x = i % level.width;
    const y = (i - x) / level.width;
    if (rows[y] && rows[y]![x] === '.') rows[y]![x] = '~';
  }
  cacheOut = { ...level, collision: rows.map((r) => r.join('')) };
  cacheBase = level;
  cacheKey = key;
  return cacheOut;
}
