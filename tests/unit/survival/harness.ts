// Test harness for sim-survival: builds a GameState from a small level and runs survival systems
// directly with a recording SystemContext. Independent of other modules' (possibly stub) systems.
import { LEVEL_SCHEMA_VERSION, type GameAction, type LevelData } from '../../../src/contracts';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import type { EventPayload, SimSystem, SystemContext } from '../../../src/sim/context';
import { bindRng } from '../../../src/sim/rng';
import { createInitialState, type GameState } from '../../../src/sim/state';

export const BALANCE = DEFAULT_BALANCE;
export const DT = 0.05;

/** 12x12 open map, camp at (6,10), one survivor at (6.5,3.5); row 6 has a wall with a gap at x=1. */
export function makeLevel(overrides: Partial<LevelData> = {}): LevelData {
  const W = 12;
  const H = 12;
  const collision = Array.from({ length: H }, () => '.'.repeat(W));
  const snow = Array.from({ length: H }, () => '0'.repeat(W));
  return {
    schemaVersion: LEVEL_SCHEMA_VERSION,
    id: 'survival-test',
    nameKey: 'test',
    width: W,
    height: H,
    collision,
    snow,
    playerSpawn: { x: 6.5, y: 9.5 },
    camp: { x: 6.5, y: 10.5 },
    entities: [{ kind: 'survivor', id: 's1', x: 6.5, y: 3.5, condition: 40, mandatory: true }],
    pads: [],
    objectives: [{ id: 'obj-a', type: 'building', building: 'furnace', level: 1, prerequisites: [], labelKey: 'a' }],
    completionObjectives: ['obj-a'],
    weather: { forecastAfterObjectives: ['obj-a'], forecastSec: 2, blizzardSec: 30, severity: 'mild', driftTiles: [] },
    tutorials: [],
    cameraBounds: { x: 0, y: 0, width: W, height: H },
    rngSeed: 7,
    ...overrides,
  };
}

export interface Harness {
  state: GameState;
  level: LevelData;
  events: EventPayload[];
  checkpoints: number[];
  run(system: SimSystem, actions?: GameAction[]): void;
  runTicks(systems: readonly SimSystem[], n: number): void;
}

export function makeHarness(level: LevelData = makeLevel()): Harness {
  const state = createInitialState(level, BALANCE.player.startCapacity, BALANCE.player.conditionMax);
  const events: EventPayload[] = [];
  const checkpoints: number[] = [];
  const ctxFor = (actions: GameAction[]): SystemContext => ({
    level,
    balance: BALANCE,
    rng: bindRng(state),
    dt: DT,
    actions,
    emit: (e) => events.push(e),
    requestCheckpoint: () => checkpoints.push(state.tick),
  });
  const h: Harness = {
    state,
    level,
    events,
    checkpoints,
    run(system, actions = []) {
      system(state, ctxFor(actions));
    },
    runTicks(systems, n) {
      for (let i = 0; i < n; i++) {
        state.tick += 1;
        const ctx = ctxFor([]);
        for (const s of systems) s(state, ctx);
      }
    },
  };
  return h;
}

export const count = (events: EventPayload[], type: EventPayload['type']): number => events.filter((e) => e.type === type).length;
