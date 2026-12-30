// OWNER: level2-content
// Level 2 "Buried Road" (spec 6): authored, deterministic level data validated by
// src/content/validate-level.ts and tests/content/level2*.test.ts. Original layout.
//
// Map: 16 x 26 tiles, portrait. The camp is in a cleared hollow at the south (y 20-24).
// A river runs across rows 10-11 and splits the map into a south bank and a north bank:
//   - Short route: the central ford (x 6-7), straight north through deep snow (depth 3).
//   - Long route:  the west bank corridor (x 1-2), shallow snow (depth 1-2) with extra optional supplies.
//   Both routes lead to the north-west area (x 1-7). A rock wall (x 8) separates it from the
//   north-east area (x 9-14), which is reachable ONLY across the broken bridge (collision 'x',
//   x 11-12 rows 10-11). Building pad-bridge converts those four tiles to ground (opensTiles).
//
// Intended sequence:
//  1. Furnace 1, rescue Ines on the south bank (reveals the workshop), Workshop 1.
//  2. Choose a route north, gather wood and scrap, build Kitchen and repair the bridge.
//  3. Rescue Tomas (north-west) and Bruno (north-east, beyond the bridge).
//  4. Workshop 2 (capacity 12), assign a Cook, prepare five meals, store coal.
//  5. Forecast, assign a Stoker, 45 s blizzard that re-covers the road.
//
// Mandatory resource budget (checked with the 15% safety margin by the validator):
//   wood  needed 4 + 5 + 8 + 4 + 6 = 27, mandatory supply 35
//   scrap needed 2 + 5 + 3 = 10,         mandatory supply 12
//   coal  needed 2 (furnace) + 4 (storage objective) = 6, mandatory supply 9
//   food  needed 5 (meals),              mandatory supply 8
// Mandatory supply is reachable without the long west route; the west route adds optional extras.
import { LEVEL_SCHEMA_VERSION, type LevelData } from '../contracts';

export const LEVEL_2_ID = 'level-2';

