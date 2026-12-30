// OWNER: hud-ui-leveldata
// Level 1 "First Flame" (spec 6): authored, deterministic level data validated by
// tests/unit/hud-level/level1.test.ts. Original layout; no third-party material.
//
// Map: 14 x 24 tiles, portrait. y = 0 is the north edge (a frozen lake, impassable).
// The camp sits in a cleared hollow at the south. Snow deepens with distance from camp:
// depth 1 (rows 14-17), depth 2 (rows 7-13), depth 3 (rows 1-6).
//
// Intended sequence (spec 6, Level 1):
//  1. Spawn beside the weak campfire (camp clue).
//  2. Signpost points at shallow-snow wood just north of camp.
//  3. Clear, collect wood + coal, build Furnace 1 (4 wood, 2 coal).
//  4. Furnace reveals the survivor signal (smoke) to the north.
//  5. Rescue the survivor; dig out the coal cache on the way.
//  6. Workshop pad opens (needs the rescue); scrap wreckage to the east -> shovel level 2.
//  7. Gather food (optional) and wood, build the Shelter (6 wood).
//  8. Forecast starts once furnace, rescue, coal >= 3, workshop and shelter are done.
//  9. Add coal, assign the survivor as Stoker, 30 s mild blizzard.
// 10. Survive -> level complete.
//
// Mandatory resource budget (checked with the 15% safety margin in tests):
//   wood  needed 4 + 5 + 6 = 15, mandatory supply 21
//   coal  needed 2 (furnace) + 3 (storage objective) = 5, mandatory supply 8
//   scrap needed 2, mandatory supply 3
import { LEVEL_SCHEMA_VERSION, type LevelData } from '../contracts';

export const LEVEL_1_ID = 'level-1';

