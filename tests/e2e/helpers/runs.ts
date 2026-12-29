// Node-side helpers for Playwright specs. They run the same deterministic sim and scripted bots the
// integration tests use, so browser tests can jump to a real won, pre-finale or failing state
// without minutes of real-time play. Checkpoints are then injected through the page's
// `window.__frostline` test hook. Nothing here touches the network.
import type { Checkpoint, GameAction, LevelData, SimSnapshot } from '../../../src/contracts';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { getLevel } from '../../../src/content/levels';
import { createSim } from '../../../src/sim';
import { hashString } from '../../../src/sim/serialization';
import { Autoplay } from '../../integration/autoplay';
import { Level2Bot } from '../../integration/level2-bot';
import { Level3Autoplay } from '../../integration/level3-autoplay';

export const LEVEL_IDS = ['level-1', 'level-2', 'level-3'] as const;
export type LevelId = (typeof LEVEL_IDS)[number];

interface Bot {
  act(snap: SimSnapshot): GameAction[];
}

function botFor(level: LevelData): Bot {
  if (level.id === 'level-1') return new Autoplay(level);
  if (level.id === 'level-2') return new Level2Bot(level);
  return new Level3Autoplay(level);
}

export interface ScriptedRun {
  /** State right after the level was won. */
  readonly won: Checkpoint;
  /** Pre-finale retry checkpoint the sim stored before the blizzard. */
  readonly retry: Checkpoint;
}

const cache = new Map<string, ScriptedRun>();

/** Play a level to a win with its scripted bot (deterministic, cached per worker). */
export function scriptedRun(levelId: LevelId): ScriptedRun {
  const hit = cache.get(levelId);
  if (hit) return hit;
  const level = getLevel(levelId);
  if (!level) throw new Error(`unknown level ${levelId}`);
  const sim = createSim({ level, balance: DEFAULT_BALANCE });
  const bot = botFor(level);
  let snap = sim.snapshot();
  let retry: Checkpoint | null = null;
  for (let t = 0; t < 20 * 60 * 20 && snap.phase !== 'won'; t++) {
    snap = sim.step(bot.act(snap));
    if (!retry && snap.checkpointAvailable) retry = sim.checkpoint();
    if (snap.phase === 'failed') throw new Error(`${levelId} bot failed: ${snap.failure?.reason}`);
  }
  if (snap.phase !== 'won' || !retry) throw new Error(`${levelId} bot did not win`);
  const run = { won: sim.checkpoint(), retry };
  cache.set(levelId, run);
  return run;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;

/** Rewrite a checkpoint's state JSON and re-seal its hash. */
export function mutate(cp: Checkpoint, fn: (s: Raw) => void): Checkpoint {
  const raw = JSON.parse(cp.data) as Raw;
  fn(raw);
  const data = JSON.stringify(raw);
  return { ...cp, data, hash: hashString(data) };
}

/**
 * The pre-finale state rewound to a few forecast ticks before the checkpoint, so the running game
 * creates (and the session records and persists) the retry checkpoint itself.
 */
export function justBeforeCheckpoint(levelId: LevelId): Checkpoint {
  return mutate(scriptedRun(levelId).retry, (s) => {
    s.weather = { stage: 'forecast', ticksRemaining: 4 };
  });
}

/** From the pre-finale checkpoint: mid-blizzard, furnace empty, no coal, grace almost over. Fails within a few ticks. */
export function failingState(levelId: LevelId): { current: Checkpoint; retry: Checkpoint } {
  const { retry } = scriptedRun(levelId);
  const level = getLevel(levelId)!;
  const graceTicks = Math.round((DEFAULT_BALANCE.furnace.outGraceSec * 1000) / 50);
  const current = mutate(retry, (s) => {
    s.phase = 'blizzard';
    s.resumePhase = 'blizzard';
    s.weather = { stage: 'blizzard', ticksRemaining: Math.round((level.weather.blizzardSec * 1000) / 50) };
    s.camp.fuel = 0;
    s.camp.storage.coal = 0;
    s.player.inventory = {};
    s.camp.fuelOutTicks = graceTicks - 2;
  });
  return { current, retry };
}

/** Level 1 at the start: Mara recovered as an unassigned worker at camp, player in camp, coal stored. */
export function level1WorkerAtCamp(): Checkpoint {
  const level = getLevel('level-1')!;
  const sim = createSim({ level, balance: DEFAULT_BALANCE });
  return mutate(sim.checkpoint(), (s) => {
    s.camp.buildings.furnace = 1;
    for (const p of s.camp.pads) if (p.id === 'pad-furnace-1') p.built = true;
    s.camp.fuel = 3; // above the auto-refuel ratio, so only the Stoker moves coal
    s.camp.storage = { coal: 4 };
    s.player.pos = { x: level.camp.x, y: level.camp.y + 1 };
    const mara = s.survivors.find((x: Raw) => x.id === 'survivor-mara');
    mara.status = 'worker';
    mara.role = null;
    mara.pos = { x: level.camp.x + 0.6, y: level.camp.y - 0.6 };
    mara.condition = 100;
  });
}

/** Level 2: kitchen built, two food stored, Ines recovered as an unassigned worker, player in camp. */
export function level2KitchenAtCamp(): Checkpoint {
  const level = getLevel('level-2')!;
  const sim = createSim({ level, balance: DEFAULT_BALANCE });
  return mutate(sim.checkpoint(), (s) => {
    s.camp.buildings.furnace = 1;
    s.camp.buildings.kitchen = 1;
    for (const p of s.camp.pads) if (p.id === 'pad-furnace-1' || p.id === 'pad-kitchen-1') p.built = true;
    s.camp.fuel = 5;
    s.camp.storage = { food: 2 };
    s.player.pos = { x: level.camp.x, y: level.camp.y + 1 };
    const ines = s.survivors.find((x: Raw) => x.id === 'survivor-ines');
    ines.status = 'worker';
    ines.role = null;
    ines.pos = { x: level.camp.x + 0.6, y: level.camp.y - 0.6 };
    ines.condition = 100;
  });
}
