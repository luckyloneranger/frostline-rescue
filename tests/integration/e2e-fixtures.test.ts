// Headless check of the Playwright fixtures (tests/e2e/helpers/runs.ts): each injected state must do
// in the sim what the browser specs expect, so an e2e failure points at the shell, not the fixture.
import { describe, expect, it } from 'vitest';
import { DEFAULT_BALANCE } from '../../src/content/balance';
import { getLevel } from '../../src/content/levels';
import { createSim } from '../../src/sim';
import { LEVEL_IDS, failingState, justBeforeCheckpoint, level1WorkerAtCamp, level2KitchenAtCamp, scriptedRun } from '../e2e/helpers/runs';

const simFor = (id: string) => createSim({ level: getLevel(id)!, balance: DEFAULT_BALANCE });

describe('e2e fixtures', () => {
  for (const id of LEVEL_IDS) {
    it(`${id}: won state restores as won; failing state fails and retries to the pre-finale checkpoint`, () => {
      const run = scriptedRun(id);
      const won = simFor(id);
      won.restore(run.won);
      expect(won.step().phase).toBe('won');

      const { current, retry } = failingState(id);
      const sim = simFor(id);
      sim.restore(current, retry);
      let snap = sim.snapshot();
      for (let i = 0; i < 10 && snap.phase !== 'failed'; i++) snap = sim.step();
      expect(snap.phase).toBe('failed');
      expect(snap.failure?.reason).toBe('furnace-out');
      snap = sim.step([{ type: 'RETRY_FROM_CHECKPOINT' }]);
      expect(snap.failure).toBeNull();
      expect(sim.checkpoint().data).toBe(retry.data);
    });

    it(`${id}: the rewound forecast state creates its own retry checkpoint`, () => {
      const sim = simFor(id);
      sim.restore(justBeforeCheckpoint(id));
      let created = false;
      for (let i = 0; i < 10 && !created; i++) created = sim.step().events.some((e) => e.type === 'CheckpointCreated');
      expect(created).toBe(true);
      expect(sim.snapshot().checkpointAvailable).toBe(true);
    });
  }

  it('level 1 worker fixture: assigning a Stoker moves stored coal into the furnace', () => {
    const sim = simFor('level-1');
    sim.restore(level1WorkerAtCamp());
    sim.step([{ type: 'ASSIGN_WORKER', survivorId: 'survivor-mara', role: 'stoker' }]);
    const coal = sim.snapshot().camp.storage.coal ?? 0;
    for (let i = 0; i < 60; i++) sim.step();
    expect(sim.snapshot().camp.storage.coal ?? 0).toBeLessThan(coal);
  });

  it('level 2 kitchen fixture: assigning a Cook prepares a meal', () => {
    const sim = simFor('level-2');
    sim.restore(level2KitchenAtCamp());
    sim.step([{ type: 'ASSIGN_WORKER', survivorId: 'survivor-ines', role: 'cook' }]);
    for (let i = 0; i < 100; i++) sim.step();
    expect(sim.snapshot().camp.meals).toBe(1);
  });
});
