// Security sweep (P2 stage B): corrupt or tampered daily history records are bounded before parsing.
import { describe, expect, it } from 'vitest';
import { DAILY_HISTORY_MAX_CHARS, EMPTY_DAILY_HISTORY, parseHistory } from '../../../src/daily/history';

const entry = (challengeId: string) => ({
  date: '2026-12-29', challengeId, modifier: 'speed-run',
  result: { completed: true, timeSec: 100, score: 1500, stars: 3 },
});

describe('daily history hardening', () => {
  it('rejects oversized stored text before JSON.parse', () => {
    const raw = JSON.stringify({ version: 1, entries: [entry('daily-first-flame-rush')], best: null, pad: 'x'.repeat(DAILY_HISTORY_MAX_CHARS) });
    expect(parseHistory(raw)).toBe(EMPTY_DAILY_HISTORY);
  });

  it('drops entries whose challengeId is not a plain bounded id', () => {
    const bad = ['<img src=x onerror=alert(1)>', 'a'.repeat(65), '', '__proto__ x'];
    const raw = JSON.stringify({ version: 1, entries: [...bad.map(entry), entry('daily-first-flame-rush')], best: entry('<b>x</b>') });
    const h = parseHistory(raw);
    expect(h.entries.map((e) => e.challengeId)).toEqual(['daily-first-flame-rush']);
    expect(h.best).toBeNull();
  });

  it('still accepts a normal record', () => {
    const raw = JSON.stringify({ version: 1, entries: [entry('daily-first-flame-rush')], best: entry('daily-first-flame-rush') });
    expect(parseHistory(raw).entries).toHaveLength(1);
  });
});
