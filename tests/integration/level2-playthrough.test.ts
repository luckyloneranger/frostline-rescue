// Level 2 "Buried Road": scripted completion, determinism, and failure + checkpoint retry.
import { describe, expect, it } from 'vitest';
import type { BalanceConfig, GameAction, SimSnapshot } from '../../src/contracts';
import { DEFAULT_BALANCE } from '../../src/content/balance';
import { LEVEL_2 as FULL } from '../../src/data/level2';
import { createSim, withStorm } from '../../src/sim';
import { Level2Bot, type Step } from './level2-bot';

// The plain storm at the end; the wolf attack that replaces it is covered in finale.test.ts.
const LEVEL_2 = withStorm(FULL);
const MAX_TICKS = 20 * 60 * 25;
const HOLD_ONLY: Step[] = [{ kind: 'hold' }];

function run(balance: BalanceConfig = DEFAULT_BALANCE, opts: { sabotage?: boolean } = {}) {
  const sim = createSim({ level: LEVEL_2, balance });
  const bot = new Level2Bot(LEVEL_2);
  const types = new Set<string>();
  const actionLog: GameAction[][] = [];
  const hashes: string[] = [];
  let snap: SimSnapshot = sim.snapshot();
  let maxCapacity = 0;
  let bridgeBuiltTick = -1;
  let blizzardStart = -1;
  let blizzardEnd = -1;
  for (let t = 0; t < MAX_TICKS; t++) {
    if (opts.sabotage && snap.weather.stage === 'forecast') bot.sabotage = true;
    const acts = bot.act(snap);
    actionLog.push(acts);
    snap = sim.step(acts);
    if (t % 100 === 0) hashes.push(sim.stateHash());
    maxCapacity = Math.max(maxCapacity, snap.player.capacity);
    for (const e of snap.events) {
      types.add(e.type);
      if (e.type === 'BuildingCompleted' && e.padId === 'pad-bridge') bridgeBuiltTick = snap.tick;
      if (e.type === 'BlizzardStarted') blizzardStart = snap.tick;
      if (e.type === 'BlizzardEnded') blizzardEnd = snap.tick;
    }
    if (snap.phase === 'won' || snap.phase === 'failed') break;
  }
  return { sim, snap, types, actionLog, hashes, maxCapacity, bridgeBuiltTick, blizzardStart, blizzardEnd };
}

