// Whole levels played by the scripted players: nobody is ever inside a building, a tent or a rock.
import { expect, it, vi } from 'vitest';
import type { LevelData, SimSnapshot, Vec2 } from '../../src/contracts';
import { DEFAULT_BALANCE } from '../../src/content/balance';
import { LEVELS } from '../../src/content/levels';
import { createSim } from '../../src/sim';
import { hashString } from '../../src/sim/serialization';
import { clearance, FOLK_RADIUS, solidsSeen, WOLF_RADIUS } from '../../src/sim/footprints';
import { Autoplay } from './autoplay';
import { Level2Bot } from './level2-bot';
import { Level3Autoplay } from './level3-autoplay';
import { Level4Autoplay } from './level4-autoplay';
import { TrekBot } from './trek-bot';

vi.setConfig({ testTimeout: 60_000 });
const botFor = (l: LevelData): { act(s: SimSnapshot): ReturnType<TrekBot['act']> } =>
  l.id === 'level-1' ? new Autoplay(l) : l.id === 'level-2' ? new Level2Bot(l) : l.id === 'level-3' ? new Level3Autoplay(l) : l.id === 'level-4' ? new Level4Autoplay(l) : new TrekBot(l);

it.each(LEVELS.map((l) => [l.id, l] as const))('%s', (_id, level) => {
  const sim = createSim({ level, balance: DEFAULT_BALANCE });
  const bot = botFor(level);
  const free = new Map<string, number>();
  const inside: string[] = [];
  /** Clear of everything, or on the way out of something that has just gone up. */
  const check = (s: SimSnapshot, id: string, p: Vec2, r: number): void => {
    const now = clearance(solidsSeen(s, level), p);
    if (now < r - 0.01 && now < (free.get(id) ?? -9) + 0.02 && (free.get(id) ?? -9) > -9) inside.push(`${s.tick} ${id} ${now.toFixed(2)}`);
    free.set(id, now);
  };
  let s = sim.snapshot();
  let solids = solidsSeen(s, level);
  for (let t = 0; t < 20 * 900 && s.phase !== 'won' && s.phase !== 'failed'; t++) {
    s = sim.step(bot.act(s));
    const now = solidsSeen(s, level);
    if (now !== solids) free.clear();
    solids = now;
    const tile = level.collision[Math.floor(s.player.position.y)]?.[Math.floor(s.player.position.x)];
    expect(tile === '.' || tile === 'x').toBe(true);
    check(s, 'player', s.player.position, DEFAULT_BALANCE.player.collisionRadius);
    const riding = s.finale?.active && s.finale.kind === 'sled';
    if (!riding) for (const v of s.survivors) if (v.status === 'following' || v.status === 'resting' || v.status === 'worker') check(s, v.id, v.position, FOLK_RADIUS);
    for (const w of s.wolves ?? []) if (w.mode !== 'caught') check(s, w.id, w.position, WOLF_RADIUS);
  }
  expect(s.phase).toBe('won');
  expect(inside.slice(0, 5)).toEqual([]);
});

/** The escape can start anywhere in camp: holding "up" must always bring the sled out, never wedge it. */
it.each([6, 8, 12])('level %i: the escape sled gets out of camp from any side', (n) => {
  const level = LEVELS[n - 1]!;
  const sim = createSim({ level, balance: DEFAULT_BALANCE });
  const bot = new TrekBot(level);
  let s = sim.snapshot();
  for (let i = 0; i < 9000 && !s.checkpointAvailable; i++) s = sim.step(bot.act(s));
  const cp = sim.checkpoint();
  const ticks: number[] = [];
  for (const [x, y] of [[0, 1.4], [0.1, 1.4], [0, 3], [-1.5, 0], [1.5, 0], [1.6, 1.6], [-1.6, 2], [-2.5, 2.5]] as const) {
    const raw = JSON.parse(cp.data);
    raw.player.pos = { x: level.camp.x + x, y: level.camp.y + y };
    const data = JSON.stringify(raw);
    sim.restore({ ...cp, data, hash: hashString(data) });
    let t = 0;
    do s = sim.step([{ type: 'MOVE', x: 0, y: -1 }]);
    while (++t < 200 && s.player.position.y > level.camp.y - 4);
    ticks.push(t);
  }
  expect(Math.max(...ticks)).toBeLessThan(60);
});
