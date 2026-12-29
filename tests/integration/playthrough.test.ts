import { describe, expect, it } from 'vitest';
import type { BalanceConfig, GameAction, SimSnapshot } from '../../src/contracts';
import { DEFAULT_BALANCE } from '../../src/content/balance';
import { LEVEL_1 } from '../../src/data/level1';
import { createSim } from '../../src/sim';
import { Autoplay, FINALE_PLAN } from './autoplay';

const MAX_TICKS = 20 * 60 * 10;

function run(balance: BalanceConfig = DEFAULT_BALANCE, opts: { sabotage?: boolean } = {}) {
  const sim = createSim({ level: LEVEL_1, balance });
  const bot = new Autoplay(LEVEL_1);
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

describe('Level 1 integrated playthrough', () => {
  it('a scripted player (movement, clearing, pickup, deposit, rescue, builds, stoker, finale) wins', () => {
    const { snap, types } = run();
    expect(snap.phase).toBe('won');
    for (const e of [
      'SnowDepthReduced', 'TileRevealed', 'ResourceCollected', 'ResourcesDeposited', 'BuildingCompleted',
      'SurvivorFound', 'SurvivorRescued', 'SurvivorRecovered', 'WorkerAssigned', 'ForecastStarted',
      'BlizzardStarted', 'BlizzardEnded', 'LevelCompleted', 'CheckpointCreated',
    ]) expect(types.has(e), e).toBe(true);
    expect(snap.camp.pads.every((p) => p.state === 'built')).toBe(true);
    expect(snap.survivors.some((s) => s.status === 'worker' && s.role === 'stoker')).toBe(true);
    expect(snap.objectives.every((o) => o.complete)).toBe(true);
  });

  it('is deterministic: same inputs give the same snapshot hash at every sample and at the end', () => {
    const a = run();
    const b = run();
    expect(a.actionLog).toEqual(b.actionLog);
    expect(a.hashes).toEqual(b.hashes);
    expect(a.sim.stateHash()).toBe(b.sim.stateHash());
    expect(JSON.stringify(a.snap)).toBe(JSON.stringify(b.snap));
    // Replaying the recorded action stream into a fresh sim reproduces the exact same end state.
    const replay = createSim({ level: LEVEL_1, balance: DEFAULT_BALANCE });
    for (const acts of a.actionLog) replay.step(acts);
    expect(replay.stateHash()).toBe(a.sim.stateHash());
  });

  it('fails clearly (furnace out in the blizzard) and retries deterministically from the checkpoint', () => {
    const harsh: BalanceConfig = { ...DEFAULT_BALANCE, furnace: { ...DEFAULT_BALANCE.furnace, blizzardBurnMultiplier: 400 } };
    const failed = run(harsh, { sabotage: true });
    expect(failed.snap.phase).toBe('failed');
    expect(failed.snap.failure?.reason).toBe('furnace-out');
    expect(failed.snap.checkpointAvailable).toBe(true);
    const cp = failed.sim.checkpoint();
    expect(cp.tick).toBeGreaterThan(0);

    const retryOnce = () => {
      const sim = createSim({ level: LEVEL_1, balance: harsh });
      // Re-run the identical failing prefix so this sim holds the same retry checkpoint.
      let cpData = '';
      for (const acts of failed.actionLog) {
        const sn = sim.step(acts);
        // The retry checkpoint is stored at the end of the step that first reports it.
        if (!cpData && sn.checkpointAvailable) cpData = sim.checkpoint().data;
      }
      expect(sim.snapshot().phase).toBe('failed');
      const snap = sim.step([{ type: 'RETRY_FROM_CHECKPOINT' }]);
      expect(snap.phase).toBe('playing');
      expect(snap.weather.stage).toBe('forecast');
      expect(sim.checkpoint().data).toBe(cpData); // byte-identical pre-finale state
      expect(snap.failure).toBeNull();
      expect(snap.events.some((e) => e.type === 'CheckpointRestored')).toBe(true);
      // Play on with a player who stokes properly (normal balance rules would apply; harsh burn still needs stoker coal).
      const bot = new Autoplay(LEVEL_1, FINALE_PLAN);
      let s = snap;
      const states: string[] = [];
      for (let t = 0; t < 2000 && s.phase !== 'won' && s.phase !== 'failed'; t++) {
        s = sim.step(bot.act(s));
        if (t % 50 === 0) states.push(sim.stateHash());
      }
      return { s, states, hash: sim.stateHash() };
    };
    const one = retryOnce();
    const two = retryOnce();
    expect(one.states).toEqual(two.states);
    expect(one.hash).toBe(two.hash);
  });
});
