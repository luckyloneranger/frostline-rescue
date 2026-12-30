import { describe, expect, it } from 'vitest';
import { warmRadii } from '../../../src/sim/snapshot';
import { START_BLIZZARD_TARGET } from '../../../src/sim/actions';
import { stepFurnace, stepWeather, zoneAt } from '../../../src/sim/systems/survival';
import { BALANCE, count, makeHarness, makeLevel, type Harness } from './harness';

const F1 = BALANCE.furnace.levels[1]!; // inner 3, outer 5, burn 0.025/s, max 10

function withFurnace(fuel: number): Harness {
  const h = makeHarness();
  h.state.camp.buildings.furnace = 1;
  h.state.camp.fuel = fuel;
  return h;
}

describe('furnace coal consumption (spec 5.11)', () => {
  it('does not burn coal before the furnace is built', () => {
    const h = makeHarness();
    h.state.camp.fuel = 5;
    for (let i = 0; i < 100; i++) h.run(stepFurnace);
    expect(h.state.camp.fuel).toBe(5);
    expect(h.events).toHaveLength(0);
  });

  it('burns burnPerSec of simulated time, doubled during the blizzard', () => {
    const h = withFurnace(10);
    for (let i = 0; i < 20; i++) h.run(stepFurnace); // 1 s
    expect(h.state.camp.fuel).toBeCloseTo(10 - F1.burnPerSec, 9);
    h.state.weather.stage = 'blizzard';
    for (let i = 0; i < 20; i++) h.run(stepFurnace);
    expect(h.state.camp.fuel).toBeCloseTo(10 - F1.burnPerSec * (1 + BALANCE.furnace.blizzardBurnMultiplier), 9);
  });

  it('announces 30%, 15% and 5% once each, in order, and re-arms after refuelling', () => {
    const h = withFurnace(3.05);
    const ticks = Math.ceil((3.05 / F1.burnPerSec) * 20) + 5;
    for (let i = 0; i < ticks; i++) h.run(stepFurnace);
    const lows = h.events.filter((e) => e.type === 'FuelLow').map((e) => (e as { threshold: number }).threshold);
    expect(lows).toEqual([0.3, 0.15, 0.05]);
    expect(count(h.events, 'FurnaceOut')).toBe(1);
    expect(h.state.camp.fuel).toBe(0);
    h.state.camp.fuel = 8; // stoker refuel
    h.run(stepFurnace);
    expect(h.state.camp.lowFuelAnnounced).toBe(-1);
    expect(h.state.camp.fuelOutTicks).toBe(0);
  });

  it('shrinks the warm zone over 5 s when coal runs out instead of switching off', () => {
    const h = withFurnace(0);
    const full = warmRadii(h.state, BALANCE);
    expect(full.inner).toBe(F1.innerRadius);
    for (let i = 0; i < 50; i++) h.run(stepFurnace); // 2.5 s out
    const half = warmRadii(h.state, BALANCE);
    expect(half.inner).toBeCloseTo(F1.innerRadius / 2, 9);
    expect(half.outer).toBeCloseTo(F1.outerRadius / 2, 9);
    for (let i = 0; i < 50; i++) h.run(stepFurnace);
    expect(warmRadii(h.state, BALANCE).outer).toBe(0);
    expect(h.state.camp.fuelOutTicks).toBe(100);
  });

  it('classifies zones by distance from the furnace', () => {
    const h = withFurnace(5);
    let zones: string[] = [];
    h.run((state, ctx) => {
      zones = [
        zoneAt(state, ctx, { x: 6.5, y: 8 }), // d 2.5
        zoneAt(state, ctx, { x: 6.5, y: 6.5 }), // d 4
        zoneAt(state, ctx, { x: 6.5, y: 4.5 }), // d 6
      ];
    });
    expect(zones).toEqual(['inner', 'outer', 'outside']);
  });
});

describe('forecast and blizzard timeline', () => {
  const forecastTicks = 2 / 0.05;

  it('stays calm until the forecast objectives are complete', () => {
    const h = makeHarness();
    for (let i = 0; i < 100; i++) h.run(stepWeather);
    expect(h.state.weather.stage).toBe('calm');
    h.state.objectives[0]!.complete = true;
    h.run(stepWeather);
    expect(h.state.weather.stage).toBe('forecast');
    expect(h.events).toContainEqual({ type: 'ForecastStarted', blizzardInSec: 2 });
  });

  it('requests the checkpoint on the last forecast tick, then starts the blizzard and ends it after blizzardSec', () => {
    const h = makeHarness();
    h.state.objectives[0]!.complete = true;
    const tick = () => {
      h.state.tick++;
      h.run(stepWeather);
    };
    tick(); // -> forecast
    for (let i = 0; i < forecastTicks - 1; i++) tick();
    expect(h.state.weather.stage).toBe('forecast');
    expect(h.checkpoints).toEqual([h.state.tick]);
    tick();
    expect(h.state.weather.stage).toBe('blizzard');
    expect(h.state.phase).toBe('blizzard');
    expect(count(h.events, 'BlizzardStarted')).toBe(1);
    for (let i = 0; i < 30 / 0.05 - 1; i++) tick();
    expect(h.state.weather.stage).toBe('blizzard');
    tick();
    expect(h.state.weather.stage).toBe('cleared');
    expect(h.state.phase).toBe('playing');
    expect(count(h.events, 'BlizzardEnded')).toBe(1);
    expect(h.checkpoints).toHaveLength(1);
  });

  it('keeps the forecast countdown running while a hint is on screen', () => {
    const h = makeHarness();
    h.state.objectives[0]!.complete = true;
    h.run(stepWeather);
    const before = h.state.weather.ticksRemaining;
    h.state.tutorial.active = ['tut-1'];
    for (let i = 0; i < 20; i++) h.run(stepWeather);
    expect(h.state.weather.ticksRemaining).toBe(before - 20);
  });

  it('CONTEXT_ACTION start-blizzard skips the countdown, still checkpointing first', () => {
    const h = makeHarness();
    h.state.objectives[0]!.complete = true;
    h.run(stepWeather);
    h.run(stepWeather, [{ type: 'CONTEXT_ACTION', targetId: START_BLIZZARD_TARGET }]);
    expect(h.checkpoints).toHaveLength(1);
    expect(h.state.weather.stage).toBe('forecast');
    h.run(stepWeather);
    expect(h.state.weather.stage).toBe('blizzard');
  });

  it('wind drifts shallow snow on cleared drift tiles, but not inside the inner warm zone', () => {
    const driftTiles = [
      { x: 2, y: 2 }, // outside, cleared -> drifts
      { x: 6, y: 10 }, // camp centre (inner zone) -> stays clear
      { x: 3, y: 2 }, // already depth 2 -> unchanged
    ];
    const level = makeLevel({
      weather: { forecastAfterObjectives: [], forecastSec: 2, blizzardSec: 30, severity: 'mild', driftTiles },
    });
    const h = makeHarness(level);
    h.state.snow[2 * 12 + 3] = 2;
    for (let i = 0; i < 40 + 1 + 5 * 20; i++) h.run(stepWeather); // forecast 2 s, then 5 s of blizzard
    expect(h.state.weather.stage).toBe('blizzard');
    expect(h.state.snow[2 * 12 + 2]).toBe(1);
    expect(h.state.snow[10 * 12 + 6]).toBe(0);
    expect(h.state.snow[2 * 12 + 3]).toBe(2);
    expect(h.events.filter((e) => e.type === 'SnowDrifted')).toEqual([{ type: 'SnowDrifted', tiles: [{ x: 2, y: 2 }] }]);
  });
});
