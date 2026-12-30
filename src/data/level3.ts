// OWNER: level3-content
// Level 3 "Silent Station" (spec 6): authored, deterministic level data. Original layout only.
//
// Map: 16 x 28 tiles, portrait. y = 0 is a frozen lake (impassable). Two separated rescue areas:
//   MAIN AREA (rows 13-26, south): camp at (7.5, 23.5), survivors Ilse and Tomas.
//   STATION AREA (rows 1-11, north): remote weather station, reached through a 2-tile pass in the
//   rock wall at row 12 (x 7-8). Survivor Anka is visible after digging; survivor Bram is only
//   revealed once the signal tower is built (signalAfter: 'pad-signal-tower').
//
// Intended sequence:
//  1. Furnace 1 at camp, rescue Ilse + Tomas in the main area.
//  2. Workshop 1 (bigger shovel and pack) opens the long trip north.
//  3. Walk through the pass, build the Signal Tower on the pre-cleared station pad, which reveals Bram.
//  4. Rescue Anka and Bram, escort both back through the pass.
//  5. Furnace 2 at camp, store coal for the finale. The remote station heater (heaters) is a
//     second warm zone at the station, fuelled from the same coal supply.
//  6. Forecast, then a 60 s severe whiteout finale (weather.whiteout).
//
// Mandatory resource budget (checked with the 15% margin in tests/content/level3-content.test.ts):
//   wood  needed 4 + 5 + 5 + 6 = 20,  mandatory supply 31
//   coal  needed 2 + 3 (pads) + 6 (storage objective) = 11, mandatory supply 19
//   scrap needed 2 + 3 + 2 = 7, mandatory supply 11
// Pads spend from camp storage, so the main area alone must pay for the furnace, workshop and
// signal tower before the trip north (wood 14 of 17, scrap 5 of 5; checked in tests).
//
// Additive-contract note: `heaters` and `weather.whiteout` are the planned optional fields
// (docs/contract-changes.md, owner progression-persistence). They are attached by spreading so this
// file typechecks both before and after those fields land in src/contracts; the sim ignores
// unknown fields until then.
import { LEVEL_SCHEMA_VERSION, type LevelData } from '../contracts';

export const LEVEL_3_ID = 'level-3';

/** Remote station heater (second warm zone). Reuses furnace level 1 balance when supported. */
export const LEVEL_3_HEATERS = [
  { id: 'heater-station', x: 7.5, y: 8.5, requires: ['pad-signal-tower'] },
] as const;

