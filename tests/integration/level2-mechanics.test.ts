// Level 2 sim additions: bridge opensTiles, meals objective and the Cook role.
import { describe, expect, it } from 'vitest';
import type { LevelData } from '../../src/contracts';
import { DEFAULT_BALANCE } from '../../src/content/balance';
import { LEVEL_1 } from '../../src/data/level1';
import { LEVEL_2 } from '../../src/data/level2';
import { createSim } from '../../src/sim';
import { Level2Bot } from './level2-bot';

describe('Level 2 mechanics', () => {
  it('blocks the bridge tiles until pad-bridge is built', () => {
    // Open water: the player is blocked by the 'x' debris tiles at the bridge.
    const sim = createSim({ level: { ...LEVEL_2, playerSpawn: { x: 11.5, y: 12.5 } }, balance: DEFAULT_BALANCE });
    for (let i = 0; i < 200; i++) sim.step([{ type: 'MOVE', x: 0, y: -1 }]);
    expect(sim.snapshot().player.position.y).toBeGreaterThan(11.9);
  });

  it('opens the bridge tiles once built (player crosses to the north bank)', () => {
    const level: LevelData = { ...LEVEL_2, playerSpawn: { x: 11.5, y: 12.5 }, pads: LEVEL_2.pads.map((p) => (p.id === 'pad-bridge' ? { ...p, cost: {}, requires: [] } : p)) };
    const sim = createSim({ level, balance: DEFAULT_BALANCE });
    // Stand beside the pad to build it for free, then walk north.
    const bot = new Level2Bot(level, [{ kind: 'build', padId: 'pad-bridge' }]);
    let snap = sim.snapshot();
    for (let t = 0; t < 400 && bot.i === 0; t++) snap = sim.step(bot.act(snap));
    expect(snap.camp.pads.find((p) => p.id === 'pad-bridge')?.state).toBe('built');
    for (let i = 0; i < 160; i++) snap = sim.step([{ type: 'MOVE', x: 0, y: -1 }]);
    expect(snap.player.position.y).toBeLessThan(10);
  });

  it('Level 1 state has no openedTiles field (checkpoint format unchanged)', () => {
    const sim = createSim({ level: LEVEL_1, balance: DEFAULT_BALANCE });
    sim.step([]);
    expect(sim.checkpoint().data).not.toContain('openedTiles');
  });

  it('a Cook turns stored food into meals only with a kitchen', () => {
    const level: LevelData = {
      ...LEVEL_2,
      // Free kitchen, one early survivor in camp, camp stocked via the first pad costs.
      pads: LEVEL_2.pads.map((p) => (p.id === 'pad-kitchen-1' || p.id === 'pad-furnace-1' ? { ...p, cost: {} } : p)),
      entities: LEVEL_2.entities.map((e) => (e.kind === 'survivor' && e.id === 'survivor-ines' ? { ...e, x: 8.5, y: 20.5 } : e)),
    };
    const sim = createSim({ level, balance: DEFAULT_BALANCE });
    const bot = new Level2Bot(level, [
      { kind: 'build', padId: 'pad-furnace-1' },
      { kind: 'rescue', id: 'survivor-ines' },
      { kind: 'assign', id: 'survivor-ines', role: 'cook' },
      { kind: 'hold' },
    ]);
    let snap = sim.snapshot();
    for (let t = 0; t < 1500; t++) snap = sim.step(bot.act(snap));
    expect(snap.survivors.find((s) => s.id === 'survivor-ines')?.role).toBe('cook');
    expect(snap.camp.meals).toBe(0); // no kitchen, no food
    expect(snap.camp.buildings.kitchen).toBe(0);
  });
});
