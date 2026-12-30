import { describe, expect, it } from 'vitest';
import type { FinaleKind, FinaleSnapshot, SimSnapshot } from '../../../src/contracts';
import { soundsForSnapshot, windLevel } from '../../../src/audio/plan';
import { LEVELS } from '../../../src/content/levels';
import { exportLevel, importLevel } from '../../../src/editor/io';
import { buildHudModel, noticeFor } from '../../../src/ui/hud-model';
import { starViews } from '../../../src/ui/stars';
import { makeSnapshot } from './snapshot-factory';

const BASE: FinaleSnapshot = { kind: 'wolves', active: true, waiting: false, total: 4, done: 1, secondsLeft: null, seconds: null, exit: null, front: null };
const at = (f: Partial<FinaleSnapshot>, more: Record<string, unknown> = {}): SimSnapshot => ({
  ...makeSnapshot({ phase: 'blizzard', weather: { stage: f.active === false ? 'forecast' : 'finale', countdownSec: f.active === false ? 12 : null }, ...more } as never),
  finale: { ...BASE, ...f },
});

describe('endings on the HUD', () => {
  it('counts down to the ending by name', () => {
    const text = (kind: FinaleKind, waiting = false): string | undefined => buildHudModel(at({ kind, active: false, waiting })).forecast?.text;
    expect(text('wolves')).toBe('Wolves in 0:12');
    expect(text('rescue')).toBe('SOS in 0:12');
    expect(text('sled')).toBe('Avalanche in 0:12');
    expect(text('sled', true)).toBe('Get to the sled!');
  });
  it('shows what is left while it runs', () => {
    expect(buildHudModel(at({})).forecast?.text).toBe('Wolves left: 3');
    expect(buildHudModel(at({ kind: 'rescue', secondsLeft: 44.2, seconds: 60 })).forecast?.text).toBe('Storm in 0:45');
    const s = at({ kind: 'sled', front: 30 });
    expect(buildHudModel(s).forecast?.text).toBe(`Avalanche: ${Math.round(30 - s.player.position.y)} m`);
  });
  it('names the way it was lost', () => {
    const o = buildHudModel({ ...at({ kind: 'sled' }), phase: 'failed', failure: { reason: 'swept' } } as SimSnapshot).overlay;
    expect(o).toMatchObject({ kind: 'failure', title: 'Buried', cause: 'The avalanche caught the sled.' });
  });
  it('names the first star after the ending', () => {
    expect(starViews(0, 0, 300)[0]!.label).toBe('Survive the blizzard');
    expect(starViews(0, 0, 300, 'sled')[0]!.label).toBe('Outrun the avalanche');
  });
  it('announces and plays the start of each ending, with rising wind', () => {
    for (const kind of ['wolves', 'rescue', 'sled'] as const) {
      const s = at({ kind }, { events: [{ type: 'FinaleStarted', tick: 1, kind }] });
      expect(noticeFor(s)).toBeTruthy();
      expect(soundsForSnapshot(s)).toHaveLength(1);
    }
    expect(windLevel(at({ kind: 'rescue', secondsLeft: 5, seconds: 60 }))).toBeGreaterThan(windLevel(at({ kind: 'rescue', secondsLeft: 55, seconds: 60 })));
  });
});

it('the level editor keeps the ending through export and import', () => {
  for (const level of LEVELS.filter((l) => l.finale)) {
    const back = importLevel(exportLevel(level));
    expect(back.ok && back.level.finale).toEqual(level.finale);
  }
});
