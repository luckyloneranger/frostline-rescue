import { describe, expect, it } from 'vitest';
import { TREK_LEVELS, TREK_STRINGS } from '../../src/data/trek';
import { LEVEL_3_STRINGS } from '../../src/content/level3';
import { LEVEL_4_STRINGS } from '../../src/content/level4';
import { validateLevel } from '../../src/content/validate-level';
import { STRINGS_EN } from '../../src/ui/strings';

const STRINGS = { ...STRINGS_EN, ...LEVEL_3_STRINGS, ...LEVEL_4_STRINGS, ...TREK_STRINGS };
describe('trek levels', () => {
  it.each(TREK_LEVELS.map((l) => [l.id, l] as const))('%s has no validator issues', (_id, level) => {
    expect(validateLevel(level, { strings: STRINGS })).toEqual([]);
  });
});
