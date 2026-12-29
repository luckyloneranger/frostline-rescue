import { describe, expect, it } from 'vitest';
import { stepCondition, stepFollowers, stepFurnace, stepWeather } from '../../../src/sim/systems/survival';
import { BALANCE, count, makeHarness, makeLevel } from './harness';

const HOLD_TICKS = BALANCE.rescue.warmHoldSec / 0.05; // 30

function nearSurvivor(h: ReturnType<typeof makeHarness>): void {
  h.state.player.pos = { x: 6.5, y: 4.3 }; // 0.8 tiles from s1
  h.state.player.intent = { x: 0, y: 0 };
}

describe('survivor reveal and warming (spec 5.8)', () => {
  it('a survivor under snow stays hidden; at depth 0 becomes stranded once', () => {
    const snow = Array.from({ length: 12 }, () => '0'.repeat(12));
    snow[3] = '000000300000';
    const h = makeHarness(makeLevel({ snow }));
    h.run(stepFollowers);
    expect(h.state.survivors[0]!.status).toBe('hidden');
    h.state.snow[3 * 12 + 6] = 0;
    h.run(stepFollowers);
    h.run(stepFollowers);
    expect(h.state.survivors[0]!.status).toBe('stranded');
    expect(count(h.events, 'SurvivorFound')).toBe(1);
  });

  it('holding position 1.5 s inside the radius makes the survivor follow', () => {
    const h = makeHarness();
    h.run(stepFollowers); // hidden -> stranded
    nearSurvivor(h);
    for (let i = 0; i < HOLD_TICKS - 1; i++) h.run(stepFollowers);
    expect(h.state.survivors[0]!.status).toBe('warming');
    expect(count(h.events, 'SurvivorWarmingStarted')).toBe(1);
    h.run(stepFollowers);
    expect(h.state.survivors[0]!.status).toBe('following');
  });

  it('moving pauses the hold timer and leaving the radius cancels warming', () => {
    const h = makeHarness();
    h.run(stepFollowers);
    nearSurvivor(h);
    for (let i = 0; i < 10; i++) h.run(stepFollowers);
    h.state.player.intent = { x: 0.1, y: 0 };
    for (let i = 0; i < 50; i++) h.run(stepFollowers);
    expect(h.state.survivors[0]!.status).toBe('warming');
    expect(h.state.survivors[0]!.timerTicks).toBe(10);
    h.state.player.pos = { x: 1.5, y: 1.5 };
    h.run(stepFollowers);
    expect(h.state.survivors[0]!.status).toBe('stranded');
    expect(h.state.survivors[0]!.timerTicks).toBe(0);
  });

  it('escort is limited to the follower capacity (3)', () => {
    const entities = [0, 1, 2, 3].map((i) => ({
      kind: 'survivor' as const,
      id: `s${i}`,
      x: 6.2 + i * 0.2,
      y: 3.5,
      condition: 50,
      mandatory: false,
    }));
    const h = makeHarness(makeLevel({ entities }));
    h.run(stepFollowers);
    h.state.player.pos = { x: 6.5, y: 4 };
    for (let i = 0; i < HOLD_TICKS + 2; i++) h.run(stepFollowers);
    const following = h.state.survivors.filter((s) => s.status === 'following').length;
    expect(following).toBe(3);
    expect(h.state.survivors[3]!.status).toBe('stranded');
  });
});

