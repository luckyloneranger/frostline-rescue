import { describe, expect, it } from 'vitest';
import { deserializeState, serializeState } from '../../../src/sim';
import { createSim } from '../../../src/sim';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { LEVEL_4 } from '../../../src/content/level4';

describe('P2 saved-state field validation', () => {
  const cp = createSim({ level: LEVEL_4, balance: DEFAULT_BALANCE }).checkpoint();
  const withField = (patch: Record<string, unknown>): string => {
    const o = JSON.parse(cp.data) as Record<string, unknown>;
    return JSON.stringify({ ...o, ...patch });
  };
  it('accepts valid and absent fields', () => {
    expect(() => deserializeState(cp.data)).not.toThrow();
    expect(() => deserializeState(withField({ portableHeaters: [{ id: 'h', status: 'placed', x: 1, y: 2, ticksLeft: 5 }], hazards: { crossings: { a: 1 }, broken: [3], avalanches: { z: { phase: 'warning', ticksLeft: 4 } } } }))).not.toThrow();
  });
  it('rejects malformed fields', () => {
    for (const patch of [
      { portableHeaters: 'x' },
      { portableHeaters: [{ id: 1, status: 'placed', ticksLeft: 1 }] },
      { portableHeaters: [{ id: 'h', status: 'lit', ticksLeft: 1 }] },
      { portableHeaters: [{ id: 'h', status: 'placed', x: 'a', ticksLeft: 1 }] },
      { hazards: 5 },
      { hazards: { crossings: { a: -1 }, broken: [], avalanches: {} } },
      { hazards: { crossings: {}, broken: ['x'], avalanches: {} } },
      { hazards: { crossings: {}, broken: [], avalanches: { z: { phase: 'boom', ticksLeft: 1 } } } },
    ]) expect(() => deserializeState(withField(patch))).toThrow();
  });
  void serializeState;
});