describe('Level 2 integrated playthrough', () => {
  it('a scripted player wins: three rescues, Workshop 2, bridge, five meals, 45 s blizzard', () => {
    const r = run();
    const { snap, types } = r;
    expect(snap.phase).toBe('won');
    for (const e of ['SurvivorRescued', 'BuildingCompleted', 'ForecastStarted', 'BlizzardStarted', 'SnowDrifted', 'BlizzardEnded', 'LevelCompleted', 'CheckpointCreated']) {
      expect(types.has(e), e).toBe(true);
    }
    expect(snap.survivors.every((s) => s.status === 'worker')).toBe(true);
    expect(snap.survivors.find((s) => s.id === 'survivor-tomas')?.role).toBe('cook');
    expect(snap.camp.pads.every((p) => p.state === 'built')).toBe(true);
    expect(snap.camp.buildings.workshop).toBe(2);
    expect(r.maxCapacity).toBe(12 + (r.snap.upgrades?.owned.includes('pack') ? 4 : 0)); // Workshop 2, plus the backpack upgrade if picked
    expect(snap.player.shovelLevel).toBe(3);
    expect(snap.camp.meals).toBeGreaterThanOrEqual(5);
    expect(snap.objectives.every((o) => o.complete)).toBe(true);
    // Blizzard lasts 45 s (900 ticks at 20 Hz).
    expect(r.blizzardEnd - r.blizzardStart).toBe(45 * 20);
    expect(r.bridgeBuiltTick).toBeGreaterThan(0);
  });

  it('the north-east survivor cannot be rescued before the bridge is repaired', () => {
    const sim = createSim({ level: LEVEL_2, balance: DEFAULT_BALANCE });
    // Walk the bot only until the bridge pad is built, then check Bruno's reveal state.
    const bot = new Level2Bot(LEVEL_2);
    let snap = sim.snapshot();
    let bridgeBuilt = false;
    for (let t = 0; t < MAX_TICKS && !bridgeBuilt; t++) {
      snap = sim.step(bot.act(snap));
      bridgeBuilt = snap.camp.pads.find((p) => p.id === 'pad-bridge')?.state === 'built';
      if (!bridgeBuilt) expect(snap.survivors.find((s) => s.id === 'survivor-bruno')!.status).toBe('hidden');
    }
    expect(bridgeBuilt).toBe(true);
  });

  it('is deterministic: identical action logs, hashes and replay end state', () => {
    const a = run();
    const b = run();
    expect(a.actionLog).toEqual(b.actionLog);
    expect(a.hashes).toEqual(b.hashes);
    expect(a.sim.stateHash()).toBe(b.sim.stateHash());
    expect(JSON.stringify(a.snap)).toBe(JSON.stringify(b.snap));
    const replay = createSim({ level: LEVEL_2, balance: DEFAULT_BALANCE });
    for (const acts of a.actionLog) replay.step(acts);
    expect(replay.stateHash()).toBe(a.sim.stateHash());
  });

  it('fails clearly (furnace out in the blizzard) and retries deterministically from the checkpoint', () => {
    const harsh: BalanceConfig = { ...DEFAULT_BALANCE, furnace: { ...DEFAULT_BALANCE.furnace, blizzardBurnMultiplier: 400 } };
    const failed = run(harsh, { sabotage: true });
    expect(failed.snap.phase).toBe('failed');
    expect(failed.snap.failure?.reason).toBe('furnace-out');
    expect(failed.snap.checkpointAvailable).toBe(true);

    const retryOnce = () => {
      const sim = createSim({ level: LEVEL_2, balance: harsh });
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
      // The bridge repair and meals survive the retry.
      expect(snap.camp.pads.find((p) => p.id === 'pad-bridge')?.state).toBe('built');
      expect(snap.camp.meals).toBeGreaterThanOrEqual(5);
      expect(JSON.parse(cpData).openedTiles).toEqual([10 * 16 + 11, 10 * 16 + 12, 11 * 16 + 11, 11 * 16 + 12]);
      const bot = new Level2Bot(LEVEL_2, HOLD_ONLY);
      let s = snap;
      const states: string[] = [];
      for (let t = 0; t < 3000 && s.phase !== 'won' && s.phase !== 'failed'; t++) {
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

  it('a checkpoint restores into a fresh sim with the bridge still walkable', () => {
    const sim = createSim({ level: LEVEL_2, balance: DEFAULT_BALANCE });
    const bot = new Level2Bot(LEVEL_2);
    let snap = sim.snapshot();
    while (snap.phase !== 'won' && snap.phase !== 'failed' && snap.tick < MAX_TICKS && !snap.checkpointAvailable) snap = sim.step(bot.act(snap));
    expect(snap.checkpointAvailable).toBe(true);
    const cp = sim.checkpoint();
    const fresh = createSim({ level: LEVEL_2, balance: DEFAULT_BALANCE });
    fresh.restore(cp);
    expect(fresh.checkpoint().data).toBe(cp.data);
    expect(fresh.stateHash()).toBe(sim.stateHash());
    // Both sims diverge identically for 400 ticks of walking across the bridge tiles.
    const walk: GameAction[] = [{ type: 'MOVE', x: 0, y: -1 }];
    for (let i = 0; i < 400; i++) {
      sim.step(walk);
      fresh.step(walk);
    }
    expect(fresh.stateHash()).toBe(sim.stateHash());
  });
});
