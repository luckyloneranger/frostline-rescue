// OWNER: product (P2 stage A)
// Level 4 "Driftwood Shore" (P2): first level in the frozen-coast biome. Teaches the portable heater
// (FR-16) and both hazards (FR-17). Original layout only.
//
// Map: 16 x 26 tiles, portrait. y = 0 is open sea. A frozen inlet (rows 8-9) splits the map:
//   SOUTH SHORE (rows 10-24): camp at (7.5, 20.5), survivor Edda, first supplies.
//   NORTH SPIT (rows 1-7): survivors Nils and Oskar, the second wave of wood and the coal for the finale.
// Two crossings join them:
//   - a 2-tile fragile-ice causeway at x 4-5 (short, cracks on each crossing, breaks on the 3rd);
//   - the long east passage at x 11-14, under a snow cornice (avalanche zone, one fall).
// The east passage alone reaches everything, so broken ice never blocks a mandatory route.
//
// Intended sequence:
//  1. Furnace 1, rescue Edda, build the shelter.
//  2. Cross the ice to the spit, rescue Nils and Oskar, cross back: the ice is now critical.
//  3. Take the east passage for wood and scrap; wait out the avalanche warning, then wade the new snow.
//  4. Upgrade the furnace. The forecast starts; pick up the portable heater at camp.
//  5. Carry it north, place it by the coal cache, and haul 5 coal home through the severe storm.
//
// Mandatory resource budget (validator margin 15%):
//   wood  needed 4 + 5 + 6 = 15,        mandatory supply 21
//   coal  needed 2 + 3 (pads) + 5 = 10, mandatory supply 22 (the furnace also burns coal from storage)
//   scrap needed 2 + 2 = 4,             mandatory supply 7
import { LEVEL_SCHEMA_VERSION, type LevelData } from '../contracts';

export const LEVEL_4_ID = 'level-4';
export const LEVEL_4_BIOME = 'frozen-coast';

