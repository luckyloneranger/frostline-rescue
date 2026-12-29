// OWNER: level-editor-ui (P2 stage B, P2-1). Turns an edited level into one the normal game can run.
// Authored `custom.*` text keys are mapped to fixed editor strings (so they are localised), and
// tutorial prompts with authored text are dropped. Geometry, ids and rules are untouched, so the
// deterministic simulation behaves exactly as it would for a shipped level.
import type { LevelData } from '../../contracts';
import { CUSTOM_KEY_PREFIX } from '../model';
import { objectiveLabelKey } from './controller';

export function toPlaytestLevel(level: LevelData): LevelData {
  return {
    ...level,
    nameKey: level.nameKey.startsWith(CUSTOM_KEY_PREFIX) ? 'editor.playtest.name' : level.nameKey,
    objectives: level.objectives.map((o) => (o.labelKey.startsWith(CUSTOM_KEY_PREFIX) ? { ...o, labelKey: objectiveLabelKey(o) } : o)),
    tutorials: level.tutorials.filter((t) => !t.textKey.startsWith(CUSTOM_KEY_PREFIX)),
  };
}
