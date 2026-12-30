// Every registered level passes the spec 11.8 validator (src/content/validate-level.ts) with the
// strings the shipped game registers, including the Level 3 heater references.
import { describe, expect, it } from 'vitest';
import { LEVEL_3_STRINGS } from '../../src/content/level3';
import { LEVEL_4_STRINGS } from '../../src/content/level4';
import { TREK_STRINGS } from '../../src/data/trek';
import { LEVELS } from '../../src/content/levels';
import { validateLevel } from '../../src/content/validate-level';
import { STRINGS_EN } from '../../src/ui/strings';

const STRINGS = { ...STRINGS_EN, ...LEVEL_3_STRINGS, ...LEVEL_4_STRINGS, ...TREK_STRINGS };

describe('registered levels validate', () => {
  for (const level of LEVELS) {
    it(`${level.id} has no validator issues`, () => {
      expect(validateLevel(level, { strings: STRINGS })).toEqual([]);
    });
  }

  it('rejects a heater that depends on a missing pad, sits out of bounds or reuses an id', () => {
    const l3 = LEVELS[2]!;
    const bad = { ...l3, heaters: [{ id: 'pad-furnace-1', x: 99, y: 2, requires: ['pad-nope'] }] };
    const codes = validateLevel(bad, { strings: STRINGS }).map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(['duplicate-id', 'out-of-bounds', 'missing-dependency']));
  });
});