export const LEVEL_4: LevelData = {
  schemaVersion: LEVEL_SCHEMA_VERSION,
  id: LEVEL_4_ID,
  nameKey: 'level4.name',
  biome: LEVEL_4_BIOME,
  width: 16,
  height: 26,
  collision: [
    '~~~~~~~~~~~~~~~~',
    '#..............#',
    '#..............#',
    '#.........##...#',
    '#..............#',
    '#.....##.......#',
    '#..............#',
    '#..............#',
    '#~~~..~~~~#....#',
    '#~~~..~~~~#....#',
    '#..............#',
    '#..............#',
    '#....#.........#',
    '#..............#',
    '#..............#',
    '#..............#',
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
    '0222222222222220',
    '0222222222222220',
    '0222222222222220',
    '0222222222222220',
    '0222222222222220',
    '0111111111111110',
    '0111111111111110',
    '0000000000011110',
    '0000000000011110',
    '0111111111111110',
    '0111111111111110',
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
    '0000000000000000',
    '0000000000000000',
    '0000000000000000',
    '0000000000000000',
  ],
  playerSpawn: { x: 7.5, y: 22.5 },
  camp: { x: 7.5, y: 20.5 },
  rope: { x: 7.5, y: 18.5 },
  entities: [
    { kind: 'clue', id: 'clue-campfire', x: 7.5, y: 20.5, clue: 'campfire' },
    { kind: 'clue', id: 'clue-signpost-ice', x: 5.5, y: 11.5, clue: 'signpost' },
    { kind: 'clue', id: 'clue-footprints-east', x: 12.5, y: 12.5, clue: 'footprints' },
    { kind: 'clue', id: 'clue-smoke-spit', x: 3.5, y: 2.5, clue: 'smoke' },

    // South shore.
    { kind: 'resource', id: 'wood-shore-west', x: 3.5, y: 18.5, resource: 'wood', amount: 5, mandatory: true },
    { kind: 'resource', id: 'coal-camp', x: 7.5, y: 17.5, resource: 'coal', amount: 3, mandatory: true },
    { kind: 'resource', id: 'wood-shore-east', x: 12.5, y: 19.5, resource: 'wood', amount: 4, mandatory: true },
    { kind: 'resource', id: 'scrap-wreck', x: 11.5, y: 16.5, resource: 'scrap', amount: 3, mandatory: true },
    { kind: 'resource', id: 'wood-south', x: 6.5, y: 15.5, resource: 'wood', amount: 4, mandatory: true },
    { kind: 'resource', id: 'coal-south', x: 2.5, y: 13.5, resource: 'coal', amount: 4, mandatory: true },
    { kind: 'resource', id: 'coal-shore', x: 13.5, y: 17.5, resource: 'coal', amount: 3, mandatory: true },
    { kind: 'survivor', id: 'survivor-edda', x: 3.5, y: 14.5, condition: 50, mandatory: true },

    // North spit.
    { kind: 'resource', id: 'wood-north-west', x: 2.5, y: 5.5, resource: 'wood', amount: 4, mandatory: true },
    { kind: 'resource', id: 'wood-north-east', x: 13.5, y: 5.5, resource: 'wood', amount: 4, mandatory: true },
    { kind: 'resource', id: 'scrap-north', x: 6.5, y: 1.5, resource: 'scrap', amount: 4, mandatory: true },
    { kind: 'resource', id: 'coal-north-cache', x: 8.5, y: 3.5, resource: 'coal', amount: 6, mandatory: true },
    { kind: 'resource', id: 'coal-north-east', x: 12.5, y: 1.5, resource: 'coal', amount: 6, mandatory: true },
    { kind: 'survivor', id: 'survivor-nils', x: 3.5, y: 3.5, condition: 75, mandatory: true },
    { kind: 'survivor', id: 'survivor-oskar', x: 12.5, y: 3.5, condition: 80, mandatory: true },

    // Optional caches.
    { kind: 'resource', id: 'food-cache-spit', x: 1.5, y: 1.5, resource: 'food', amount: 2, mandatory: false },
    { kind: 'resource', id: 'food-cache-shore', x: 14.5, y: 23.5, resource: 'food', amount: 2, mandatory: false },
  ],
  pads: [
    { id: 'pad-furnace-1', building: 'furnace', level: 1, x: 7.5, y: 20.5, cost: { wood: 4, coal: 2 }, requires: [] },
    { id: 'pad-shelter-1', building: 'shelter', level: 1, x: 4.5, y: 21.5, cost: { wood: 5, scrap: 2 }, requires: ['pad-furnace-1', 'obj-rescue-first'] },
    { id: 'pad-furnace-2', building: 'furnace', level: 2, x: 7.5, y: 20.5, cost: { wood: 6, coal: 3, scrap: 2 }, requires: ['pad-shelter-1', 'obj-rescue-all'] },
  ],
  objectives: [
    { id: 'obj-furnace', type: 'building', building: 'furnace', level: 1, prerequisites: [], labelKey: 'obj.furnace1' },
    { id: 'obj-rescue-first', type: 'rescue', count: 1, prerequisites: ['obj-furnace'], labelKey: 'l4.obj.rescueFirst' },
    { id: 'obj-shelter', type: 'building', building: 'shelter', level: 1, prerequisites: ['obj-rescue-first'], labelKey: 'obj.shelter1' },
    { id: 'obj-rescue-all', type: 'rescue', count: 3, prerequisites: ['obj-shelter'], labelKey: 'l4.obj.rescueAll' },
    { id: 'obj-furnace-2', type: 'building', building: 'furnace', level: 2, prerequisites: ['obj-rescue-all'], labelKey: 'l3.obj.furnace2' },
    { id: 'obj-coal', type: 'storage', resource: 'coal', amount: 5, prerequisites: ['obj-furnace-2'], labelKey: 'l4.obj.coal5' },
    { id: 'obj-survive', type: 'survive-blizzard', prerequisites: ['obj-furnace-2'], labelKey: 'obj.survive' },
  ],
  completionObjectives: ['obj-furnace', 'obj-rescue-first', 'obj-shelter', 'obj-rescue-all', 'obj-furnace-2', 'obj-coal', 'obj-survive'],
  weather: {
    // The storm starts once the camp is upgraded; the finale coal is fetched under the portable heater.
    forecastAfterObjectives: ['obj-furnace-2', 'obj-rescue-all'],
    forecastSec: 12,
    blizzardSec: 45,
    severity: 'severe',
    // Sea wind re-covers the shore path and both crossings' landings.
    driftTiles: [
      { x: 7, y: 18 },
      { x: 8, y: 17 },
      { x: 4, y: 10 },
      { x: 5, y: 10 },
      { x: 12, y: 11 },
      { x: 4, y: 7 },
    ],
  },
  tutorials: [
    { id: 'tut-move', textKey: 'tut.move', completeOn: 'SnowDepthReduced', anchor: { x: 7.5, y: 21.5 } },
    { id: 'tut-ice', textKey: 'tut4.ice', showOn: 'IceStageChanged', completeOn: 'SurvivorRecovered', anchor: { x: 5, y: 9 } },
    { id: 'tut-avalanche', textKey: 'tut4.avalanche', showOn: 'AvalancheWarning', completeOn: 'AvalancheFell' },
    { id: 'tut-heater', textKey: 'tut4.heater', showOn: 'ForecastStarted', completeOn: 'PortableHeaterPicked', anchor: { x: 10.5, y: 21.5 } },
    { id: 'tut-heater-place', textKey: 'tut4.place', showOn: 'PortableHeaterPicked', completeOn: 'PortableHeaterPlaced' },
  ],
  cameraBounds: { x: 0, y: 0, width: 16, height: 26 },
  rngSeed: 20270104,
  // Constant cold outside the warm zones, and an upgrade choice after each building.
  exposure: 1.25,
  upgrades: true,
  // Wolves to catch with the rope, gusts in the finale, and the time for the third star.
  wolves: [
    { id: 'wolf-spit', x: 9.5, y: 5.5, requires: ['pad-shelter-1'] },
    { id: 'wolf-shore', x: 12.5, y: 12.5, requires: ['pad-furnace-1'] },
  ],
  gusts: true,
  // A lost fishing party, and a sea storm closing in.
  finale: { kind: 'rescue', people: [{ x: 2.5, y: 11.5 }, { x: 12.5, y: 6.5 }, { x: 13.5, y: 11.5 }, { x: 10.5, y: 5.5 }], seconds: 45 },
  parSec: 300,
  portableHeaters: [{ id: 'heater-coast', x: 10.5, y: 21.5, requires: ['pad-furnace-2'], fuel: 4 }],
  fragileIce: [
    { id: 'ice-w-north', x: 4, y: 8 },
    { id: 'ice-e-north', x: 5, y: 8 },
    { id: 'ice-w-south', x: 4, y: 9 },
    { id: 'ice-e-south', x: 5, y: 9 },
  ],
  avalancheZones: [{ id: 'av-cornice', x: 11, y: 7, width: 4, height: 4 }],
};

/** Localisation strings introduced by Level 4 (Spanish in src/i18n/locales/es.ts). */
export const LEVEL_4_STRINGS: Readonly<Record<string, string>> = {
  'level4.name': 'Driftwood Shore',
  'l4.obj.rescueFirst': 'Rescue the survivor on the shore',
  'l4.obj.rescueAll': 'Rescue all three survivors',
  'l4.obj.coal5': 'Store 5 coal',
  'tut4.ice': 'Thin ice cracks. Find another way back.',
  'tut4.avalanche': 'Avalanche! Stay out of the marked zone.',
  'tut4.heater': 'Pick up the portable heater at camp.',
  'tut4.place': 'Place the heater where you work.',
};
