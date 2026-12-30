import { describe, expect, it } from 'vitest';
import type { DomainEvent, LevelData, SimSnapshot } from '../../src/contracts';
import { DEFAULT_BALANCE } from '../../src/content/balance';
import { LEVEL_1 } from '../../src/content/level1';
import { LEVEL_2 } from '../../src/content/level2';
import { createSim } from '../../src/sim';
import { stepTutorial } from '../../src/sim/tutorial';
import { createInitialState } from '../../src/sim/state';
import { Autoplay } from '../integration/autoplay';

const ev = (type: string): DomainEvent => ({ type, tick: 1 }) as unknown as DomainEvent;

describe('on-screen hints', () => {
  it('Level 1 opens with the rope hint and drops it after the first loop', () => {
    const sim = createSim({ level: LEVEL_1, balance: DEFAULT_BALANCE });
    const bot = new Autoplay(LEVEL_1);
    let snap: SimSnapshot = sim.step();
    expect(snap.tutorial.activePromptIds).toContain('tut-move');
    const shown = new Set<string>();
    for (let t = 0; t < 20 * 400 && snap.phase !== 'won'; t++) {
      snap = sim.step(bot.act(snap));
      if (snap.events.some((e) => e.type === 'SnowRoped')) expect(snap.tutorial.activePromptIds).not.toContain('tut-move');
      for (const e of snap.events) if (e.type === 'TutorialPromptShown') shown.add(e.promptId);
    }
    expect(snap.phase).toBe('won');
    for (const id of ['tut-collect', 'tut-deposit', 'tut-build', 'tut-rescue', 'tut-stoker']) expect(shown).toContain(id);
  });

  it('waits for what the hint is about: the cook hint needs a kitchen', () => {
    const state = createInitialState(LEVEL_2 as LevelData, 8, 100);
    const run = (type: string): void => stepTutorial(state, LEVEL_2, [ev(type)], () => undefined);
    state.camp.pads.find((p) => p.id === 'pad-furnace-1')!.built = true;
    run('BuildingCompleted');
    expect(state.tutorial.active).not.toContain('tut2-cook');
    state.camp.pads.find((p) => p.id === 'pad-kitchen-1')!.built = true;
    run('BuildingCompleted');
    expect(state.tutorial.active).toContain('tut2-cook');
    run('WorkerAssigned');
    expect(state.tutorial.completed).toContain('tut2-cook');
    run('BuildingCompleted');
    expect(state.tutorial.active).not.toContain('tut2-cook');
  });
});

describe('recovery', () => {
  it('takes the tuned time in the whole simulation, not half of it', () => {
    const sim = createSim({ level: LEVEL_1, balance: DEFAULT_BALANCE });
    const bot = new Autoplay(LEVEL_1);
    let snap: SimSnapshot = sim.snapshot();
    let home = -1;
    let id = '';
    for (let t = 0; t < 20 * 400; t++) {
      snap = sim.step(bot.act(snap));
      const r = snap.events.find((e) => e.type === 'SurvivorRescued');
      if (r?.type === 'SurvivorRescued' && home < 0) { home = snap.tick; id = r.survivorId; }
      if (home >= 0 && snap.survivors.find((s) => s.id === id)?.status === 'worker') break;
    }
    expect(home).toBeGreaterThan(0);
    expect((snap.tick - home) / 20).toBeCloseTo(DEFAULT_BALANCE.rescue.recoverySec, 1);
    expect(snap.survivors.find((s) => s.id === id)?.condition).toBe(100);
  });
});
