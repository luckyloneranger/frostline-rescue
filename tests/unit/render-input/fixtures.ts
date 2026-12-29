// Mock SimSnapshot builder for renderer tests (no sim dependency).
import type { DomainEvent, PadSnapshot, SimSnapshot, SurvivorSnapshot } from '../../../src/contracts';

export interface SnapOverrides {
  tick?: number;
  player?: Partial<SimSnapshot['player']>;
  survivors?: SurvivorSnapshot[];
  resources?: SimSnapshot['resources'];
  pads?: PadSnapshot[];
  snow?: number[];
  events?: DomainEvent[];
  weather?: Partial<SimSnapshot['weather']>;
  camp?: Partial<SimSnapshot['camp']>;
}

export function mockSnapshot(o: SnapOverrides = {}): SimSnapshot {
  const width = 4;
  const height = 3;
  const tick = o.tick ?? 10;
  return {
    schemaVersion: 1,
    levelId: 'mock',
    tick,
    timeSec: tick * 0.05,
    phase: 'playing',
    width,
    height,
    snow: o.snow ?? [3, 3, 2, 2, 1, 1, 0, 0, 0, 0, 0, 0],
    player: {
      position: { x: 2, y: 2 },
      facing: { x: 1, y: 0 },
      moving: false,
      condition: 100,
      collapsed: false,
      inventory: {},
      carried: 0,
      capacity: 8,
      shovelLevel: 1,
      ...o.player,
    },
    survivors: o.survivors ?? [],
    resources: o.resources ?? [],
    clues: [],
    camp: {
      position: { x: 2, y: 2.5 },
      storage: {},
      buildings: { furnace: 1, shelter: 0, workshop: 0, kitchen: 0, signalTower: 0 },
      fuel: 50,
      maxFuel: 100,
      innerRadius: 2,
      outerRadius: 4,
      meals: 0,
      pads: o.pads ?? [],
      ...o.camp,
    },
    weather: { stage: 'calm', severity: 'mild', countdownSec: null, blizzardRemainingSec: null, ...o.weather },
    objectives: [],
    tutorial: { activePromptIds: [], completedPromptIds: [] },
    failure: null,
    checkpointAvailable: false,
    events: o.events ?? [],
  };
}

export const survivor = (id: string, status: SurvivorSnapshot['status'], x = 1, y = 1, progress = 0): SurvivorSnapshot => ({
  id,
  position: { x, y },
  status,
  condition: 50,
  role: status === 'worker' ? 'stoker' : null,
  progress,
});

export const pad = (id: string, state: PadSnapshot['state'], progress = 0): PadSnapshot => ({
  id,
  building: 'shelter',
  level: 1,
  position: { x: 3, y: 1 },
  cost: { wood: 6 },
  state,
  progress,
});
