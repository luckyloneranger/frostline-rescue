// Regression tests for the critical findings of the zero-context usability review
// (docs/evidence/usability-review.md): furnace refuelling, cold-furnace deposits, and rescue
// registration at a cold furnace. Runs the real integrated SYSTEM_ORDER on Level 1.
import { describe, expect, it } from 'vitest';
import type { DomainEvent, GameAction } from '../../src/contracts';
import { DEFAULT_BALANCE } from '../../src/content/balance';
import { LEVEL_1 } from '../../src/data/level1';
import type { EventPayload, SystemContext } from '../../src/sim/context';
import { bindRng } from '../../src/sim/rng';
import { warmRadii } from '../../src/sim/snapshot';
import { createInitialState, type GameState } from '../../src/sim/state';
import { SYSTEM_ORDER } from '../../src/sim/systems';
import { buildHudModel } from '../../src/ui/hud-model';
import { computeLayout, intersects } from '../../src/ui/layout';
import { t } from '../../src/ui/strings';
import { makeSnapshot } from '../unit/hud-level/snapshot-factory';

const SECOND = 20; // 50 ms ticks
const CAMP = LEVEL_1.camp;

function tick(state: GameState, actions: GameAction[] = []): DomainEvent[] {
  state.tick += 1;
  const events: DomainEvent[] = [];
  const ctx: SystemContext = {
    level: LEVEL_1,
    balance: DEFAULT_BALANCE,
    rng: bindRng(state),
    dt: 0.05,
    actions,
    emit: (e: EventPayload) => events.push({ ...e, tick: state.tick } as DomainEvent),
    requestCheckpoint: () => {},
  };
  for (const s of SYSTEM_ORDER) s.run(state, ctx);
  return events;
}

/** Level 1 with Furnace 1 built and the player standing at the furnace. */
function campWithFurnace(fuel: number): GameState {
  const s = createInitialState(LEVEL_1, DEFAULT_BALANCE.player.startCapacity, DEFAULT_BALANCE.player.conditionMax);
  s.camp.buildings.furnace = 1;
  const pad = s.camp.pads.find((p) => p.id === 'pad-furnace-1')!;
  pad.built = true;
  s.camp.fuel = fuel;
  s.player.pos = { x: CAMP.x, y: CAMP.y };
  s.player.intent = { x: 0, y: 0 };
  return s;
}

/** Fully cold: fuel 0 for longer than the 5 s shrink, so the furnace warm zone is gone. */
function coldCamp(): GameState {
  const s = campWithFurnace(0);
  s.camp.fuelOutTicks = 10 * SECOND;
  expect(warmRadii(s, DEFAULT_BALANCE).inner).toBe(0);
  return s;
}

describe('usability fix 1: furnace refuelling is possible and explained', () => {
  it('a freshly seeded furnace (2 fuel) burns for well over 40 s in calm weather', () => {
    const s = campWithFurnace(2);
    s.player.pos = { x: 1.5, y: 21.5 }; // away from camp so no auto-refuel
    for (let i = 0; i < 60 * SECOND; i++) tick(s);
    expect(s.camp.fuel).toBeGreaterThan(0);
  });

  it('standing at camp with stored coal refuels a low furnace automatically', () => {
    const s = coldCamp();
    s.camp.storage = { coal: 4 };
    const ev = tick(s);
    expect(s.camp.fuel).toBeGreaterThan(0.99); // one coal added, minus one tick of burn
    expect(ev.some((e) => e.type === 'FuelAdded')).toBe(true);
    // Only tops up while at or below 15%: the rest of the coal stays in storage (objectives, Stoker).
    for (let i = 0; i < 5 * SECOND; i++) tick(s);
    expect(s.camp.fuel).toBeGreaterThan(10 * 0.15);
    expect(s.camp.storage.coal).toBe(2);
  });

  it('a tap / Space at camp (CONTEXT_ACTION without target) adds stored coal', () => {
    const s = campWithFurnace(5);
    s.camp.storage = { coal: 3 };
    tick(s, [{ type: 'CONTEXT_ACTION' }]);
    expect(s.camp.storage.coal ?? 0).toBe(0);
    expect(s.camp.fuel).toBeGreaterThan(7.9);
  });

  it('the HUD fuel readout tells the player how to refuel when low or out', () => {
    const hint = t('hud.refuelHint');
    const at = (fuel: number) => buildHudModel(makeSnapshot({ camp: { buildings: { furnace: 1 }, fuel, maxFuel: 10 } })).fuel!.text;
    expect(at(2)).toContain(hint);
    expect(at(0)).toContain(hint);
    expect(at(8)).not.toContain(hint);
  });

  it('the counters panel grows for the two-line hint without colliding with pause or the player area', () => {
    for (const forecastVisible of [true, false]) {
      const base = computeLayout({ forecastVisible, objectiveHasProgress: true });
      const l = computeLayout({ forecastVisible, objectiveHasProgress: true, fuelHint: true });
      expect(l.counters.h).toBeGreaterThan(base.counters.h);
      for (const r of [l.objective, l.forecast, l.pause]) expect(intersects(r, l.counters)).toBe(false);
      for (const r of [l.counters, l.pause]) expect(intersects(r, l.playerSafe)).toBe(false);
    }
  });
});

describe('usability fix 2: a cold furnace still accepts deposits (no soft-lock)', () => {
  it('carried supplies are deposited at a 0% furnace', () => {
    const s = coldCamp();
    s.player.inventory = { wood: 4, scrap: 2 };
    const ev: DomainEvent[] = [];
    for (let i = 0; i < SECOND; i++) ev.push(...tick(s));
    expect(s.player.inventory).toEqual({});
    expect(s.camp.storage.wood).toBe(4);
    expect(s.camp.storage.scrap).toBe(2);
    expect(ev.some((e) => e.type === 'ResourcesDeposited')).toBe(true);
  });

  it('deposited coal relights a cold furnace in the same visit', () => {
    const s = coldCamp();
    s.player.inventory = { coal: 5 };
    for (let i = 0; i < SECOND; i++) tick(s);
    expect(s.camp.fuel).toBeGreaterThan(0);
    expect((s.camp.storage.coal ?? 0) + Math.ceil(s.camp.fuel)).toBe(5);
  });
});

describe('usability fix 3: escorting the survivor to the fire registers the rescue', () => {
  it('counts the rescue at a cold furnace and completes the objective', () => {
    const s = coldCamp();
    const sv = s.survivors.find((x) => x.id === 'survivor-mara')!;
    sv.status = 'following';
    sv.pos = { x: CAMP.x, y: CAMP.y - 0.8 }; // trailing the player by the follow distance
    const ev: DomainEvent[] = [];
    for (let i = 0; i < 3; i++) ev.push(...tick(s));
    expect(ev.some((e) => e.type === 'SurvivorRescued')).toBe(true);
    expect(['resting', 'worker']).toContain(sv.status);
    expect(s.objectives.find((o) => o.id === 'obj-rescue')?.complete).toBe(true);
  });

  it('the rescue objective says where to bring the survivor', () => {
    expect(t('obj.rescue1').toLowerCase()).toContain('fire');
  });
});
