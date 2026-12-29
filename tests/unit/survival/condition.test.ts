import { describe, expect, it } from 'vitest';
import { serializeState } from '../../../src/sim/serialization';
import { REVIVE_FRACTION, stepCondition, stepFollowers, stepFurnace, stepWeather } from '../../../src/sim/systems/survival';
import { BALANCE, count, makeHarness, makeLevel, type Harness } from './harness';

const SECOND = 20;
const ALL = [stepFollowers, stepFurnace, stepWeather, stepCondition];

function blizzard(h: Harness): void {
  h.state.weather.stage = 'blizzard';
  h.state.weather.ticksRemaining = 600;
  h.state.phase = 'blizzard';
}

function tickCondition(h: Harness, n: number): void {
  for (let i = 0; i < n; i++) h.run(stepCondition);
}

describe('warmth effects on condition (spec 5.11, FR-09)', () => {
  it('calm weather does not drain condition outside the zones', () => {
    const h = makeHarness();
    h.state.player.pos = { x: 1.5, y: 1.5 };
    h.state.player.condition = 60;
    tickCondition(h, 5 * SECOND);
    expect(h.state.player.condition).toBe(60);
  });

  it('blizzard outside loses mild 1/s or severe 3/s; outer zone is stable; inner recovers 8/s', () => {
    const mild = makeHarness();
    blizzard(mild);
    mild.state.player.pos = { x: 1.5, y: 1.5 };
    tickCondition(mild, 2 * SECOND);
    expect(mild.state.player.condition).toBeCloseTo(100 - 2 * BALANCE.cold.mildLossPerSec, 9);

    const severe = makeHarness(makeLevel({ weather: { forecastAfterObjectives: [], forecastSec: 2, blizzardSec: 30, severity: 'severe', driftTiles: [] } }));
    blizzard(severe);
    severe.state.player.pos = { x: 1.5, y: 1.5 };
    tickCondition(severe, 2 * SECOND);
    expect(severe.state.player.condition).toBeCloseTo(100 - 2 * BALANCE.cold.severeLossPerSec, 9);

    const outer = makeHarness();
    blizzard(outer);
    outer.state.player.pos = { x: 6.5, y: 8.5 }; // d 2 from camp, campfire outer 2.5
    outer.state.player.condition = 50;
    tickCondition(outer, 2 * SECOND);
    expect(outer.state.player.condition).toBe(50);

    const inner = makeHarness();
    blizzard(inner);
    inner.state.player.condition = 50; // spawn d 1, inner 1.5
    tickCondition(inner, 2 * SECOND);
    expect(inner.state.player.condition).toBeCloseTo(50 + 2 * BALANCE.cold.innerRecoveryPerSec, 9);
    tickCondition(inner, 10 * SECOND);
    expect(inner.state.player.condition).toBe(100);
  });

  it('player collapses at 0 once and revives at 25% in the inner zone', () => {
    const h = makeHarness();
    blizzard(h);
    h.state.player.pos = { x: 1.5, y: 1.5 };
    h.state.player.condition = 0.5;
    tickCondition(h, 2 * SECOND);
    expect(h.state.player.collapsed).toBe(true);
    expect(h.state.player.condition).toBe(0);
    expect(count(h.events, 'PlayerCollapsed')).toBe(1);
    h.state.player.pos = { x: 6.5, y: 10 };
    tickCondition(h, 3 * SECOND);
    expect(h.state.player.collapsed).toBe(true);
    tickCondition(h, 1 * SECOND);
    expect(h.state.player.collapsed).toBe(false);
    expect(h.state.player.condition).toBeGreaterThanOrEqual(BALANCE.player.conditionMax * REVIVE_FRACTION);
  });

  it('followers outside warmth lose condition in the blizzard and collapse; in the inner zone they recover to resting', () => {
    const h = makeHarness();
    blizzard(h);
    const s = h.state.survivors[0]!;
    s.status = 'separated';
    s.condition = 1;
    tickCondition(h, 2 * SECOND);
    expect(s.status).toBe('collapsed');
    expect(count(h.events, 'SurvivorCollapsed')).toBe(1);
    tickCondition(h, 10 * SECOND);
    expect(s.status).toBe('collapsed'); // no self-recovery outside
    s.pos = { x: 6.5, y: 10 };
    tickCondition(h, 4 * SECOND);
    expect(s.status).toBe('resting');
    expect(count(h.events, 'SurvivorRecovered')).toBe(1);
  });

  it('stranded survivors keep their authored condition until rescued', () => {
    const h = makeHarness();
    blizzard(h);
    h.run(stepFollowers);
    tickCondition(h, 10 * SECOND);
    expect(h.state.survivors[0]!.status).toBe('stranded');
    expect(h.state.survivors[0]!.condition).toBe(40);
  });
});

describe('invariants and determinism', () => {
  function scriptedRun(): { hash: string; minCond: number; maxCond: number } {
    const level = makeLevel({
      weather: { forecastAfterObjectives: [], forecastSec: 3, blizzardSec: 30, severity: 'severe', driftTiles: [{ x: 4, y: 4 }, { x: 8, y: 5 }] },
    });
    const h = makeHarness(level);
    h.state.camp.buildings.furnace = 1;
    h.state.camp.fuel = 1;
    let minCond = Infinity;
    let maxCond = -Infinity;
    for (let t = 0; t < 1200; t++) {
      // Deterministic pseudo-random walk driven by the sim's own seeded RNG state.
      const r = (h.state.rngState = (Math.imul(h.state.rngState, 1103515245) + 12345) >>> 0) / 4294967296;
      const p = h.state.player.pos;
      const a = r * Math.PI * 2;
      h.state.player.intent = t % 7 === 0 ? { x: 0, y: 0 } : { x: Math.cos(a), y: Math.sin(a) };
      if (h.state.player.intent.x !== 0) {
        p.x = Math.min(11.5, Math.max(0.5, p.x + Math.cos(a) * 0.15));
        p.y = Math.min(11.5, Math.max(0.5, p.y + Math.sin(a) * 0.15));
      }
      h.runTicks(ALL, 1);
      for (const c of [h.state.player.condition, ...h.state.survivors.map((s) => s.condition)]) {
        minCond = Math.min(minCond, c);
        maxCond = Math.max(maxCond, c);
      }
      for (const d of h.state.snow) expect(d).toBeLessThanOrEqual(3);
    }
    return { hash: serializeState(h.state), minCond, maxCond };
  }

  it('condition stays within 0..100 and the same inputs give byte-identical state', () => {
    const a = scriptedRun();
    const b = scriptedRun();
    expect(a.hash).toBe(b.hash);
    expect(a.minCond).toBeGreaterThanOrEqual(0);
    expect(a.maxCond).toBeLessThanOrEqual(100);
  });
});