export const LEVEL_1: LevelData = {
  schemaVersion: LEVEL_SCHEMA_VERSION,
  id: LEVEL_1_ID,
  nameKey: 'level1.name',
  width: 14,
  height: 24,
  // '.' ground, '#' rock/cliff, '~' water, 'x' blocked debris
  collision: [
    '~~~~~~~~~~~~~~',
    '#............#',
    '#............#',
    '#............#',
    '#............#',
    '#..#.........#',
    '#............#',
    '#.........#..#',
    '#............#',
    '#............#',
    '#....##......#',
    '#............#',
    '#............#',
    '#........xx..#',
    '#............#',
    '#............#',
    '#............#',
    '#............#',
    '#............#',
    '#............#',
    '#............#',
    '#............#',
    '#............#',
    '##############',
  ],
  snow: [
    '00000000000000',
    '03333333333330',
    '03333333333330',
    '03333333333330',
    '03333333333330',
    '03303333333330',
    '03333333333330',
    '02222222220220',
    '02222222222220',
    '02222222222220',
    '02222002222220',
    '02222222222220',
    '02222222222220',
    '02222222200220',
    '01111111111110',
    '01111111111110',
    '01111111111110',
    '01111111111110',
    '00000000000000',
    '00000000000000',
    '00000000000000',
    '00000000000000',
    '00000000000000',
    '00000000000000',
  ],
  playerSpawn: { x: 7.5, y: 21.5 },
  camp: { x: 7.5, y: 19.5 },
  entities: [
    // Camp and route clues (spec 5.4: productive routes inferable from partial clues).
    { kind: 'clue', id: 'clue-campfire', x: 7.5, y: 19.5, clue: 'campfire' },
    { kind: 'clue', id: 'clue-signpost-wood', x: 5.5, y: 17.5, clue: 'signpost' },
    { kind: 'clue', id: 'clue-footprints', x: 7.5, y: 10.5, clue: 'footprints' },
    { kind: 'clue', id: 'clue-smoke-survivor', x: 8.5, y: 6.5, clue: 'smoke' },
    { kind: 'clue', id: 'clue-wreck-edge', x: 11.5, y: 8.5, clue: 'structure-edge' },

    // Step 2-3: shallow-snow wood and coal near camp for Furnace 1.
    { kind: 'resource', id: 'wood-near-west', x: 4.5, y: 16.5, resource: 'wood', amount: 4, mandatory: true },
    { kind: 'resource', id: 'wood-near-east', x: 10.5, y: 16.5, resource: 'wood', amount: 3, mandatory: true },
    { kind: 'resource', id: 'coal-near', x: 7.5, y: 14.5, resource: 'coal', amount: 3, mandatory: true },

    // Step 4-5: survivor signal after Furnace 1, coal cache on the way.
    { kind: 'survivor', id: 'survivor-mara', x: 7.5, y: 7.5, condition: 40, mandatory: true, signalAfter: 'pad-furnace-1' },
    { kind: 'resource', id: 'coal-cache', x: 3.5, y: 9.5, resource: 'coal', amount: 5, mandatory: true },

    // Step 6: wreckage scrap for the Workshop.
    { kind: 'resource', id: 'scrap-wreck', x: 11.5, y: 9.5, resource: 'scrap', amount: 3, mandatory: true },

    // Step 7: wood for the Shelter, food.
    { kind: 'resource', id: 'wood-mid-west', x: 2.5, y: 12.5, resource: 'wood', amount: 5, mandatory: true },
    { kind: 'resource', id: 'wood-mid-east', x: 12.5, y: 12.5, resource: 'wood', amount: 5, mandatory: true },
    { kind: 'resource', id: 'wood-far', x: 5.5, y: 4.5, resource: 'wood', amount: 4, mandatory: true },
    { kind: 'resource', id: 'food-crate', x: 9.5, y: 4.5, resource: 'food', amount: 4, mandatory: false },

    // Optional caches (completion screen "optional caches found").
    { kind: 'resource', id: 'food-cache-optional', x: 1.5, y: 2.5, resource: 'food', amount: 2, mandatory: false },
    // Optional survivors: people calling from the snow from the first second (none block progress).
    { kind: 'survivor', id: 'survivor-tomas', x: 3.5, y: 14.5, condition: 60, mandatory: false },
    { kind: 'survivor', id: 'survivor-sanna', x: 10.5, y: 11.5, condition: 60, mandatory: false },
    { kind: 'survivor', id: 'survivor-okko', x: 3.5, y: 6.5, condition: 60, mandatory: false },
    { kind: 'resource', id: 'coal-cache-optional', x: 1.5, y: 6.5, resource: 'coal', amount: 2, mandatory: false },
    { kind: 'resource', id: 'scrap-cache-optional', x: 12.5, y: 3.5, resource: 'scrap', amount: 1, mandatory: false },
  ],
  pads: [
    { id: 'pad-furnace-1', building: 'furnace', level: 1, x: 7.5, y: 19.5, cost: { wood: 4, coal: 2 }, requires: [] },
    { id: 'pad-workshop-1', building: 'workshop', level: 1, x: 4.5, y: 20.5, cost: { wood: 5, scrap: 2 }, requires: ['pad-furnace-1', 'obj-rescue'] },
    { id: 'pad-shelter-1', building: 'shelter', level: 1, x: 10.5, y: 20.5, cost: { wood: 6 }, requires: ['pad-workshop-1'] },
  ],
  objectives: [
    { id: 'obj-furnace', type: 'building', building: 'furnace', level: 1, prerequisites: [], labelKey: 'obj.furnace1' },
    { id: 'obj-rescue', type: 'rescue', count: 1, prerequisites: ['obj-furnace'], labelKey: 'obj.rescue1' },
    { id: 'obj-coal', type: 'storage', resource: 'coal', amount: 3, prerequisites: ['obj-furnace'], labelKey: 'obj.coal3' },
    { id: 'obj-workshop', type: 'building', building: 'workshop', level: 1, prerequisites: ['obj-rescue'], labelKey: 'obj.workshop1' },
    { id: 'obj-shelter', type: 'building', building: 'shelter', level: 1, prerequisites: ['obj-workshop'], labelKey: 'obj.shelter1' },
    { id: 'obj-stoker', type: 'assign', role: 'stoker', prerequisites: ['obj-rescue'], labelKey: 'obj.stoker' },
    { id: 'obj-survive', type: 'survive-blizzard', prerequisites: ['obj-shelter'], labelKey: 'obj.survive' },
  ],
  // Spec 6 mandatory completion state + surviving the finale.
  completionObjectives: ['obj-furnace', 'obj-shelter', 'obj-rescue', 'obj-coal', 'obj-survive'],
  weather: {
    forecastAfterObjectives: ['obj-furnace', 'obj-rescue', 'obj-coal', 'obj-workshop', 'obj-shelter'],
    forecastSec: 20,
    blizzardSec: 30,
    severity: 'mild',
    // Main path north of camp: wind re-covers it with shallow snow during the finale.
    driftTiles: [
      { x: 7, y: 17 },
      { x: 7, y: 16 },
      { x: 6, y: 17 },
      { x: 8, y: 16 },
      { x: 7, y: 15 },
    ],
  },
  tutorials: [
    { id: 'tut-move', textKey: 'tut.moveRope', completeOn: 'SnowDepthReduced', anchor: { x: 7.5, y: 18.5 } },
    { id: 'tut-collect', textKey: 'tut.collect', showOn: 'TileRevealed', completeOn: 'ResourceCollected' },
    { id: 'tut-deposit', textKey: 'tut.deposit', showOn: 'ResourceCollected', completeOn: 'ResourcesDeposited', anchor: { x: 7.5, y: 19.5 } },
    { id: 'tut-build', textKey: 'tut.build', showOn: 'ResourcesDeposited', completeOn: 'BuildStarted', anchor: { x: 7.5, y: 19.5 } },
    { id: 'tut-rescue', textKey: 'tut.rescue', showOn: 'SurvivorFound', completeOn: 'SurvivorRescued', anchor: { x: 7.5, y: 7.5 } },
    { id: 'tut-rope', textKey: 'tut.rope', showOn: 'BuildingCompleted', completeOn: 'SurvivorFound' },
    { id: 'tut-stoker', textKey: 'tut.stoker', showOn: 'SurvivorRecovered', completeOn: 'WorkerAssigned' },
  ],
  // Rope loop: the player trails a rope from this post; circling snow rips it out.
  rope: { x: 7.5, y: 17.5 },
  cameraBounds: { x: 0, y: 0, width: 14, height: 24 },
  rngSeed: 20261229,
  // Constant cold outside the warm zones, and an upgrade choice after each building.
  exposure: 1,
  upgrades: true,
  // Wolves to catch with the rope, gusts in the finale, and the time for the third star.
  wolves: [
    { id: 'wolf-lake', x: 11.5, y: 6.5, requires: ['obj-rescue'] },
  ],
  gusts: true,
  parSec: 240,
};
