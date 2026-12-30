// Wolves, the active blizzard, and star goals.
import { describe, expect, it } from 'vitest';
import type { DomainEvent, GameAction, LevelData, Sim, SimSnapshot } from '../../../src/contracts';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { validateLevel } from '../../../src/content/validate-level';
import { LEVEL_1 } from '../../../src/data/level1';
import { LEVEL_4 } from '../../../src/data/level4';
import { recordCompletion } from '../../../src/persist/progression';
import { validateProfile } from '../../../src/persist/schema';
import { createSim } from '../../../src/sim';
import { hashString } from '../../../src/sim/serialization';
import { starBits, starLine, starViews } from '../../../src/ui/stars';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;
const WOLVES = DEFAULT_BALANCE.wolves!;
const GUSTS = DEFAULT_BALANCE.gusts!;
const OPEN: LevelData = { ...LEVEL_1, wolves: [{ id: 'w', x: 9.5, y: 9.5, requires: [] }] };
const make = (level: LevelData): Sim => createSim({ level, balance: DEFAULT_BALANCE });
function edit(sim: Sim, fn: (s: Raw) => void): void {
  const cp = sim.checkpoint();
  const raw = JSON.parse(cp.data) as Raw;
  fn(raw);
  const data = JSON.stringify(raw);
  sim.restore({ ...cp, data, hash: hashString(data) });
}
/** Steps until `stop`, collecting events. */
function until(sim: Sim, sec: number, stop: (s: SimSnapshot) => boolean, act: (s: SimSnapshot) => GameAction[] = () => []): DomainEvent[] {
  const out: DomainEvent[] = [];
  for (let i = 0; i < sec * 20 && !stop(sim.snapshot()); i++) out.push(...sim.step(act(sim.snapshot())).events);
  return out;
}
const wolf = (sim: Sim) => sim.snapshot().wolves![0]!;
const beside = (sim: Sim): void => edit(sim, (s) => { s.player.pos = { x: 6.5, y: 9.5 }; s.wolves[0].ticks = 999; });

describe('wolves', () => {
  it('bites a player who stands still, once, then goes home', () => {
    const sim = make(OPEN);
    beside(sim);
    const ev = until(sim, 8, (s) => s.wolves![0]!.mode === 'home');
    expect(ev.filter((e) => e.type === 'WolfStalks')).toHaveLength(1);
    expect(ev.filter((e) => e.type === 'WolfBit')).toHaveLength(1);
    expect(sim.snapshot().player.condition).toBeLessThan(100 - WOLVES.biteLoss);
  });

  it('misses a player who steps aside while it crouches, and is dizzy afterwards', () => {
    const sim = make(OPEN);
    edit(sim, (s) => { s.player.pos = { x: 6.5, y: 9.5 }; s.wolves[0].ticks = 999; s.snow = { __u8: '0'.repeat(LEVEL_1.width * LEVEL_1.height) }; });
    const ev = until(sim, 8, (s) => s.wolves![0]!.mode === 'dizzy', (s) => (['crouch', 'leap'].includes(s.wolves![0]!.mode) ? [{ type: 'MOVE', x: 0, y: -1 }] : []));
    expect(ev.some((e) => e.type === 'WolfBit')).toBe(false);
    expect(wolf(sim).mode).toBe('dizzy');
  });

  it('can be roped while dizzy, even through uncleared snow, and that earns an upgrade', () => {
    const sim = make(OPEN);
    edit(sim, (s) => { s.player.pos = { x: 8.4, y: 9.5 }; s.wolves[0].mode = 'dizzy'; });
    const centre = { ...wolf(sim).position };
    let a = Math.PI;
    const ev = until(sim, WOLVES.dizzySec - 0.5, (s) => s.wolves![0]!.mode === 'caught', (s) => {
      const p = s.player.position;
      if (Math.hypot(centre.x + Math.cos(a) * 0.9 - p.x, centre.y + Math.sin(a) * 0.9 - p.y) < 0.35) a += 0.5;
      const dx = centre.x + Math.cos(a) * 0.9 - p.x;
      const dy = centre.y + Math.sin(a) * 0.9 - p.y;
      const d = Math.hypot(dx, dy) || 1;
      return [{ type: 'MOVE', x: dx / d, y: dy / d }];
    });
    expect(ev.some((e) => e.type === 'WolfCaught')).toBe(true);
    expect(sim.snapshot().upgrades?.offer).toHaveLength(3);
    // Tied up for good.
    sim.step([{ type: 'CHOOSE_UPGRADE', upgrade: sim.snapshot().upgrades!.offer![0]! }]);
    until(sim, 10, () => false);
    expect(wolf(sim).mode).toBe('caught');
  });

  it('stays away from the fire, and sleeps until its requirement is met', () => {
    const sim = make({ ...OPEN, wolves: [{ id: 'w', x: 7.5, y: 16.5, requires: [] }] });
    edit(sim, (s) => { s.wolves[0].ticks = 999; });
    expect(until(sim, 10, () => false).some((e) => e.type === 'WolfStalks')).toBe(false);
    expect(make(LEVEL_1).snapshot().wolves).toEqual([]);
  });

  it('survives a save, and a damaged one is rejected', () => {
    const sim = make(OPEN);
    beside(sim);
    until(sim, 2, () => false);
    const cp = sim.checkpoint();
    const twin = make(OPEN);
    twin.restore(cp);
    until(sim, 5, () => false);
    until(twin, 5, () => false);
    expect(twin.stateHash()).toBe(sim.stateHash());
    expect(() => edit(sim, (s) => { s.wolves[0].mode = 'flying'; })).toThrow(/wolves/);
  });

  it('is absent from levels without wolves, and needs a rope', () => {
    const { wolves: _w, ...plain } = LEVEL_1;
    expect(make(plain).snapshot()).not.toHaveProperty('wolves');
    const { rope: _r, ...ropeless } = LEVEL_1;
    expect(validateLevel(ropeless).some((i) => /need a rope/.test(i.message))).toBe(true);
  });
});

