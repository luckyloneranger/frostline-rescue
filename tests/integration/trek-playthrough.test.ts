// Levels 5 to 14 end to end: a scripted player wins each one at full speed and at a slower, more human
// pace, reaches everyone before they freeze, and loses the storms that are meant to need work.
import { describe, expect, it } from 'vitest';
import type { DomainEventType, LevelData, SimSnapshot } from '../../src/contracts';
import { DEFAULT_BALANCE } from '../../src/content/balance';
import { TREK_LEVELS } from '../../src/data/trek';
import { createSim } from '../../src/sim';
import { starBits } from '../../src/ui/stars';
import { TrekBot } from './trek-bot';

function play(level: LevelData, opts: { restEvery?: number; restFor?: number; idleInStorm?: boolean } = {}): { snap: SimSnapshot; seen: Set<DomainEventType>; hash: string } {
  const sim = createSim({ level, balance: DEFAULT_BALANCE });
  const bot = new TrekBot(level);
  bot.restEvery = opts.restEvery ?? 0;
  bot.restFor = opts.restFor ?? 0;
  const seen = new Set<DomainEventType>();
  let snap = sim.snapshot();
  for (let t = 0; t < 20 * 900 && snap.phase !== 'won' && snap.phase !== 'failed'; t++) {
    snap = sim.step(opts.idleInStorm && snap.weather.stage === 'blizzard' ? [] : bot.act(snap));
    for (const e of snap.events) seen.add(e.type);
  }
  return { snap, seen, hash: sim.stateHash() };
}
const byId = (n: number): LevelData => TREK_LEVELS[n - 5]!;

describe.each(TREK_LEVELS.map((l) => [l.id, l] as const))('%s', (_id, level) => {
  it('is won with all three stars by a quick player, the same way every time', () => {
    const a = play(level);
    expect(a.snap.phase).toBe('won');
    expect(starBits(a.snap, level)).toBe(7);
    expect(play(level).hash).toBe(a.hash);
  });
  it('is won by a player who stands still almost half the time', () => {
    const { snap } = play(level, { restEvery: 80, restFor: 35 });
    expect(snap.phase).toBe('won');
    expect(snap.survivors.some((s) => s.reachedTooLate)).toBe(false);
  });
});

describe('each level delivers its idea', () => {
  it.each([
    [5, 'WolfStalks'], [7, 'IceStageChanged'], [8, 'AvalancheFell'], [11, 'PortableHeaterPlaced'], [12, 'IceStageChanged'], [13, 'WolfCaught'], [14, 'AvalancheFell'],
  ] as const)('level %i: %s', (n, event) => {
    expect(play(byId(n)).seen.has(event)).toBe(true);
  });
  it.each([5, 8, 9, 10, 11, 12, 13, 14])('level %i is lost by standing still in the storm', (n) => {
    expect(play(byId(n), { idleInStorm: true }).snap.failure?.reason).toBe('furnace-out');
  });
});
