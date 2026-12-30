// Endings other than the storm: each level that has one is won by a scripted player at full speed, at a
// slower pace and from the worst checkpoint a player can bring into it, and lost by doing nothing.
import { describe, expect, it, vi } from 'vitest';
import type { FailureReason, FinaleKind, GameAction, LevelData, SimSnapshot } from '../../src/contracts';
import { DEFAULT_BALANCE } from '../../src/content/balance';
import { LEVELS } from '../../src/content/levels';
import { LEVEL_3_STRINGS } from '../../src/content/level3';
import { LEVEL_4_STRINGS } from '../../src/content/level4';
import { TREK_STRINGS } from '../../src/data/trek';
import { STRINGS_EN } from '../../src/ui/strings';
import { validateLevel } from '../../src/content/validate-level';
import { buildDailyLevel, DAILY_POOL } from '../../src/daily';
import { createSim, withStorm } from '../../src/sim';
import { hashString } from '../../src/sim/serialization';
import { Level2Bot } from './level2-bot';
import { Level4Autoplay } from './level4-autoplay';
import { TrekBot } from './trek-bot';

type Mode = 'fast' | 'slow' | 'idle' | 'worst';
// Whole levels are played here, which takes seconds on a busy machine.
vi.setConfig({ testTimeout: 30_000 });
const WITH = LEVELS.filter((l) => l.finale);
const LOST: Record<FinaleKind, FailureReason> = { wolves: 'pack-won', rescue: 'left-behind', sled: 'swept' };

function botFor(level: LevelData): { act(s: SimSnapshot): GameAction[]; restEvery?: number; restFor?: number } {
  return level.id === 'level-2' ? new Level2Bot(level) : level.id === 'level-4' ? new Level4Autoplay(level) : new TrekBot(level);
}

function play(level: LevelData, mode: Mode): { snap: SimSnapshot; seen: string[]; hash: string } {
  const sim = createSim({ level, balance: DEFAULT_BALANCE });
  let bot = botFor(level);
  if (mode === 'slow') Object.assign(bot, { restEvery: 80, restFor: 35 });
  const seen: string[] = [];
  let snap = sim.snapshot();
  let swapped = false;
  for (let t = 0; t < 20 * 900 && snap.phase !== 'won' && snap.phase !== 'failed'; t++) {
    if (mode === 'worst' && snap.checkpointAvailable && !swapped) {
      // Every bit of snow back, an empty furnace and no coal.
      swapped = true;
      const cp = sim.checkpoint();
      const raw = JSON.parse(cp.data);
      const snow = level.snow.join('').split('').map((d, i) => (level.collision[Math.floor(i / level.width)]?.[i % level.width] === '.' ? d : '0'));
      raw.snow = { __u8: snow.join('') };
      raw.camp.fuel = 0;
      raw.camp.storage.coal = 0;
      const data = JSON.stringify(raw);
      sim.restore({ ...cp, data, hash: hashString(data) });
      snap = sim.snapshot();
      bot = new TrekBot(level);
    }
    snap = sim.step(mode === 'idle' && snap.finale?.active ? [] : bot.act(snap));
    for (const e of snap.events) seen.push(e.type);
  }
  return { snap, seen, hash: sim.stateHash() };
}

it('nine levels end in something other than the storm, three of each', () => {
  expect(WITH.map((l) => `${l.id.replace('level-', '')} ${l.finale!.kind}`)).toEqual(['2 wolves', '4 rescue', '5 wolves', '6 sled', '7 rescue', '8 sled', '11 rescue', '12 sled', '13 wolves']);
});

describe.each(WITH.map((l) => [l.id, l] as const))('%s', (_id, level) => {
  const kind = level.finale!.kind;
  it('is valid and won at full speed, the same way every time', () => {
    expect(validateLevel(level, { strings: { ...STRINGS_EN, ...LEVEL_3_STRINGS, ...LEVEL_4_STRINGS, ...TREK_STRINGS } })).toEqual([]);
    const a = play(level, 'fast');
    expect(a.snap.phase).toBe('won');
    expect(a.seen).toEqual(expect.arrayContaining(['FinaleStarted', 'FinaleWon', 'LevelCompleted']));
    expect(a.seen).not.toContain('BlizzardStarted');
    expect(a.snap.finale).toMatchObject({ kind, active: false });
    expect(a.snap.finale!.done).toBe(a.snap.finale!.total);
    expect(play(level, 'fast').hash).toBe(a.hash);
  });
  it('is won at a slower pace and from the worst checkpoint', () => {
    expect(play(level, 'slow').snap.phase).toBe('won');
    expect(play(level, 'worst').snap.phase).toBe('won');
  });
  it('is lost by doing nothing, with its own reason, and can be retried', () => {
    const { snap } = play(level, 'idle');
    expect(snap.failure?.reason).toBe(LOST[kind]);
    expect(snap.checkpointAvailable).toBe(true);
  });
  it('can be saved and resumed halfway through', () => {
    const sim = createSim({ level, balance: DEFAULT_BALANCE });
    const bot = botFor(level);
    let snap = sim.snapshot();
    while (!snap.finale?.active) snap = sim.step(bot.act(snap));
    for (let i = 0; i < 80; i++) snap = sim.step(bot.act(snap));
    const twin = createSim({ level, balance: DEFAULT_BALANCE });
    twin.restore(sim.checkpoint());
    for (let i = 0; i < 100; i++) {
      const acts = bot.act(snap);
      snap = sim.step(acts);
      twin.step(acts);
    }
    expect(twin.stateHash()).toBe(sim.stateHash());
  });
  it('without its ending is the plain storm level again', () => {
    const plain = withStorm(level);
    expect(plain.finale).toBeUndefined();
    expect(createSim({ level: plain, balance: DEFAULT_BALANCE }).snapshot().finale).toBeUndefined();
  });
});

it('the sled waits at the fire: the avalanche does not start while the player is away', () => {
  const level = LEVELS.find((l) => l.id === 'level-6')!;
  const sim = createSim({ level, balance: DEFAULT_BALANCE });
  const bot = botFor(level);
  let snap = sim.snapshot();
  while (snap.weather.stage !== 'forecast') snap = sim.step(bot.act(snap));
  // Out at the far end of the valley when the countdown ends.
  const cp = sim.checkpoint();
  const raw = JSON.parse(cp.data);
  raw.player.pos = { ...(level.finale as { exit: { x: number; y: number } }).exit };
  let data = JSON.stringify(raw);
  sim.restore({ ...cp, data, hash: hashString(data) });
  for (let i = 0; i < 20 * 40; i++) snap = sim.step([]);
  expect(snap.finale).toMatchObject({ active: false, waiting: true });
  // Back at the fire it leaves at once.
  const away = sim.checkpoint();
  const back = JSON.parse(away.data);
  back.player.pos = { x: level.camp.x, y: level.camp.y + 1.5 };
  data = JSON.stringify(back);
  sim.restore({ ...away, data, hash: hashString(data) });
  for (let i = 0; i < 5; i++) snap = sim.step([]);
  expect(snap.finale).toMatchObject({ active: true, waiting: false });
});

it('daily challenges always end in the storm they change', () => {
  for (const c of DAILY_POOL) expect(buildDailyLevel(c, 1)?.finale, c.id).toBeUndefined();
});
