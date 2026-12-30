// Phase D additive sim behaviour: Level 3 station heater (FR-09), whiteout visibility (FR-10)
// and the cook, builder and gatherer roles (FR-08). States are crafted through real checkpoints.
import { describe, expect, it } from 'vitest';
import type { DomainEvent, LevelData, Sim } from '../../src/contracts';
import { DEFAULT_BALANCE } from '../../src/content/balance';
import { LEVEL_1 } from '../../src/content/level1';
import { LEVEL_2 } from '../../src/content/level2';
import { LEVEL_3 } from '../../src/content/level3';
import { createSim } from '../../src/sim';
import { hashString } from '../../src/sim/serialization';
import { FIXTURE_LEVEL } from './fixtures';

type Raw = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function crafted(level: LevelData, mutate: (s: Raw) => void): Sim {
  const sim = createSim({ level, balance: DEFAULT_BALANCE });
  const cp = sim.checkpoint();
  const raw = JSON.parse(cp.data) as Raw;
  mutate(raw);
  const data = JSON.stringify(raw);
  sim.restore({ ...cp, data, hash: hashString(data) });
  return sim;
}

function stepN(sim: Sim, n: number): DomainEvent[] {
  const events: DomainEvent[] = [];
  for (let i = 0; i < n; i++) events.push(...sim.step().events);
  return events;
}

const BLIZZARD_TICKS = (LEVEL_3.weather.blizzardSec * 1000) / 50;

function level3Storm(towerBuilt: boolean): Sim {
  return crafted(LEVEL_3, (s) => {
    s.phase = 'blizzard';
    s.resumePhase = 'blizzard';
    s.weather = { stage: 'blizzard', ticksRemaining: BLIZZARD_TICKS - 100 };
    s.camp.buildings.furnace = 1;
    s.camp.fuel = 8;
    for (const p of s.camp.pads) if (p.id === 'pad-furnace-1' || (towerBuilt && p.id === 'pad-signal-tower')) p.built = true;
    if (towerBuilt) s.camp.buildings.signalTower = 1;
    s.player.pos = { x: 7.5, y: 8.5 }; // the station heater
    s.player.condition = 40;
  });
}

describe('Level 3 station heater (FR-09)', () => {
  it('is a second warm zone once the signal tower stands, and unlit before', () => {
    const lit = level3Storm(true);
    expect(lit.snapshot().heaters).toEqual([
      { id: 'heater-station', position: { x: 7.5, y: 8.5 }, lit: true, innerRadius: 3, outerRadius: 5 },
    ]);
    stepN(lit, 20);
    expect(lit.snapshot().player.condition).toBeGreaterThan(40);

    const cold = level3Storm(false);
    expect(cold.snapshot().heaters?.[0]?.lit).toBe(false);
    stepN(cold, 20);
    expect(cold.snapshot().player.condition).toBeLessThan(40);
  });

  it('burns furnace level 1 fuel from the shared camp supply', () => {
    const lit = level3Storm(true);
    const cold = level3Storm(false);
    stepN(lit, 20);
    stepN(cold, 20);
    const mult = DEFAULT_BALANCE.furnace.blizzardBurnMultiplier;
    const burn = DEFAULT_BALANCE.furnace.levels[1]!.burnPerSec;
    expect(8 - cold.snapshot().camp.fuel).toBeCloseTo(burn * mult, 6);
    expect(8 - lit.snapshot().camp.fuel).toBeCloseTo(2 * burn * mult, 6);
  });

  it('goes out with the camp furnace', () => {
    const sim = crafted(LEVEL_3, (s) => {
      s.camp.buildings.furnace = 1;
      s.camp.fuel = 0;
      for (const p of s.camp.pads) if (p.id === 'pad-signal-tower') p.built = true;
    });
    expect(sim.snapshot().heaters?.[0]?.lit).toBe(false);
  });
});

describe('whiteout visibility (FR-10)', () => {
  it('eases from 1 to 0.35 over the first 3 s of the Level 3 blizzard and is 1 otherwise', () => {
    expect(createSim({ level: LEVEL_3, balance: DEFAULT_BALANCE }).snapshot().visibilityFactor).toBe(1);
    const sim = crafted(LEVEL_3, (s) => {
      s.phase = 'blizzard';
      s.resumePhase = 'blizzard';
      s.weather = { stage: 'blizzard', ticksRemaining: BLIZZARD_TICKS };
      s.camp.buildings.furnace = 1;
      s.camp.fuel = 8;
    });
    expect(sim.snapshot().visibilityFactor).toBe(1);
    stepN(sim, 30);
    const mid = sim.snapshot().visibilityFactor!;
    expect(mid).toBeLessThan(1);
    expect(mid).toBeGreaterThan(0.35);
    stepN(sim, 40);
    expect(sim.snapshot().visibilityFactor).toBeCloseTo(0.35, 6);
  });

  it('leaves Level 1 and Level 2 snapshots without the additive fields', () => {
    for (const level of [LEVEL_1, LEVEL_2]) {
      const snap = createSim({ level, balance: DEFAULT_BALANCE }).step();
      expect('heaters' in snap).toBe(false);
      expect('visibilityFactor' in snap).toBe(false);
    }
  });
});