describe('follower return to camp', () => {
  it('follows the player to the inner warm zone, rests, then becomes a worker', () => {
    const h = makeHarness();
    h.run(stepFollowers);
    nearSurvivor(h);
    for (let i = 0; i < HOLD_TICKS; i++) h.run(stepFollowers);
    expect(h.state.survivors[0]!.status).toBe('following');
    // Player walks straight to camp at 3 tiles/s.
    h.state.player.intent = { x: 0, y: 1 };
    let minGap = Infinity;
    for (let t = 0; t < 200 && h.state.survivors[0]!.status === 'following'; t++) {
      h.state.player.pos.y = Math.min(10.5, h.state.player.pos.y + 3 * 0.05);
      h.state.tick++;
      h.run(stepFollowers);
      const s = h.state.survivors[0]!;
      if (s.status === 'following') minGap = Math.min(minGap, Math.hypot(s.pos.x - h.state.player.pos.x, s.pos.y - h.state.player.pos.y));
    }
    const s = h.state.survivors[0]!;
    expect(s.status).toBe('resting');
    expect(count(h.events, 'SurvivorRescued')).toBe(1);
    expect(minGap).toBeGreaterThanOrEqual(0.8 - 1e-9); // never stacks onto the player
    const recoveryTicks = BALANCE.rescue.recoverySec / 0.05;
    for (let i = 0; i < recoveryTicks - 1; i++) h.run(stepFollowers);
    expect(s.status).toBe('resting');
    h.run(stepFollowers);
    expect(s.status).toBe('worker');
    expect(s.role).toBeNull();
  });

  it('separates to the nearest cleared tile when the player is too far, and rejoins on approach', () => {
    const snow = Array.from({ length: 12 }, () => '0'.repeat(12));
    snow[3] = '000002220000';
    const h = makeHarness(makeLevel({ snow }));
    const s = h.state.survivors[0]!;
    s.status = 'following';
    s.pos = { x: 6.5, y: 3.5 }; // standing in snow
    h.state.player.pos = { x: 6.5, y: 11.5 }; // 8 tiles away > 6
    h.run(stepFollowers);
    expect(s.status).toBe('separated');
    expect(count(h.events, 'SurvivorSeparated')).toBe(1);
    const tx = Math.floor(s.pos.x);
    const ty = Math.floor(s.pos.y);
    expect(h.state.snow[ty * 12 + tx]).toBe(0);
    expect(Math.abs(tx - 6) + Math.abs(ty - 3)).toBe(1); // adjacent cleared tile
    h.run(stepFollowers);
    expect(s.status).toBe('separated');
    h.state.player.pos = { x: s.pos.x, y: s.pos.y + 1 };
    h.run(stepFollowers);
    expect(s.status).toBe('following');
  });

  it('paths around walls through the gap without entering blocked tiles', () => {
    const collision = Array.from({ length: 12 }, () => '.'.repeat(12));
    collision[6] = '.###########'; // only x=0 is open
    const h = makeHarness(makeLevel({ collision }));
    const s = h.state.survivors[0]!;
    s.status = 'following';
    s.pos = { x: 3.5, y: 5.5 };
    h.state.player.pos = { x: 3.5, y: 8.5 };
    let reachedBelow = false;
    for (let t = 0; t < 200; t++) {
      h.run(stepFollowers);
      expect(collision[Math.floor(s.pos.y)]![Math.floor(s.pos.x)]).toBe('.');
      if (s.pos.y > 7) reachedBelow = true;
      if (s.status !== 'following') break;
    }
    expect(reachedBelow).toBe(true);
  });

  it('a collapsed survivor can be re-warmed and continues the rescue', () => {
    const h = makeHarness();
    const s = h.state.survivors[0]!;
    s.status = 'collapsed';
    s.condition = 0;
    nearSurvivor(h);
    for (let i = 0; i < HOLD_TICKS; i++) h.run(stepFollowers);
    expect(s.status).toBe('following');
    expect(s.condition).toBe(25);
    expect(count(h.events, 'SurvivorRecovered')).toBe(1);
  });

  it('a rescued survivor is never stranded and following at once (single status per tick)', () => {
    const h = makeHarness();
    const systems = [stepFollowers, stepFurnace, stepWeather, stepCondition];
    h.run(stepFollowers);
    nearSurvivor(h);
    h.runTicks(systems, HOLD_TICKS + 1);
    const seen = new Set<string>();
    for (let t = 0; t < 120; t++) {
      h.state.player.pos.y = Math.min(10.5, h.state.player.pos.y + 0.15);
      h.runTicks(systems, 1);
      seen.add(h.state.survivors[0]!.status);
    }
    expect(seen.has('stranded')).toBe(false);
    expect(h.state.survivors[0]!.status).toBe('worker');
  });
});
