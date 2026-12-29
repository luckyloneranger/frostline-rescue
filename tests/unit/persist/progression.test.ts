import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PROFILE,
  canDisableTutorials,
  canShowLevelSelect,
  completionOptions,
  continueTarget,
  isUnlocked,
  nextLevelId,
  playTarget,
  recordCheckpointRetry,
  recordCompletion,
  recordLevelStarted,
  tutorialsEnabledFor,
  unlockedLevels,
  type RunData,
} from '../../../src/persist';

const ORDER = ['level-1', 'level-2', 'level-3'] as const;
const run = (levelId: string): RunData => ({
  levelId,
  current: { schemaVersion: 1, levelId, tick: 0, data: '', hash: '' },
  retry: null,
});

describe('progression', () => {
  it('a fresh profile has only Level 1, no level select and no Continue', () => {
    expect(unlockedLevels(DEFAULT_PROFILE, ORDER)).toEqual(['level-1']);
    expect(canShowLevelSelect(DEFAULT_PROFILE, ORDER)).toBe(false);
    expect(continueTarget(DEFAULT_PROFILE, null, ORDER)).toBeNull();
    expect(playTarget(DEFAULT_PROFILE, ORDER)).toBe('level-1');
  });

  it('completing Level 1 unlocks Level 2 and level select', () => {
    const p = recordCompletion(DEFAULT_PROFILE, 'level-1', 6000);
    expect(isUnlocked(p, ORDER, 'level-2')).toBe(true);
    expect(isUnlocked(p, ORDER, 'level-3')).toBe(false);
    expect(canShowLevelSelect(p, ORDER)).toBe(true);
    expect(completionOptions(p, ORDER, 'level-1')).toEqual({ next: 'level-2', replay: 'level-1', levelSelect: true });
    expect(continueTarget(p, null, ORDER)).toEqual({ kind: 'start', levelId: 'level-2' });
    expect(playTarget(p, ORDER)).toBe('level-2');
  });

  it('Continue resumes a saved run first', () => {
    expect(continueTarget(DEFAULT_PROFILE, run('level-1'), ORDER)).toEqual({ kind: 'resume', levelId: 'level-1' });
    const p = recordCompletion(DEFAULT_PROFILE, 'level-1', 6000);
    expect(continueTarget(p, run('level-2'), ORDER)).toEqual({ kind: 'resume', levelId: 'level-2' });
  });

  it('ignores a saved run for an unknown or locked level', () => {
    expect(continueTarget(DEFAULT_PROFILE, run('level-3'), ORDER)).toBeNull();
    expect(continueTarget(DEFAULT_PROFILE, run('level-x'), ORDER)).toBeNull();
  });

  it('after the final level there is no Next level and Continue is empty', () => {
    let p = DEFAULT_PROFILE;
    for (const id of ORDER) p = recordCompletion(p, id, 1000);
    expect(completionOptions(p, ORDER, 'level-3')).toEqual({ next: null, replay: 'level-3', levelSelect: true });
    expect(continueTarget(p, null, ORDER)).toBeNull();
    expect(playTarget(p, ORDER)).toBe('level-1');
    expect(nextLevelId(ORDER, 'level-3')).toBeNull();
    expect(nextLevelId(ORDER, 'nope')).toBeNull();
  });

  it('records completions immutably and keeps the best time', () => {
    const a = recordCompletion(DEFAULT_PROFILE, 'level-1', 5000);
    const b = recordCompletion(a, 'level-1', 7000);
    const c = recordCompletion(b, 'level-1', 4000);
    expect(DEFAULT_PROFILE.completedLevels).toEqual([]);
    expect(c.completedLevels).toEqual(['level-1']);
    expect(c.levels['level-1']).toEqual({ completions: 3, bestTicks: 4000, checkpointRetries: 0 });
    expect(recordCompletion(DEFAULT_PROFILE, 'level-1', -1).levels['level-1']?.bestTicks).toBeNull();
  });

  it('is deterministic', () => {
    const seq = (): unknown => {
      let p = recordLevelStarted(DEFAULT_PROFILE, 'level-1');
      p = recordCheckpointRetry(p, 'level-1');
      p = recordCompletion(p, 'level-1', 1234);
      return JSON.stringify(p);
    };
    expect(seq()).toBe(seq());
    expect(JSON.parse(seq() as string).levels['level-1'].checkpointRetries).toBe(1);
  });

  it('tutorials can be disabled only on replay of a completed level', () => {
    const p = recordCompletion(DEFAULT_PROFILE, 'level-1', 100);
    expect(canDisableTutorials(DEFAULT_PROFILE, 'level-1')).toBe(false);
    expect(canDisableTutorials(p, 'level-1')).toBe(true);
    expect(tutorialsEnabledFor(DEFAULT_PROFILE, 'level-1', false)).toBe(true);
    expect(tutorialsEnabledFor(p, 'level-1', false)).toBe(false);
    expect(tutorialsEnabledFor(p, 'level-2', false)).toBe(true);
  });
});
