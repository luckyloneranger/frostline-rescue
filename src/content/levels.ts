// Level registry: levels load by id (spec 7.1, FR-12). Order defines unlock order.
import type { LevelData } from '../contracts';
import { LEVEL_1 } from './level1';
import { LEVEL_2 } from './level2';
import { LEVEL_3 } from './level3';
import { LEVEL_4 } from './level4';
import { TREK_LEVELS } from '../data/trek';

export const LEVELS: readonly LevelData[] = [LEVEL_1, LEVEL_2, LEVEL_3, LEVEL_4, ...TREK_LEVELS];
export const LEVEL_ORDER: readonly string[] = LEVELS.map((l) => l.id);

export function getLevel(id: string): LevelData | null {
  return LEVELS.find((l) => l.id === id) ?? null;
}