describe('gusts', () => {
  const storm = (level: LevelData, fuel: number): Sim => {
    const sim = make(level);
    edit(sim, (s) => {
      s.camp.buildings.furnace = 1;
      s.camp.fuel = fuel;
      s.weather = { stage: 'blizzard', ticksRemaining: level.weather.blizzardSec * 20 };
      s.phase = s.resumePhase = 'blizzard';
    });
    return sim;
  };
  it('take fuel and throw out a sack that holds more than they took, on ground you can reach', () => {
    for (const level of [LEVEL_1, LEVEL_4]) {
      const sim = storm(level, 10);
      const ev = until(sim, level.weather.blizzardSec - 1, (s) => s.phase === 'failed').filter((e) => e.type === 'GustHit');
      expect(ev.length).toBeGreaterThanOrEqual(2);
      for (const e of ev) {
        if (e.type !== 'GustHit') continue;
        const r = sim.snapshot().resources.find((q) => q.id === e.entityId)!;
        expect(r.remaining).toBeGreaterThan(10 * GUSTS.fuelLoss);
        expect(level.collision[Math.floor(e.y)]?.[Math.floor(e.x)]).toBe('.');
        const d = Math.hypot(e.x - level.camp.x, e.y - level.camp.y);
        expect(d).toBeGreaterThan(3);
        expect(d).toBeLessThan(9);
      }
    }
  });
  it('never strike on a level that does not ask for them', () => {
    const { gusts: _g, ...calm } = LEVEL_1;
    expect(until(storm(calm, 10), 20, () => false).some((e) => e.type === 'GustHit')).toBe(false);
  });
});

describe('star goals', () => {
  const end = (over: object, all = true): SimSnapshot => {
    const s = make(LEVEL_1).snapshot();
    return { ...s, survivors: s.survivors.map((v) => ({ ...v, status: all ? 'worker' : 'hidden' })), ...over } as SimSnapshot;
  };
  it('judges surviving, saving everyone in time, and the clock', () => {
    const par = LEVEL_1.parSec!;
    expect(starBits(end({ timeSec: par }), LEVEL_1)).toBe(7);
    expect(starBits(end({ timeSec: par + 1 }), LEVEL_1)).toBe(3);
    expect(starBits(end({ timeSec: 1 }, false), LEVEL_1)).toBe(5);
    const s = end({ timeSec: par + 1 });
    expect(starBits({ ...s, survivors: s.survivors.map((v) => ({ ...v, reachedTooLate: true })) } as SimSnapshot, LEVEL_1)).toBe(1);
    const { parSec: _p, ...none } = LEVEL_1;
    expect(starBits(s, none)).toBeUndefined();
  });
  it('adds up over several runs and is kept in the save', () => {
    const run = (stars: number) => ({ ticks: 100, survivorsRescued: 1, survivorsTotal: 4, cachesFound: 0, cachesTotal: 4, endFuelFraction: 0.5, collapses: 0, stars });
    let p = recordCompletion({ completedLevels: [], lastPlayedLevelId: null, levels: {} }, 'level-1', 100, run(5));
    p = recordCompletion(p, 'level-1', 100, run(3));
    expect(p.levels['level-1']?.stars).toBe(7);
    expect(validateProfile(JSON.parse(JSON.stringify(p)))?.levels['level-1']?.stars).toBe(7);
    expect(validateProfile({ ...p, levels: { 'level-1': { ...p.levels['level-1'], stars: 99 } } })?.levels['level-1']).not.toHaveProperty('stars');
  });
  it('names the time goal and draws the card line', () => {
    expect(starViews(1, 4, 240).map((s) => [s.earned, s.before])).toEqual([[true, false], [false, false], [false, true]]);
    expect(starViews(1, 4, 240)[2]?.label).toContain('4:00');
    expect(starLine(5)).toBe('\u2605\u2606\u2605');
  });
});