export const LEVEL_2: LevelData = {
  schemaVersion: LEVEL_SCHEMA_VERSION,
  id: LEVEL_2_ID,
  nameKey: 'level2.name',
  width: 16,
  height: 26,
  // '.' ground, '#' rock/cliff, '~' water, 'x' blocked debris (bridge gap)
  collision: [
    '################',
    '#.......#......#',
    '#.......#......#',
    '#....#..#......#',
    '#.......#......#',
    '#..#....#......#',
    '#.......#......#',
    '#.......#...#..#',
    '#.......#......#',
    '#.......#......#',
    '#..~~~..~~~xx~~#',
    '#..~~~..~~~xx~~#',
    '#..............#',
    '#............#.#',
    '#..............#',
    '#....##........#',
    '#.#............#',
    '#..............#',
    '#.........#....#',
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
    '0333333303333330',
    '0333333303333330',
    '0333303303333330',
    '0333333303333330',
    '0330333303333330',
    '0222222202222220',
    '0222222202220220',
    '0222222202222220',
    '0222222202222220',
    '0110003300000000',
    '0110003300000000',
    '0112233333000220',
    '0112233333000020',
    '0112233333000220',
    '0112200333222220',
    '0102233333222220',
    '0111111111111110',
    '0111111111011110',
    '0111111111111110',
    '0000000000000000',
    '0000000000000000',
    '0000000000000000',
    '0000000000000000',
    '0000000000000000',
    '0000000000000000',
  ],
  playerSpawn: { x: 8.5, y: 23.5 },
  camp: { x: 8.5, y: 22.5 },
  rope: { x: 8.5, y: 20.5 },
  entities: [
    // Camp and route clues (spec 5.4).
    { kind: 'clue', id: 'clue-campfire', x: 8.5, y: 22.5, clue: 'campfire' },
    { kind: 'clue', id: 'clue-signpost-short', x: 7.5, y: 17.5, clue: 'signpost' },
    { kind: 'clue', id: 'clue-footprints-long', x: 1.5, y: 14.5, clue: 'footprints' },
    { kind: 'clue', id: 'clue-smoke-west', x: 4.5, y: 6.5, clue: 'smoke' },
    { kind: 'clue', id: 'clue-bridge-edge', x: 11.5, y: 9.5, clue: 'structure-edge' },

    // South bank: first furnace, first rescue, first scrap.
    { kind: 'resource', id: 'wood-s-west', x: 6.5, y: 19.5, resource: 'wood', amount: 4, mandatory: true },
    { kind: 'resource', id: 'wood-s-east', x: 10.5, y: 19.5, resource: 'wood', amount: 4, mandatory: true },
    { kind: 'resource', id: 'coal-near', x: 8.5, y: 18.5, resource: 'coal', amount: 3, mandatory: true },
    { kind: 'resource', id: 'scrap-south', x: 3.5, y: 17.5, resource: 'scrap', amount: 3, mandatory: true },
    { kind: 'resource', id: 'food-s-east', x: 13.5, y: 18.5, resource: 'food', amount: 3, mandatory: true },
    { kind: 'resource', id: 'food-s-west', x: 2.5, y: 18.5, resource: 'food', amount: 2, mandatory: true },
    { kind: 'survivor', id: 'survivor-ines', x: 3.5, y: 15.5, condition: 45, mandatory: true, signalAfter: 'pad-furnace-1' },
    { kind: 'resource', id: 'wood-mid-west', x: 3.5, y: 13.5, resource: 'wood', amount: 5, mandatory: true },
    { kind: 'resource', id: 'wood-mid-east', x: 13.5, y: 14.5, resource: 'wood', amount: 5, mandatory: true },
    { kind: 'resource', id: 'wood-s-far', x: 9.5, y: 14.5, resource: 'wood', amount: 4, mandatory: true },

    // Short route (central ford, deep snow).
    { kind: 'resource', id: 'scrap-central', x: 7.5, y: 13.5, resource: 'scrap', amount: 3, mandatory: true },
    { kind: 'resource', id: 'wood-central', x: 6.5, y: 9.5, resource: 'wood', amount: 4, mandatory: true },

    // North-west area (reached by either route).
    { kind: 'survivor', id: 'survivor-tomas', x: 4.5, y: 4.5, condition: 65, mandatory: true, signalAfter: 'pad-furnace-1' },
    { kind: 'resource', id: 'wood-nw', x: 6.5, y: 2.5, resource: 'wood', amount: 5, mandatory: true },
    { kind: 'resource', id: 'scrap-nw', x: 2.5, y: 3.5, resource: 'scrap', amount: 3, mandatory: true },
    { kind: 'resource', id: 'coal-nw', x: 2.5, y: 7.5, resource: 'coal', amount: 3, mandatory: true },

    // North-east area (only across the repaired bridge).
    { kind: 'survivor', id: 'survivor-bruno', x: 12.5, y: 4.5, condition: 60, mandatory: true, signalAfter: 'pad-bridge' },
    { kind: 'resource', id: 'wood-ne', x: 10.5, y: 2.5, resource: 'wood', amount: 4, mandatory: true },
    { kind: 'resource', id: 'scrap-ne', x: 13.5, y: 8.5, resource: 'scrap', amount: 3, mandatory: true },
    { kind: 'resource', id: 'food-ne', x: 13.5, y: 2.5, resource: 'food', amount: 3, mandatory: true },
    { kind: 'resource', id: 'coal-ne', x: 10.5, y: 7.5, resource: 'coal', amount: 3, mandatory: true },

    // Long route (west bank): optional extras.
    { kind: 'resource', id: 'wood-west', x: 1.5, y: 13.5, resource: 'wood', amount: 5, mandatory: false },
    { kind: 'resource', id: 'scrap-west', x: 1.5, y: 11.5, resource: 'scrap', amount: 3, mandatory: false },
    { kind: 'resource', id: 'coal-west', x: 1.5, y: 8.5, resource: 'coal', amount: 4, mandatory: false },
    { kind: 'resource', id: 'food-west', x: 1.5, y: 5.5, resource: 'food', amount: 2, mandatory: false },
    { kind: 'resource', id: 'wood-west-far', x: 1.5, y: 2.5, resource: 'wood', amount: 4, mandatory: false },
  ],
  pads: [
    { id: 'pad-furnace-1', building: 'furnace', level: 1, x: 8.5, y: 22.5, cost: { wood: 4, coal: 2 }, requires: [] },
    { id: 'pad-workshop-1', building: 'workshop', level: 1, x: 4.5, y: 23.5, cost: { wood: 5, scrap: 2 }, requires: ['pad-furnace-1', 'obj-rescue-first'] },
    { id: 'pad-workshop-2', building: 'workshop', level: 2, x: 4.5, y: 21.5, cost: { wood: 8, scrap: 5 }, requires: ['pad-workshop-1'] },
    { id: 'pad-kitchen-1', building: 'kitchen', level: 1, x: 12.5, y: 23.5, cost: { wood: 4 }, requires: ['pad-furnace-1'] },
    // Bridge repair. Uses the shelter pad type (no new building type); opensTiles makes it a bridge.
    {
      id: 'pad-bridge',
      building: 'shelter',
      level: 1,
      x: 11.5,
      y: 13.5,
      cost: { wood: 6, scrap: 3 },
      requires: ['pad-furnace-1'],
      opensTiles: [
        { x: 11, y: 10 },
        { x: 12, y: 10 },
        { x: 11, y: 11 },
        { x: 12, y: 11 },
      ],
    },
  ],
  objectives: [
    { id: 'obj-furnace', type: 'building', building: 'furnace', level: 1, prerequisites: [], labelKey: 'obj.furnace1' },
    { id: 'obj-rescue-first', type: 'rescue', count: 1, prerequisites: ['obj-furnace'], labelKey: 'obj.rescue1' },
    { id: 'obj-rescue-all', type: 'rescue', count: 3, prerequisites: ['obj-furnace'], labelKey: 'obj2.rescue3' },
    { id: 'obj-coal', type: 'storage', resource: 'coal', amount: 4, prerequisites: ['obj-furnace'], labelKey: 'obj2.coal4' },
    { id: 'obj-workshop1', type: 'building', building: 'workshop', level: 1, prerequisites: ['obj-rescue-first'], labelKey: 'obj.workshop1' },
    { id: 'obj-workshop2', type: 'building', building: 'workshop', level: 2, prerequisites: ['obj-workshop1'], labelKey: 'obj2.workshop2' },
    { id: 'obj-bridge', type: 'building', building: 'shelter', level: 1, prerequisites: ['obj-furnace'], labelKey: 'obj2.bridge' },
    { id: 'obj-kitchen', type: 'building', building: 'kitchen', level: 1, prerequisites: ['obj-furnace'], labelKey: 'obj2.kitchen' },
    { id: 'obj-cook', type: 'assign', role: 'cook', prerequisites: ['obj-kitchen', 'obj-rescue-first'], labelKey: 'obj2.cook' },
    { id: 'obj-meals', type: 'meals', count: 5, prerequisites: ['obj-cook'], labelKey: 'obj2.meals' },
    { id: 'obj-stoker', type: 'assign', role: 'stoker', prerequisites: ['obj-rescue-first'], labelKey: 'obj.stoker' },
    { id: 'obj-survive', type: 'survive-blizzard', prerequisites: ['obj-meals', 'obj-bridge', 'obj-workshop2', 'obj-rescue-all'], labelKey: 'obj.survive' },
  ],
  completionObjectives: ['obj-furnace', 'obj-rescue-all', 'obj-coal', 'obj-workshop2', 'obj-bridge', 'obj-meals', 'obj-survive'],
  weather: {
    forecastAfterObjectives: ['obj-furnace', 'obj-rescue-all', 'obj-coal', 'obj-workshop2', 'obj-bridge', 'obj-kitchen', 'obj-meals'],
    forecastSec: 20,
    blizzardSec: 45,
    severity: 'mild',
    // Wind re-covers the cleared road: bridge approach and the central ford path.
    driftTiles: [
      { x: 10, y: 12 },
      { x: 11, y: 12 },
      { x: 12, y: 12 },
      { x: 10, y: 13 },
      { x: 12, y: 13 },
      { x: 11, y: 14 },
      { x: 7, y: 16 },
      { x: 8, y: 16 },
      { x: 7, y: 17 },
      { x: 8, y: 17 },
    ],
  },
  tutorials: [
    { id: 'tut2-route', textKey: 'tut2.route', completeOn: 'SurvivorFound', anchor: { x: 7.5, y: 17.5 } },
    { id: 'tut2-bridge', textKey: 'tut2.bridge', showOn: 'SurvivorRecovered', requires: ['pad-furnace-1'], completeOn: 'BuildStarted', anchor: { x: 11.5, y: 13.5 } },
    { id: 'tut2-cook', textKey: 'tut2.cook', showOn: 'BuildingCompleted', requires: ['pad-kitchen-1'], completeOn: 'WorkerAssigned' },
  ],
  cameraBounds: { x: 0, y: 0, width: 16, height: 26 },
  rngSeed: 20261230,
  // Constant cold outside the warm zones, and an upgrade choice after each building.
  exposure: 1.1,
  upgrades: true,
  // Wolves to catch with the rope, gusts in the finale, and the time for the third star.
  wolves: [
    { id: 'wolf-ridge', x: 6.5, y: 6.5, requires: ['pad-workshop-1'] },
    { id: 'wolf-bank', x: 13.5, y: 5.5, requires: ['pad-bridge'] },
  ],
  gusts: true,
  // The pack that howled all day comes for the fire.
  finale: { kind: 'wolves', packs: [1, 2], from: [{ x: 1.5, y: 14.5 }, { x: 14.5, y: 12.5 }, { x: 7.5, y: 12.5 }] },
  parSec: 390,
  // P1 optional sled (P1-6): parked in the cleared hollow west of the workshop, usable once
  // Workshop 1 is built. Off every mandatory path: no objective, pad or survivor depends on it,
  // and the scripted completion never touches it (tests/unit/product/sled.test.ts).
  sled: { id: 'sled-road', x: 1.5, y: 23.5, requires: ['pad-workshop-1'] },
};
