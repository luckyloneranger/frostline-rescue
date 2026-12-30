import { describe, expect, it } from 'vitest';
import type { LevelData } from '../../../src/contracts';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { LEVELS } from '../../../src/content/levels';
import { LEVEL_1 } from '../../../src/content/level1';
import { createSaveStore, createMemoryStorage, levelMapId, runFitsLevel } from '../../../src/persist';
import { createSim } from '../../../src/sim';
import { createShell, type ShellView } from '../../../src/app/shell';

const save = (level: LevelData, map?: string) => {
  const sim = createSim({ level, balance: DEFAULT_BALANCE });
  for (let i = 0; i < 40; i++) sim.step();
  return { levelId: level.id, current: sim.checkpoint(), retry: null, ...(map ? { map } : {}) };
};
const row = LEVEL_1.collision[2]!;
const moved: LevelData = { ...LEVEL_1, collision: LEVEL_1.collision.map((r, y) => (y === 2 ? row.slice(0, 5) + (row[5] === '#' ? '.' : '#') + row.slice(6) : r)) };

describe('a saved run and its map', () => {
  it('accepts every level as it is, with or without a stamp', () => {
    for (const l of LEVELS) {
      expect(runFitsLevel(save(l), l), l.id).toBe(true);
      expect(runFitsLevel(save(l, levelMapId(l)), l), l.id).toBe(true);
    }
  });
  it('refuses a stamped run once the map changes, but not after a change of tuning or text', () => {
    const run = save(LEVEL_1, levelMapId(LEVEL_1));
    expect(runFitsLevel(run, moved)).toBe(false);
    expect(runFitsLevel(run, { ...LEVEL_1, parSec: 1, tutorials: [], exposure: 2 })).toBe(true);
  });
  it('refuses an old unstamped run whose map size, people or supplies no longer match', () => {
    const run = save(LEVEL_1);
    expect(runFitsLevel(run, { ...LEVEL_1, height: LEVEL_1.height - 1 })).toBe(false);
    expect(runFitsLevel(run, { ...LEVEL_1, entities: LEVEL_1.entities.filter((e) => e.kind !== 'survivor') })).toBe(false);
    expect(runFitsLevel(run, { ...LEVEL_1, entities: LEVEL_1.entities.map((e) => (e.kind === 'resource' ? { ...e, x: e.x + 1 } : e)) })).toBe(false);
  });
  it('the title screen drops such a run, says why and forgets it', async () => {
    const storage = createMemoryStorage();
    const make = (level: LevelData) => {
      const titles: { canContinue: boolean; notice: string | null }[] = [];
      const none = (): void => undefined;
      const view: ShellView = { showLoading: none, showTitle: (m) => titles.push(m), showSettings: none, showLevels: none, hideMenus: none, applySettings: none, notice: none };
      const store = createSaveStore({ primary: storage });
      return { titles, store, shell: createShell({ store, order: [level.id], levelName: (i) => i, level: () => level, view, launch: none, stopGame: none }) };
    };
    const a = make(LEVEL_1);
    await a.shell.init();
    await a.shell.saveRun('level-1', save(LEVEL_1).current, null);
    const same = make(LEVEL_1);
    await same.shell.init();
    expect(same.shell.run?.map).toBe(levelMapId(LEVEL_1));
    const b = make(moved);
    await b.shell.init();
    expect(b.shell.run).toBeNull();
    expect(b.titles.at(-1)?.notice).toContain('changed');
    expect((await b.store.loadRun()).value).toBeNull();
  });
});
