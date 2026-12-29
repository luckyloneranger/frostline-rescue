import { describe, expect, it } from 'vitest';
import type { BalanceConfig, GameAction, SimSnapshot } from '../../src/contracts';
import { DEFAULT_BALANCE } from '../../src/content/balance';
import { LEVEL_3 } from '../../src/content/level3';
import { createSim } from '../../src/sim';
import { L3_FINALE_PLAN, Level3Autoplay } from './level3-autoplay';

const MAX_TICKS = 20 * 60 * 20;

function run(balance: BalanceConfig = DEFAULT_BALANCE, opts: { sabotage?: boolean } = {}) {
  const sim = createSim({ level: LEVEL_3, balance });
  const bot = new Level3Autoplay(LEVEL_3);
  const types = new Set<string>();
  const actionLog: GameAction[][] = [];
  const hashes: string[] = [];
  let snap: SimSnapshot = sim.snapshot();
  for (let t = 0; t < MAX_TICKS; t++) {
    if (opts.sabotage && snap.weather.stage === 'forecast') bot.sabotage = true;
    const acts = bot.act(snap);
    actionLog.push(acts);
    snap = sim.step(acts);
    if (t % 100 === 0) hashes.push(sim.stateHash());
    for (const e of snap.events) types.add(e.type);
    if (snap.phase === 'won' || snap.phase === 'failed') break;
  }
  return { sim, snap, types, actionLog, hashes };
}

describe('Level 3 integrated playthrough', () => {
  it('a scripted player rescues four survivors across both areas, builds the tower and wins the 60 s finale', () => {
    const { snap, types } = run();
    expect(snap.phase).toBe('won');
    for (const e of [
      'SurvivorFound', 'SurvivorRescued', 'SurvivorRecovered', 'BuildingCompleted', 'ForecastStarted',
      'BlizzardStarted', 'BlizzardEnded', 'LevelCompleted', 'CheckpointCreated',
    ]) expect(types.has(e), e).toBe(true);
    expect(snap.survivors).toHaveLength(4);
    expect(snap.survivors.every((s) => s.status === 'worker')).toBe(true);
    expect(snap.camp.buildings.signalTower).toBe(1);
    expect(snap.camp.buildings.furnace).toBe(2);
    expect(snap.camp.pads.every((p) => p.state === 'built')).toBe(true);
    expect(snap.objectives.filter((o) => LEVEL_3.completionObjectives.includes(o.id)).every((o) => o.complete)).toBe(true);
  });

  it('keeps Bram hidden until the signal tower is built', () => {
    const sim = createSim({ level: LEVEL_3, balance: DEFAULT_BALANCE });
    const bot = new Level3Autoplay(LEVEL_3);
    let snap = sim.snapshot();
    let bramFoundBeforeTower = false;
    for (let t = 0; t < MAX_TICKS && snap.phase !== 'won'; t++) {
      snap = sim.step(bot.act(snap));
      const tower = snap.camp.pads.find((p) => p.id === 'pad-signal-tower')!;
      const bram = snap.survivors.find((s) => s.id === 'survivor-bram')!;
      if (tower.state !== 'built' && bram.status !== 'hidden') bramFoundBeforeTower = true;
      if (tower.state === 'built') break;
    }
    expect(bramFoundBeforeTower).toBe(false);
    expect(snap.camp.buildings.signalTower).toBe(1);
  });

  it('is deterministic: same inputs give the same hashes, end state and replay', () => {
    const a = run();
    const b = run();
    expect(a.actionLog).toEqual(b.actionLog);
    expect(a.hashes).toEqual(b.hashes);
    expect(a.sim.stateHash()).toBe(b.sim.stateHash());
    expect(JSON.stringify(a.snap)).toBe(JSON.stringify(b.snap));
    const replay = createSim({ level: LEVEL_3, balance: DEFAULT_BALANCE });
    for (const acts of a.actionLog) replay.step(acts);
    expect(replay.stateHash()).toBe(a.sim.stateHash());
  });

  it('fails clearly (furnace out in the whiteout) and retries deterministically from the checkpoint', () => {
    const harsh: BalanceConfig = { ...DEFAULT_BALANCE, furnace: { ...DEFAULT_BALANCE.furnace, blizzardBurnMultiplier: 400 } };
    const failed = run(harsh, { sabotage: true });
    expect(failed.snap.phase).toBe('failed');
    expect(failed.snap.failure?.reason).toBe('furnace-out');
    expect(failed.snap.checkpointAvailable).toBe(true);
    expect(failed.sim.checkpoint().tick).toBeGreaterThan(0);

    const retryOnce = () => {
      const sim = createSim({ level: LEVEL_3, balance: harsh });
      let cpData = '';
      for (const acts of failed.actionLog) {
        const sn = sim.step(acts);
        if (!cpData && sn.checkpointAvailable) cpData = sim.checkpoint().data;
      }
      expect(sim.snapshot().phase).toBe('failed');
      const snap = sim.step([{ type: 'RETRY_FROM_CHECKPOINT' }]);
      expect(snap.phase).toBe('playing');
      expect(snap.weather.stage).toBe('forecast');
      expect(sim.checkpoint().data).toBe(cpData); // byte-identical pre-finale state
      expect(snap.failure).toBeNull();
      expect(snap.survivors.every((s) => s.status === 'worker')).toBe(true);
      expect(snap.events.some((e) => e.type === 'CheckpointRestored')).toBe(true);
      const bot = new Level3Autoplay(LEVEL_3, L3_FINALE_PLAN);
      let s = snap;
      const states: string[] = [];
      for (let t = 0; t < 2000 && s.phase !== 'won' && s.phase !== 'failed'; t++) {
        s = sim.step(bot.act(s));
        if (t % 50 === 0) states.push(sim.stateHash());
      }
      return { states, hash: sim.stateHash() };
    };
    const one = retryOnce();
    const two = retryOnce();
    expect(one.states).toEqual(two.states);
    expect(one.hash).toBe(two.hash);
  });
});
