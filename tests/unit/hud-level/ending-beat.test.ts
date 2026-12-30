import { describe, expect, it } from 'vitest';
import { countUp, EndingBeat, LOSE_BEAT_MS, READY_WAIT_MS, revealPlan, SKIP_GUARD_MS, WIN_BEAT_MS } from '../../../src/ui/ending-beat';

const ok = { calm: false, ready: true };

describe('ending beat', () => {
  it('holds the card for the beat, shorter after a loss', () => {
    for (const [kind, ms] of [['won', WIN_BEAT_MS], ['failure', LOSE_BEAT_MS]] as const) {
      const b = new EndingBeat();
      expect(b.update(null, 0, ok)).toBe(false);
      expect(b.update(kind, 100, ok)).toBe(true);
      expect(b.update(kind, 99 + ms, ok)).toBe(true);
      expect(b.update(kind, 100 + ms, ok)).toBe(false);
    }
  });

  it('gets the primary button usable within 3.5 s', () => {
    expect(WIN_BEAT_MS + revealPlan(3).doneAt).toBeLessThanOrEqual(3500);
    expect(revealPlan(0).doneAt).toBeLessThan(revealPlan(3).doneAt);
  });

  it('shows a run that was already over at once', () => {
    const b = new EndingBeat();
    expect(b.update('failure', 0, ok)).toBe(false);
    b.update(null, 10, ok); // retried
    expect(b.update('failure', 20, ok)).toBe(true);
  });

  it('has no beat with reduced motion, but still waits for the buttons, though not for ever', () => {
    const b = new EndingBeat();
    b.update(null, 0, ok);
    expect(b.update('won', 0, { calm: true, ready: false })).toBe(true);
    expect(b.update('won', 5, { calm: true, ready: true })).toBe(false);
    b.update(null, 10, ok);
    expect(b.update('won', 20, { calm: true, ready: false })).toBe(true);
    expect(b.update('won', 20 + READY_WAIT_MS, { calm: true, ready: false })).toBe(false);
  });

  it('a press skips the beat, except while the player is still steering', () => {
    const b = new EndingBeat();
    b.update(null, 0, ok);
    b.update('won', 0, ok);
    expect(b.skip(SKIP_GUARD_MS - 1)).toBe(false);
    expect(b.update('won', SKIP_GUARD_MS - 1, ok)).toBe(true);
    expect(b.skip(SKIP_GUARD_MS)).toBe(true);
    expect(b.update('won', SKIP_GUARD_MS, { calm: false, ready: false })).toBe(true); // buttons still unknown
    expect(b.update('won', SKIP_GUARD_MS + 1, ok)).toBe(false);
    expect(b.skip(900)).toBe(false);
  });

  it('counts values up and ends on the exact text', () => {
    expect(countUp('4/6', 0)).toBe('0/6');
    expect(countUp('4/6', 0.5)).toBe('2/6');
    expect(countUp('3:20', 0.5)).toBe('1:40');
    expect(countUp('Steady \u00b7 fuel 50%', 0.5)).toBe('Steady \u00b7 fuel 25%');
    for (const v of ['4/6', '3:20', 'Steady \u00b7 fuel 50%']) expect(countUp(v, 1)).toBe(v);
    expect(countUp('4/6', -1)).toBe('0/6');
  });
});
