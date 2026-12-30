import { describe, expect, it } from 'vitest';
import { SOUNDS, furnaceLevel, soundsForSnapshot, windLevel } from '../../../src/audio/plan';
import { whiteoutAlpha } from '../../../src/ui/whiteout';
import { LEVEL_1 } from '../../../src/content/level1';
import { LEVEL_3 } from '../../../src/content/level3';
import { makeSnapshot } from '../hud-level/snapshot-factory';

describe('audio plan', () => {
  it('maps events to sounds, pickup by resource family', () => {
    const snap = makeSnapshot({
      events: [
        { type: 'SnowDepthReduced', tick: 1, x: 1, y: 1, depth: 1 },
        { type: 'ResourceCollected', tick: 1, entityId: 'a', resource: 'coal', amount: 1, remaining: 0 },
        { type: 'ResourceCollected', tick: 1, entityId: 'b', resource: 'scrap', amount: 1, remaining: 0 },
        { type: 'SurvivorRescued', tick: 1, survivorId: 's' },
        { type: 'FuelLow', tick: 1, threshold: 0.25 },
        { type: 'LevelCompleted', tick: 1 },
      ] as never,
    });
    expect(soundsForSnapshot(snap)).toEqual(['shovel', 'pickup-coal', 'pickup-scrap', 'rescue', 'low-fuel', 'complete']);
    for (const name of Object.keys(SOUNDS)) expect(SOUNDS[name as keyof typeof SOUNDS].length).toBeGreaterThan(0);
  });

  it('the rope rips louder and longer for bigger loops, and wolves and gusts have their own voices', () => {
    const heard = (e: object) => soundsForSnapshot(makeSnapshot({ events: [{ tick: 1, ...e }] as never }));
    const loop = (n: number) => heard({ type: 'SnowRoped', tiles: Array.from({ length: n }, (_, x) => ({ x, y: 0 })) });
    expect([loop(1), loop(10), loop(24)]).toEqual([['rope-rip'], ['rope-rip-big'], ['rope-rip-huge']]);
    const weight = (n: keyof typeof SOUNDS): number => SOUNDS[n].reduce((a, t) => a + t.gain * t.dur, 0);
    expect(weight('rope-rip-big')).toBeGreaterThan(weight('rope-rip'));
    expect(weight('rope-rip-huge')).toBeGreaterThan(weight('rope-rip-big'));
    expect([heard({ type: 'WolfStalks' }), heard({ type: 'WolfBit' }), heard({ type: 'WolfCaught' }), heard({ type: 'GustHit' })].flat()).toEqual(['wolf-growl', 'wolf-bite', 'wolf-caught', 'gust']);
  });

  it('wind follows weather and the furnace loop needs fuel and a running game', () => {
    const calm = makeSnapshot({ weather: { stage: 'calm' } });
    const storm = makeSnapshot({ weather: { stage: 'blizzard', severity: 'severe' } });
    expect(windLevel(storm)).toBeGreaterThan(windLevel(calm));
    expect(furnaceLevel(makeSnapshot({ phase: 'playing', camp: { fuel: 10, maxFuel: 20 } }))).toBeGreaterThan(0);
    expect(furnaceLevel(makeSnapshot({ phase: 'playing', camp: { fuel: 0, maxFuel: 20 } }))).toBe(0);
    expect(furnaceLevel(makeSnapshot({ phase: 'paused', camp: { fuel: 10, maxFuel: 20 } }))).toBe(0);
  });
});

describe('whiteout', () => {
  it('applies only in a flagged level during the blizzard', () => {
    const storm = makeSnapshot({ weather: { stage: 'blizzard' } });
    expect(whiteoutAlpha(LEVEL_3, storm)).toBe(1);
    expect(whiteoutAlpha(LEVEL_3, makeSnapshot({ weather: { stage: 'calm' } }))).toBe(0);
    expect(whiteoutAlpha(LEVEL_1, storm)).toBe(0);
  });
});