const BASE: LevelData = {
  schemaVersion: LEVEL_SCHEMA_VERSION,
  id: LEVEL_3_ID,
  nameKey: 'level3.name',
  width: 16,
  height: 28,
  collision: [
    '~~~~~~~~~~~~~~~~',
    '#..............#',
    '#..............#',
    '#..............#',
    '#...##.........#',
    '#..............#',
    '#..........#...#',
    '#..............#',
    '#...#..........#',
    '#..............#',
    '#.......##.....#',
    '#..............#',
    '#######..#######',
    '#..............#',
    '#..............#',
    '#....##........#',
    '#..............#',
    '#..........#...#',
    '#..............#',
    '#..............#',
    '#..............#',
    '#..............#',
    '#..............#',
    '#..............#',
    '#..............#',
    '#..............#',
    '#..............#',
    '################',
  ],
  snow: [
    '0000000000000000',
    '0333333333333330',
    '0333333333333330',
    '0333333333333330',
    '0333333333333330',
    '0333333333333330',
    '0222220000222220',
    '0222220000222220',
    '0222220000222220',
    '0222222222222220',
    '0222222222222220',
    '0222222222222220',
    '0111111111111110',
    '0222222222222220',
    '0222222222222220',
    '0222222222222220',
    '0222222222222220',
    '0222222222222220',
    '0111111111111110',
    '0111111111111110',
    '0111111111111110',
    '0000000000000000',
    '0000000000000000',
    '0000000000000000',
    '0000000000000000',
    '0000000000000000',
    '0000000000000000',
    '0000000000000000',
  ],
  playerSpawn: { x: 7.5, y: 25.5 },
  camp: { x: 7.5, y: 23.5 },
  rope: { x: 7.5, y: 21.5 },
  entities: [
    // Clues: camp, the pass north, footprints toward the station, station structure edge, smoke.
    { kind: 'clue', id: 'clue-campfire', x: 7.5, y: 23.5, clue: 'campfire' },
    { kind: 'clue', id: 'clue-signpost-pass', x: 7.5, y: 14.5, clue: 'signpost' },
    { kind: 'clue', id: 'clue-footprints-pass', x: 8.5, y: 11.5, clue: 'footprints' },
    { kind: 'clue', id: 'clue-station-edge', x: 7.5, y: 5.5, clue: 'structure-edge' },
    { kind: 'clue', id: 'clue-smoke-anka', x: 3.5, y: 3.5, clue: 'smoke' },

    // Main area: first furnace and workshop supplies.
    { kind: 'resource', id: 'wood-camp-west', x: 3.5, y: 20.5, resource: 'wood', amount: 5, mandatory: true },
    { kind: 'resource', id: 'wood-camp-east', x: 12.5, y: 19.5, resource: 'wood', amount: 4, mandatory: true },
    { kind: 'resource', id: 'coal-camp', x: 7.5, y: 19.5, resource: 'coal', amount: 3, mandatory: true },
    { kind: 'resource', id: 'coal-main-cache', x: 2.5, y: 18.5, resource: 'coal', amount: 5, mandatory: true },
    { kind: 'resource', id: 'coal-main-east', x: 10.5, y: 18.5, resource: 'coal', amount: 3, mandatory: true },
    { kind: 'resource', id: 'wood-main-north', x: 3.5, y: 14.5, resource: 'wood', amount: 5, mandatory: true },
    { kind: 'resource', id: 'scrap-wreck', x: 12.5, y: 16.5, resource: 'scrap', amount: 3, mandatory: true },
    { kind: 'resource', id: 'scrap-main-south', x: 11.5, y: 20.5, resource: 'scrap', amount: 2, mandatory: true },
    { kind: 'resource', id: 'wood-main-extra', x: 10.5, y: 15.5, resource: 'wood', amount: 3, mandatory: true },
    { kind: 'survivor', id: 'survivor-ilse', x: 4.5, y: 16.5, condition: 50, mandatory: true },
    { kind: 'survivor', id: 'survivor-tomas', x: 12.5, y: 14.5, condition: 45, mandatory: true },

    // Station area: tower, second wave of supplies, Anka (visible) and Bram (signal tower reveal).
    { kind: 'resource', id: 'wood-station-west', x: 2.5, y: 9.5, resource: 'wood', amount: 5, mandatory: true },
    { kind: 'resource', id: 'wood-station-east', x: 13.5, y: 9.5, resource: 'wood', amount: 5, mandatory: true },
    { kind: 'resource', id: 'wood-station-north', x: 9.5, y: 2.5, resource: 'wood', amount: 4, mandatory: true },
    { kind: 'resource', id: 'coal-station-west', x: 3.5, y: 7.5, resource: 'coal', amount: 4, mandatory: true },
    { kind: 'resource', id: 'coal-station-north', x: 11.5, y: 4.5, resource: 'coal', amount: 4, mandatory: true },
    { kind: 'resource', id: 'scrap-station-nw', x: 2.5, y: 2.5, resource: 'scrap', amount: 3, mandatory: true },
    { kind: 'resource', id: 'scrap-station-east', x: 13.5, y: 6.5, resource: 'scrap', amount: 3, mandatory: true },
    { kind: 'survivor', id: 'survivor-anka', x: 3.5, y: 4.5, condition: 75, mandatory: true },
    { kind: 'survivor', id: 'survivor-bram', x: 12.5, y: 3.5, condition: 50, mandatory: true, signalAfter: 'pad-signal-tower' },

    // Optional caches (completion screen "optional caches found").
    { kind: 'resource', id: 'food-cache-main', x: 1.5, y: 14.5, resource: 'food', amount: 3, mandatory: false },
    { kind: 'resource', id: 'food-cache-station', x: 8.5, y: 1.5, resource: 'food', amount: 2, mandatory: false },
    { kind: 'resource', id: 'coal-cache-optional', x: 13.5, y: 11.5, resource: 'coal', amount: 2, mandatory: false },
  ],
  pads: [
    { id: 'pad-furnace-1', building: 'furnace', level: 1, x: 7.5, y: 23.5, cost: { wood: 4, coal: 2 }, requires: [] },
    { id: 'pad-workshop-1', building: 'workshop', level: 1, x: 4.5, y: 24.5, cost: { wood: 5, scrap: 2 }, requires: ['pad-furnace-1', 'obj-rescue-main'] },
    { id: 'pad-signal-tower', building: 'signalTower', level: 1, x: 7.5, y: 6.5, cost: { wood: 5, scrap: 3 }, requires: ['pad-workshop-1'] },
    { id: 'pad-furnace-2', building: 'furnace', level: 2, x: 7.5, y: 23.5, cost: { wood: 6, coal: 3, scrap: 2 }, requires: ['pad-signal-tower', 'obj-rescue-all'] },
  ],
  objectives: [
    { id: 'obj-furnace', type: 'building', building: 'furnace', level: 1, prerequisites: [], labelKey: 'obj.furnace1' },
    { id: 'obj-rescue-main', type: 'rescue', count: 2, prerequisites: ['obj-furnace'], labelKey: 'l3.obj.rescueMain' },
    { id: 'obj-stoker', type: 'assign', role: 'stoker', prerequisites: ['obj-rescue-main'], labelKey: 'obj.stoker' },
    { id: 'obj-workshop', type: 'building', building: 'workshop', level: 1, prerequisites: ['obj-rescue-main'], labelKey: 'obj.workshop1' },
    { id: 'obj-tower', type: 'building', building: 'signalTower', level: 1, prerequisites: ['obj-workshop'], labelKey: 'l3.obj.tower' },
    { id: 'obj-rescue-all', type: 'rescue', count: 4, prerequisites: ['obj-tower'], labelKey: 'l3.obj.rescueAll' },
    { id: 'obj-furnace-2', type: 'building', building: 'furnace', level: 2, prerequisites: ['obj-rescue-all'], labelKey: 'l3.obj.furnace2' },
    { id: 'obj-coal', type: 'storage', resource: 'coal', amount: 6, prerequisites: ['obj-furnace-2'], labelKey: 'l3.obj.coal6' },
    { id: 'obj-survive', type: 'survive-blizzard', prerequisites: ['obj-coal'], labelKey: 'obj.survive' },
  ],
  completionObjectives: ['obj-furnace', 'obj-rescue-all', 'obj-tower', 'obj-furnace-2', 'obj-coal', 'obj-survive'],
  weather: {
    forecastAfterObjectives: ['obj-furnace-2', 'obj-tower', 'obj-rescue-all', 'obj-coal'],
    forecastSec: 20,
    blizzardSec: 60,
    severity: 'severe',
    // Both sides of the pass and the route to the main camp get re-covered during the whiteout.
    driftTiles: [
      { x: 7, y: 22 },
      { x: 8, y: 21 },
      { x: 7, y: 20 },
      { x: 7, y: 13 },
      { x: 8, y: 12 },
      { x: 7, y: 11 },
    ],
  },
  tutorials: [
    { id: 'tut-move', textKey: 'tut.move', completeOn: 'SnowDepthReduced', anchor: { x: 7.5, y: 22.5 } },
    { id: 'tut-collect', textKey: 'tut.collect', showOn: 'TileRevealed', completeOn: 'ResourceCollected' },
    { id: 'tut-rescue', textKey: 'tut.rescue', showOn: 'SurvivorFound', completeOn: 'SurvivorRescued' },
  ],
  cameraBounds: { x: 0, y: 0, width: 16, height: 28 },
  rngSeed: 20261231,
  // Constant cold outside the warm zones, and an upgrade choice after each building.
  exposure: 1.2,
  upgrades: true,
  // Wolves to catch with the rope, gusts in the finale, and the time for the third star.
  wolves: [
    { id: 'wolf-pass', x: 9.5, y: 14.5, requires: ['pad-workshop-1'] },
    { id: 'wolf-station', x: 10.5, y: 8.5, requires: ['pad-signal-tower'] },
  ],
  gusts: true,
  parSec: 360,
};

export const LEVEL_3: LevelData = {
  ...BASE,
  heaters: LEVEL_3_HEATERS,
  weather: { ...BASE.weather, whiteout: true },
  // P1 optional sled (P1-6): in the cleared south-east corner of camp, usable once Furnace 1 is
  // built, for hauling coal on the long trip north. Off every mandatory path (see level 2 note).
  sled: { id: 'sled-station', x: 12.5, y: 25.5, requires: ['pad-furnace-1'] },
} as LevelData;

/** Localisation strings for keys introduced by Level 3 (to be merged into STRINGS_EN by the UI owner). */
export const LEVEL_3_STRINGS: Readonly<Record<string, string>> = {
  'level3.name': 'Silent Station',
  'l3.obj.rescueMain': 'Rescue the two survivors near camp',
  'l3.obj.tower': 'Build the signal tower at the station',
  'l3.obj.rescueAll': 'Rescue all four survivors',
  'l3.obj.furnace2': 'Upgrade the furnace',
  'l3.obj.coal6': 'Store 6 coal',
};
