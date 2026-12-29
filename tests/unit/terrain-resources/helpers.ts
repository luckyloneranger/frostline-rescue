import { LEVEL_SCHEMA_VERSION, SIM_TICK_MS, type DomainEvent, type GameAction, type LevelData } from '../../../src/contracts';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import type { EventPayload, SimSystem, SystemContext } from '../../../src/sim/context';
import { bindRng } from '../../../src/sim/rng';
import { createInitialState, type GameState } from '../../../src/sim/state';

export const BAL = DEFAULT_BALANCE;
export const DT = SIM_TICK_MS / 1000;

export function makeLevel(overrides: Partial<LevelData> = {}): LevelData {
  const W = overrides.width ?? 10;
  const H = overrides.height ?? 10;
  return {
    schemaVersion: LEVEL_SCHEMA_VERSION,
    id: 'tr-test',
    nameKey: 'tr.name',
    width: W,
    height: H,
    collision: Array.from({ length: H }, () => '.'.repeat(W)),
    snow: Array.from({ length: H }, () => '0'.repeat(W)),
    playerSpawn: { x: 5.5, y: 5.5 },
    camp: { x: 100, y: 100 },
    entities: [],
    pads: [],
    objectives: [],
    completionObjectives: [],
    weather: { forecastAfterObjectives: [], forecastSec: 5, blizzardSec: 30, severity: 'mild', driftTiles: [] },
    tutorials: [],
    cameraBounds: { x: 0, y: 0, width: W, height: H },
    rngSeed: 7,
    ...overrides,
  };
}

export interface Harness {
  state: GameState;
  level: LevelData;
  events: DomainEvent[];
  run(systems: readonly SimSystem[], ticks?: number, actions?: readonly GameAction[]): void;
}

export function harness(level: LevelData): Harness {
  const state = createInitialState(level, BAL.player.startCapacity, BAL.player.conditionMax);
  const events: DomainEvent[] = [];
  const h: Harness = {
    state,
    level,
    events,
    run(systems, ticks = 1, actions = []) {
      for (let i = 0; i < ticks; i++) {
        h.state.tick += 1;
        const ctx: SystemContext = {
          level,
          balance: BAL,
          rng: bindRng(h.state),
          dt: DT,
          actions,
          emit: (e: EventPayload) => events.push({ ...e, tick: h.state.tick } as DomainEvent),
          requestCheckpoint: () => {},
        };
        for (const s of systems) s(h.state, ctx);
      }
    },
  };
  return h;
}

export function setIntent(state: GameState, x: number, y: number): void {
  state.player.intent = { x, y };
  const m = Math.hypot(x, y);
  if (m > 0) state.player.facing = { x: x / m, y: y / m };
}
