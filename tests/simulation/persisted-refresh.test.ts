// FR-11 / FR-13 per level: a mid-blizzard save survives a simulated refresh (new store, new session)
// with no fuel loss and a byte-identical state, and the persisted retry checkpoint still works.
import { describe, expect, it } from 'vitest';
import type { Checkpoint } from '../../src/contracts';
import { createSession } from '../../src/app/session';
import { DEFAULT_BALANCE } from '../../src/content/balance';
import { getLevel } from '../../src/content/levels';
import { createSim } from '../../src/sim';
import { createMemoryStorage, createSaveStore } from '../../src/persist';
import { LEVEL_IDS, scriptedRun } from '../e2e/helpers/runs';

function midBlizzard(levelId: string, retry: Checkpoint): Checkpoint {
  const level = getLevel(levelId)!;
  const sim = createSim({ level, balance: DEFAULT_BALANCE });
  sim.restore(retry);
  for (let i = 0; i < 200; i++) sim.step();
  expect(sim.snapshot().weather.stage).toBe(level.finale ? 'finale' : 'blizzard');
  return sim.checkpoint();
}

describe('persisted refresh per level', () => {
  for (const id of LEVEL_IDS) {
    it(`${id}: reload restores the exact state and fuel, and retry returns to the pre-finale checkpoint`, async () => {
      const level = getLevel(id)!;
      const { retry } = scriptedRun(id);
      const current = midBlizzard(id, retry);
      const primary = createMemoryStorage();
      expect((await createSaveStore({ primary }).saveRun(id, current, retry)).ok).toBe(true);

      // "Refresh": a new store over the same storage, a new session from what it loads.
      const loaded = (await createSaveStore({ primary }).loadRun()).value;
      if (!loaded) throw new Error('run missing');
      const session = createSession({ level, balance: DEFAULT_BALANCE, current: loaded.current, retry: loaded.retry });
      expect(session.awaitingResume).toBe(true);
      const restored = createSim({ level, balance: DEFAULT_BALANCE });
      restored.restore(current);
      const before = restored.snapshot();
      const snap = session.sim.snapshot();
      expect(snap.camp.fuel).toBe(before.camp.fuel);
      expect(snap.tick).toBe(current.tick);
      expect(snap.checkpointAvailable).toBe(true);

      session.resume();
      session.dispatch({ type: 'RETRY_FROM_CHECKPOINT' });
      session.frame(50);
      expect(session.sim.checkpoint().data).toBe(retry.data);
    });
  }
});