function fixtureWorker(role: string | null, mutate?: (s: Raw) => void): Sim {
  return crafted(FIXTURE_LEVEL, (s) => {
    const w = s.survivors[0];
    w.status = 'worker';
    w.role = role;
    w.pos = { x: 3, y: 3 };
    w.condition = 100;
    mutate?.(s);
  });
}

describe('worker roles change sim state (FR-08)', () => {
  it('cook: with a kitchen, turns stored food into a meal every cookMealSec', () => {
    const sim = fixtureWorker('cook', (s) => {
      s.camp.buildings.kitchen = 1;
      s.camp.storage = { food: 2 };
    });
    stepN(sim, (DEFAULT_BALANCE.workers.cookMealSec * 1000) / 50);
    expect(sim.snapshot().camp.meals).toBe(1);
    expect(sim.snapshot().camp.storage.food).toBe(1);
  });

  it('builder: halves the build-pad confirmation time', () => {
    const ticksToStart = (role: string | null): number => {
      const sim = fixtureWorker(role, (s) => {
        s.camp.storage = { wood: 4, coal: 2 };
        s.player.pos = { x: 3, y: 2 };
      });
      for (let t = 1; t <= 100; t++) if (sim.step().events.some((e) => e.type === 'BuildStarted')) return t;
      return -1;
    };
    const plain = ticksToStart(null);
    const fast = ticksToStart('builder');
    expect(plain).toBeGreaterThan(0);
    expect(fast).toBeGreaterThan(0);
    expect(fast).toBeLessThan(plain);
  });

  it('gatherer: walks to a revealed node near camp and returns one unit per trip', () => {
    const sim = fixtureWorker('gatherer', (s) => {
      s.resources[0].revealed = true;
      s.player.pos = { x: 0.5, y: 3.5 };
    });
    const trip = (DEFAULT_BALANCE.workers.gathererTripSec * 1000) / 50;
    const start = sim.snapshot().survivors[0]!.position;
    stepN(sim, trip / 2);
    const away = sim.snapshot().survivors[0]!.position;
    expect(Math.hypot(away.x - 1, away.y - 1)).toBeLessThan(0.01); // at the wood node
    expect(Math.hypot(away.x - start.x, away.y - start.y)).toBeGreaterThan(1);
    const events = stepN(sim, trip / 2);
    const snap = sim.snapshot();
    expect(snap.camp.storage.wood).toBe(1);
    expect(snap.resources[0]!.remaining).toBe(3);
    expect(events.some((e) => e.type === 'ResourcesDeposited')).toBe(true);
  });

  it('builder: starts an affordable pad alone once they reach it, and waits when supplies are short', () => {
    const away = { x: 0.5, y: 3.5 };
    const rich = fixtureWorker('builder', (s) => {
      s.camp.storage = { wood: 4, coal: 2 };
      s.player.pos = { ...away };
    });
    expect(stepN(rich, 100).some((e) => e.type === 'BuildStarted')).toBe(true);
    const poor = fixtureWorker('builder', (s) => {
      s.camp.storage = { wood: 1 };
      s.player.pos = { ...away };
    });
    expect(stepN(poor, 100).some((e) => e.type === 'BuildStarted')).toBe(false);
    expect(poor.snapshot().survivors[0]!.work?.idle).toBe('needsSupplies');
    const nobody = fixtureWorker(null, (s) => {
      s.camp.storage = { wood: 4, coal: 2 };
      s.player.pos = { ...away };
    });
    expect(stepN(nobody, 100).some((e) => e.type === 'BuildStarted')).toBe(false);
  });

  it('stoker: carries each coal from the pile to the furnace, and says why when idle', () => {
    const sim = fixtureWorker('stoker', (s) => {
      s.camp.buildings.furnace = 1;
      s.camp.fuel = 1;
      s.camp.storage = { coal: 2 };
      s.player.pos = { x: 0.5, y: 3.5 };
    });
    let carried = 0;
    let walked = 0;
    let last = sim.snapshot().survivors[0]!.position;
    let fuel = 0;
    for (let i = 0; i < 80; i++) {
      const snap = sim.step();
      const w = snap.survivors[0]!;
      if (w.work?.carrying === 'coal') carried += 1;
      walked += Math.hypot(w.position.x - last.x, w.position.y - last.y);
      last = w.position;
      fuel += snap.events.filter((e) => e.type === 'FuelAdded').length;
    }
    expect(fuel).toBe(2);
    expect(carried).toBeGreaterThan(20);
    expect(walked).toBeGreaterThan(2);
    expect(sim.snapshot().survivors[0]!.work?.idle).toBe('noCoal');
  });

  it('explains why every other role is idle', () => {
    const why = (role: string | null) => fixtureWorker(role).snapshot().survivors[0]!.work?.idle;
    expect(why(null)).toBe('noJob');
    expect(why('stoker')).toBe('noFurnace');
    expect(why('cook')).toBe('noKitchen');
    expect(why('gatherer')).toBe('nothingNearby');
  });

  it('assignment is deterministic and replays to the same hash', () => {
    const run = () => {
      const sim = fixtureWorker(null, (s) => {
        s.resources[0].revealed = true;
      });
      sim.step([{ type: 'ASSIGN_WORKER', survivorId: 'surv-1', role: 'gatherer' }]);
      stepN(sim, 400);
      return sim.stateHash();
    };
    expect(run()).toBe(run());
  });
});
