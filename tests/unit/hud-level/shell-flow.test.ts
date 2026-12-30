// Shell flow: title, Play, Continue, level select unlock, completion options, settings, reset (spec 7.1, 7.3, 7.5, 11.9).
import { describe, expect, it } from 'vitest';
import { createShell, type LaunchRequest, type LevelRow, type ShellView, type TitleModel } from '../../../src/app/shell';
import { createSaveStore, createMemoryStorage, type SaveStore } from '../../../src/persist';
import { LEVEL_ORDER } from '../../../src/content/levels';
import { LEVEL_1 } from '../../../src/content/level1';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { createSim } from '../../../src/sim';

function setup(store: SaveStore = createSaveStore({ primary: createMemoryStorage() })) {
  const log = { titles: [] as TitleModel[], launches: [] as LaunchRequest[], rows: [] as (readonly LevelRow[])[], stops: 0, applied: 0, settingsShown: 0 };
  const view: ShellView = {
    showLoading() {},
    showTitle: (m) => log.titles.push(m),
    showSettings: () => log.settingsShown++,
    showLevels: (r) => log.rows.push(r),
    hideMenus() {},
    applySettings: () => log.applied++,
    notice() {},
  };
  const shell = createShell({ store, order: LEVEL_ORDER, levelName: (id) => id, view, launch: (r) => log.launches.push(r), stopGame: () => log.stops++ });
  return { shell, log, store };
}

describe('registry', () => {
  it('registers all fourteen levels in order', () => {
    expect(LEVEL_ORDER).toEqual(Array.from({ length: 14 }, (_, i) => `level-${i + 1}`));
  });
});

describe('title flow', () => {
  it('fresh profile: Play starts Level 1, no Continue and no Level select', async () => {
    const { shell, log } = setup();
    await shell.init();
    expect(log.titles.at(-1)).toMatchObject({ canContinue: false, canLevelSelect: false });
    await shell.play();
    expect(log.launches.at(-1)).toMatchObject({ levelId: 'level-1', run: null });
  });

  it('completing Level 1 unlocks Level 2 and Level select; completion offers Next, Replay, Level select', async () => {
    const { shell, log } = setup();
    await shell.init();
    await shell.play();
    const opts = await shell.onLevelCompleted('level-1', 1200);
    expect(opts).toEqual({ next: 'level-2', replay: 'level-1', levelSelect: true });
    shell.toTitle();
    expect(log.titles.at(-1)?.canLevelSelect).toBe(true);
    shell.openLevels();
    expect(log.rows.at(-1)?.slice(0, 4).map((r) => [r.id, r.unlocked])).toEqual([['level-1', true], ['level-2', true], ['level-3', false], ['level-4', false]]);
    await shell.startLevel('level-3');
    expect(log.launches.at(-1)?.levelId).not.toBe('level-3');
    const third = await shell.onLevelCompleted('level-3', 10);
    expect(third.next).toBe('level-4'); // P2: Level 4 unlocks after Level 3
    const last = await shell.onLevelCompleted('level-14', 10);
    expect(last.next).toBeNull();
  });

  it('Continue resumes a saved run and survives a reload (new shell, same storage)', async () => {
    const storage = createMemoryStorage();
    const a = setup(createSaveStore({ primary: storage }));
    await a.shell.init();
    await a.shell.play();
    const sim = createSim({ level: LEVEL_1, balance: DEFAULT_BALANCE });
    for (let i = 0; i < 30; i++) sim.step();
    const cp = sim.checkpoint();
    await a.shell.saveRun('level-1', cp, null);

    const b = setup(createSaveStore({ primary: storage }));
    await b.shell.init();
    expect(b.log.titles.at(-1)?.canContinue).toBe(true);
    await b.shell.continueGame();
    const req = b.log.launches.at(-1);
    expect(req?.levelId).toBe('level-1');
    expect(req?.run?.current.hash).toBe(cp.hash);
  });
});

describe('settings and tutorials', () => {
  it('persists settings and applies them', async () => {
    const storage = createMemoryStorage();
    const a = setup(createSaveStore({ primary: storage }));
    await a.shell.init();
    await a.shell.updateSettings({ muted: true, highContrast: true, textScale: 1.5, reducedMotion: true });
    const b = setup(createSaveStore({ primary: storage }));
    await b.shell.init();
    expect(b.shell.settings).toMatchObject({ muted: true, highContrast: true, textScale: 1.5, reducedMotion: true });
  });

  it('tutorials stay on for a first playthrough and can be disabled on replay', async () => {
    const { shell } = setup();
    await shell.init();
    await shell.updateSettings({ tutorials: false });
    expect(shell.tutorialsOn('level-1')).toBe(true);
    await shell.onLevelCompleted('level-1', 100);
    expect(shell.tutorialsOn('level-1')).toBe(false);
  });
});

describe('reset progress', () => {
  it('does nothing without confirmation and wipes everything with it', async () => {
    const { shell, log } = setup();
    await shell.init();
    await shell.onLevelCompleted('level-1', 100);
    expect(await shell.resetProgress(false)).toBe(false);
    expect(shell.profile.completedLevels).toEqual(['level-1']);
    expect(await shell.resetProgress(true)).toBe(true);
    expect(shell.profile.completedLevels).toEqual([]);
    expect(log.titles.at(-1)?.canLevelSelect).toBe(false);
  });
});

describe('corrupt saves', () => {
  it('shows a plain message and does not crash', async () => {
    const storage = createMemoryStorage();
    await storage.set('run', '{not json');
    const { shell, log } = setup(createSaveStore({ primary: storage }));
    await shell.init();
    expect(log.titles.at(-1)?.notice).toMatch(/could not be read|damaged/);
  });
});
