import { describe, expect, it } from 'vitest';
import { LEVELS } from '../../../src/content/levels';
import { LEVEL_3_STRINGS } from '../../../src/content/level3';
import { LEVEL_4_STRINGS } from '../../../src/content/level4';
import { validateLevel } from '../../../src/content/validate-level';
import { STRINGS_EN } from '../../../src/ui/strings';
import { createMemoryStorage } from '../../../src/persist/storage';
import {
  DAILY_HISTORY_MAX, DAILY_POOL, DAILY_STORAGE_KEY, EMPTY_DAILY_HISTORY, buildDailyLevel, createDailyStore,
  dateKey, isValidDateKey, parseHistory, recordResult, scoreDaily, selectDaily, selectDailyForKey, summarize,
} from '../../../src/daily';

const STRINGS = { ...STRINGS_EN, ...LEVEL_3_STRINGS, ...LEVEL_4_STRINGS } as Record<string, string>;
const keyOf = (i: number): string => dateKey(new Date(2026, 0, 1 + i));

describe('pool', () => {
  it('has at least 7 unique challenges on existing levels', () => {
    expect(DAILY_POOL.length).toBeGreaterThanOrEqual(7);
    expect(new Set(DAILY_POOL.map((c) => c.id)).size).toBe(DAILY_POOL.length);
    for (const c of DAILY_POOL) expect(LEVELS.some((l) => l.id === c.levelId)).toBe(true);
  });
  it('every derived level validates and leaves the registry untouched', () => {
    const before = JSON.stringify(LEVELS);
    for (const c of DAILY_POOL) {
      const lvl = buildDailyLevel(c, 12345);
      expect(lvl).not.toBeNull();
      expect(validateLevel(lvl!, { strings: STRINGS })).toEqual([]);
      expect(lvl!.rngSeed).toBe(12345);
    }
    expect(JSON.stringify(LEVELS)).toBe(before);
  });
});

describe('selection', () => {
  it('is deterministic across 1000 dates', () => {
    for (let i = 0; i < 1000; i++) {
      const k = keyOf(i);
      expect(selectDailyForKey(k)).toEqual(selectDailyForKey(k));
    }
  });
  it('same date gives same result at any time of day', () => {
    const a = selectDaily(new Date(2026, 5, 15, 0, 0, 0, 0));
    const b = selectDaily(new Date(2026, 5, 15, 23, 59, 59, 999));
    expect(a).toEqual(b);
    expect(a.date).toBe('2026-06-15');
  });
  it('uses the local calendar date, so the key follows local getters', () => {
    const d = new Date(2026, 2, 8, 12);
    const sim = { getFullYear: () => 2026, getMonth: () => 2, getDate: () => 8 } as unknown as Date;
    expect(dateKey(sim)).toBe(dateKey(d));
    expect(selectDaily(sim)).toEqual(selectDaily(d));
  });
  it('covers DST boundary dates with consecutive distinct keys', () => {
    for (const [m, day] of [[2, 8], [2, 29], [9, 25], [10, 1], [10, 4], [10, 25]] as const) {
      const keys = [-1, 0, 1].map((o) => dateKey(new Date(2026, m, day + o, 12)));
      expect(new Set(keys).size).toBe(3);
      for (const hr of [0, 1, 2, 3, 12, 23]) expect(selectDaily(new Date(2026, m, day, hr)).date).toBe(keys[1]);
    }
  });
  it('covers every pool entry within a year', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 365; i++) seen.add(selectDailyForKey(keyOf(i))!.challenge.id);
    expect(seen.size).toBe(DAILY_POOL.length);
  });
  it('rejects invalid keys and keeps seeds nonzero', () => {
    expect(selectDailyForKey('2026-02-30')).toBeNull();
    expect(selectDailyForKey('nope')).toBeNull();
    expect(isValidDateKey('2028-02-29')).toBe(true);
    expect(selectDailyForKey('2026-04-01')!.seed).toBeGreaterThan(0);
  });
});

describe('scoring', () => {
  const c = DAILY_POOL[0]!;
  it('awards stars by par', () => {
    expect(scoreDaily(c, true, c.parSec).stars).toBe(3);
    expect(scoreDaily(c, true, c.parSec * 1.4).stars).toBe(2);
    expect(scoreDaily(c, true, c.parSec * 3).stars).toBe(1);
    expect(scoreDaily(c, false, 10)).toEqual({ completed: false, timeSec: 0, score: 0, stars: 0 });
  });
});

describe('history', () => {
  const c = DAILY_POOL[0]!;
  it('persists and reloads', async () => {
    const storage = createMemoryStorage();
    const store = createDailyStore(storage);
    await store.record(summarize('2026-01-02', c, true, 300));
    const again = await createDailyStore(storage).load();
    expect(again.entries).toHaveLength(1);
    expect(again.best?.date).toBe('2026-01-02');
    expect((await store.get('2026-01-02'))?.result.stars).toBe(3);
  });
  it('updates best and keeps the better attempt per date', () => {
    let h = recordResult(EMPTY_DAILY_HISTORY, summarize('2026-01-02', c, true, 500));
    h = recordResult(h, summarize('2026-01-03', c, true, 300));
    expect(h.best?.date).toBe('2026-01-03');
    h = recordResult(h, summarize('2026-01-03', c, true, 600));
    expect(h.entries.find((e) => e.date === '2026-01-03')?.result.timeSec).toBe(300);
    h = recordResult(h, summarize('2026-01-04', c, false, 0));
    expect(h.best?.date).toBe('2026-01-03');
    expect(h.entries).toHaveLength(3);
  });
  it('bounds history but keeps the all-time best', () => {
    let h = recordResult(EMPTY_DAILY_HISTORY, summarize('2025-01-01', c, true, 1));
    for (let i = 0; i < DAILY_HISTORY_MAX + 20; i++) h = recordResult(h, summarize(keyOf(i), c, true, 900));
    expect(h.entries).toHaveLength(DAILY_HISTORY_MAX);
    expect(h.best?.date).toBe('2025-01-01');
  });
  it('recovers from corrupt storage', async () => {
    for (const raw of ['{{{', 'null', '[]', '{"version":2}', '{"version":1,"entries":"x"}', '']) {
      expect(parseHistory(raw)).toEqual(EMPTY_DAILY_HISTORY);
    }
    const partial = parseHistory(JSON.stringify({
      version: 1,
      entries: [{ date: 'bad' }, summarize('2026-01-02', c, true, 300), { date: '2026-01-03', challengeId: 1 }, null],
      best: { junk: true },
    }));
    expect(partial.entries).toHaveLength(1);
    expect(partial.best).toBeNull();
    const storage = createMemoryStorage();
    await storage.set(DAILY_STORAGE_KEY, 'garbage');
    const store = createDailyStore(storage);
    expect((await store.load()).entries).toEqual([]);
    expect((await store.record(summarize('2026-01-02', c, true, 300))).entries).toHaveLength(1);
  });
  it('survives throwing storage', async () => {
    const bad = { get: async () => { throw new Error('x'); }, set: async () => { throw new Error('x'); }, remove: async () => { throw new Error('x'); } };
    const store = createDailyStore(bad);
    expect((await store.record(summarize('2026-01-02', c, true, 300))).entries).toHaveLength(1);
    await store.clear();
  });
});
