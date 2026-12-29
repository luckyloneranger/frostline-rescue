import { LEVEL_SCHEMA_VERSION, type LevelData } from '../../src/contracts';

export const FIXTURE_LEVEL: LevelData = {
  schemaVersion: LEVEL_SCHEMA_VERSION,
  id: 'fixture',
  nameKey: 'fixture.name',
  width: 6,
  height: 4,
  collision: ['......', '..#...', '......', '......'],
  snow: ['333333', '322223', '211112', '000000'],
  playerSpawn: { x: 2.5, y: 3.5 },
  camp: { x: 3, y: 3 },
  entities: [
    { kind: 'resource', id: 'wood-1', x: 1, y: 1, resource: 'wood', amount: 4, mandatory: true },
    { kind: 'survivor', id: 'surv-1', x: 4, y: 0, condition: 40, mandatory: true },
    { kind: 'clue', id: 'sign-1', x: 0, y: 3, clue: 'signpost' },
  ],
  pads: [{ id: 'pad-furnace-1', building: 'furnace', level: 1, x: 3, y: 2, cost: { wood: 4, coal: 2 }, requires: [] }],
  objectives: [{ id: 'obj-furnace', type: 'building', building: 'furnace', level: 1, prerequisites: [], labelKey: 'obj.furnace' }],
  completionObjectives: ['obj-furnace'],
  weather: { forecastAfterObjectives: ['obj-furnace'], forecastSec: 5, blizzardSec: 30, severity: 'mild', driftTiles: [] },
  tutorials: [],
  cameraBounds: { x: 0, y: 0, width: 6, height: 4 },
  rngSeed: 42,
};
