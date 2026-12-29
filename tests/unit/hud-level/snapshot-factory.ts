// Test helper: builds a valid SimSnapshot with overrides (no sim dependency).
import type { SimSnapshot } from '../../../src/contracts';

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? (T[K] extends readonly unknown[] ? T[K] : DeepPartial<T[K]>) : T[K] };

export function makeSnapshot(over: DeepPartial<SimSnapshot> = {}): SimSnapshot {
  const base: SimSnapshot = {
    schemaVersion: 1,
    levelId: 'level-1',
    tick: 0,
    timeSec: 0,
    phase: 'playing',
    width: 2,
    height: 2,
    snow: [0, 0, 0, 0],
    player: {
      position: { x: 1, y: 1 },
      facing: { x: 0, y: -1 },
      moving: false,
      condition: 100,
      collapsed: false,
      inventory: {},
      carried: 0,
      capacity: 8,
      shovelLevel: 1,
    },
    survivors: [],
    resources: [],
    clues: [],
    camp: {
      position: { x: 1, y: 1 },
      storage: {},
      buildings: { furnace: 0, shelter: 0, workshop: 0, kitchen: 0, signalTower: 0 },
      fuel: 0,
      maxFuel: 0,
      innerRadius: 1.5,
      outerRadius: 2.5,
      meals: 0,
      pads: [],
    },
    weather: { stage: 'calm', severity: 'mild', countdownSec: null, blizzardRemainingSec: null },
    objectives: [],
    tutorial: { activePromptIds: [], completedPromptIds: [] },
    failure: null,
    checkpointAvailable: false,
    events: [],
  };
  return {
    ...base,
    ...over,
    player: { ...base.player, ...(over.player ?? {}) },
    camp: {
      ...base.camp,
      ...(over.camp ?? {}),
      buildings: { ...base.camp.buildings, ...(over.camp?.buildings ?? {}) },
    },
    weather: { ...base.weather, ...(over.weather ?? {}) },
    tutorial: { ...base.tutorial, ...(over.tutorial ?? {}) },
  } as SimSnapshot;
}
