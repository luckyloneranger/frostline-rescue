// Level 4 "Driftwood Shore" integrated playthrough: a scripted win that uses the portable heater and
// meets both hazards, a failure plus checkpoint retry, and determinism with action-log replay.
import { describe, expect, it } from 'vitest';
import type { BalanceConfig, GameAction, SimSnapshot } from '../../src/contracts';
import { DEFAULT_BALANCE } from '../../src/content/balance';
import { LEVEL_4 as FULL } from '../../src/content/level4';
import { createSim, withStorm } from '../../src/sim';
import { L4_FINALE_PLAN, Level4Autoplay } from './level4-autoplay';

// The plain storm at the end; the search that replaces it is covered in finale.test.ts.
const LEVEL_4 = withStorm(FULL);
const MAX_TICKS = 20 * 60 * 20;

function run(balance: BalanceConfig = DEFAULT_BALANCE, opts: { sabotage?: boolean } = {}) {
  const sim = createSim({ level: LEVEL_4, balance });
  const bot = new Level4Autoplay(LEVEL_4);
  const types = new Set<string>();
  const iceStages = new Set<string>();
  const actionLog: GameAction[][] = [];
  const hashes: string[] = [];
  let snap: SimSnapshot = sim.snapshot();
  let minCondition = snap.player.condition;
  let heaterWarmedPlayer = false;
  for (let t = 0; t < MAX_TICKS; t++) {
    if (opts.sabotage && snap.weather.stage === 'forecast') bot.sabotage = true;
    const acts = bot.act(snap);
    actionLog.push(acts);
    snap = sim.step(acts);
    if (t % 100 === 0) hashes.push(sim.stateHash());
    for (const e of snap.events) {
      types.add(e.type);
      if (e.type === 'IceStageChanged') iceStages.add(e.stage);
    }
    minCondition = Math.min(minCondition, snap.player.condition);
    const placed = snap.portableHeaters?.find((h) => h.status === 'placed');
    if (placed && snap.weather.stage !== 'calm' && Math.hypot(placed.position.x - snap.player.position.x, placed.position.y - snap.player.position.y) <= placed.innerRadius) heaterWarmedPlayer = true;
    if (snap.phase === 'won' || snap.phase === 'failed') break;
  }
  return { sim, snap, types, iceStages, actionLog, hashes, bot, minCondition, heaterWarmedPlayer };
}

describe('Level 4 integrated playthrough', () => {
  it('a scripted player crosses the ice, waits out the avalanche, places the heater and wins the storm', () => {
    const { snap, types, iceStages, bot, heaterWarmedPlayer } = run();
    expect(snap.phase).toBe('won');
    for (const e of [
      'SurvivorRescued', 'SurvivorRecovered', 'BuildingCompleted', 'ForecastStarted', 'BlizzardStarted', 'BlizzardEnded',
      'LevelCompleted', 'CheckpointCreated', 'PortableHeaterPicked', 'PortableHeaterPlaced', 'IceStageChanged',
      'AvalancheWarning', 'AvalancheFell',
    ]) expect(types.has(e), e).toBe(true);
    expect([...iceStages]).toEqual(expect.arrayContaining(['cracked', 'critical']));
    expect(iceStages.has('broken')).toBe(false); // the bot respects the critical warning
    expect(bot.avalancheWaitTicks).toBeGreaterThan(0);
    expect(heaterWarmedPlayer).toBe(true);
    expect(snap.survivors).toHaveLength(3);
    expect(snap.survivors.every((s) => s.status === 'worker')).toBe(true);
    expect(snap.camp.buildings.furnace).toBe(2);
    expect(snap.camp.buildings.shelter).toBe(1);
    expect(snap.objectives.filter((o) => LEVEL_4.completionObjectives.includes(o.id)).every((o) => o.complete)).toBe(true);
    // The avalanche fell on the east passage, not on the player.
    expect(snap.hazards?.avalanches[0]?.phase).toBe('fallen');
  });

  it('is deterministic: same inputs give the same hashes, end state and replay', () => {
    const a = run();
    const b = run();
    expect(a.actionLog).toEqual(b.actionLog);
    expect(a.hashes).toEqual(b.hashes);
    expect(a.sim.stateHash()).toBe(b.sim.stateHash());
    expect(JSON.stringify(a.snap)).toBe(JSON.stringify(b.snap));
    const replay = createSim({ level: LEVEL_4, balance: DEFAULT_BALANCE });
    for (const acts of a.actionLog) replay.step(acts);
    expect(replay.stateHash()).toBe(a.sim.stateHash());
  });

  it('fails clearly (furnace out in the sea storm) and retries deterministically from the checkpoint', () => {
    const harsh: BalanceConfig = { ...DEFAULT_BALANCE, furnace: { ...DEFAULT_BALANCE.furnace, blizzardBurnMultiplier: 400 } };
    const failed = run(harsh, { sabotage: true });
    expect(failed.snap.phase).toBe('failed');
    expect(failed.snap.failure?.reason).toBe('furnace-out');
    expect(failed.snap.checkpointAvailable).toBe(true);

    const retryOnce = () => {
      let cpData = '';
      // Replay the failed run's inputs on the harsh balance up to the failure.
      const harshSim = createSim({ level: LEVEL_4, balance: harsh });
      for (const acts of failed.actionLog) {
        const sn = harshSim.step(acts);
        if (!cpData && sn.checkpointAvailable) cpData = harshSim.checkpoint().data;
      }
      expect(harshSim.snapshot().phase).toBe('failed');
      const snap = harshSim.step([{ type: 'RETRY_FROM_CHECKPOINT' }]);
      expect(snap.phase).toBe('playing');
      expect(snap.weather.stage).toBe('forecast');
      expect(harshSim.checkpoint().data).toBe(cpData); // byte-identical pre-finale state
      expect(snap.failure).toBeNull();
      expect(snap.events.some((e) => e.type === 'CheckpointRestored')).toBe(true);
      // Hazard state survives the restore: the worn ice is still worn.
      expect(snap.hazards?.ice.some((i) => i.stage !== 'intact')).toBe(true);
      const bot = new Level4Autoplay(LEVEL_4, L4_FINALE_PLAN);
      let s = snap;
      const states: string[] = [];
      for (let t = 0; t < 4000 && s.phase !== 'won' && s.phase !== 'failed'; t++) {
        s = harshSim.step(bot.act(s));
        if (t % 50 === 0) states.push(harshSim.stateHash());
      }
      return { states, hash: harshSim.stateHash(), phase: s.phase };
    };
    const one = retryOnce();
    const two = retryOnce();
    expect(one.states).toEqual(two.states);
    expect(one.hash).toBe(two.hash);
    expect(one.phase).toBe(two.phase);
  });
});
