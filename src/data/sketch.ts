// Compact level authoring for levels 5 and up: one drawing holds terrain, snow and every object, and an
// ordered goal list becomes the pads and objectives. The result is ordinary LevelData, checked by the
// same validator as the hand-written levels.
//
// Terrain:  # rock   ~ water   x debris (a bridge opens it)   0-3 ground with that much snow
// Objects (they stand on the snow depth of the nearest digit in their row):
//   @ spawn   C camp and furnace   R rope post   L sled   H portable heater   J station heater
//   W K S F wood, coal, scrap, food that the level needs      w k s f the same as optional caches
//   P survivor   V wolf den   i fragile ice   ! signpost   ^ smoke   " footprints
//   O shelter   T workshop   U workshop 2   Q kitchen   Y signal tower   B bridge
import { LEVEL_SCHEMA_VERSION, type AvalancheZoneDef, type BuildPadDef, type BuildingType, type FinaleDef, type LevelData, type LevelEntityDef, type ObjectiveDef, type ResourceBag, type ResourceType, type TutorialTriggerDef, type Vec2 } from '../contracts';

export type Goal =
  | 'furnace1' | 'furnace2' | 'furnace3' | 'shelter' | 'workshop1' | 'workshop2' | 'kitchen' | 'tower' | 'bridge' | 'cook'
  | `rescue:${number}` | `coal:${number}` | `meals:${number}`;

export interface Sketch {
  readonly n: number;
  readonly map: readonly string[];
  /** Amounts in reading order (row by row), one per letter in the map. */
  readonly wood: readonly number[];
  readonly coal: readonly number[];
  readonly scrap: readonly number[];
  readonly food?: readonly number[];
  /** Survivors in reading order: id suffix, starting warmth and, if set, the goal that reveals them. */
  readonly people: readonly (readonly [name: string, condition: number, after?: Goal])[];
  /** Done in order: each one unlocks the next. */
  readonly goals: readonly Goal[];
  /** Goal that wakes each wolf, in reading order. */
  readonly wolves?: readonly Goal[];
  /** Goal after which the portable heaters can be taken. */
  readonly heatersAfter?: Goal;
  readonly sledAfter?: Goal;
  readonly avalanches?: readonly (readonly [x: number, y: number, width: number, height: number])[];
  readonly drift: readonly (readonly [x: number, y: number])[];
  readonly storm: { readonly forecastSec: number; readonly blizzardSec: number; readonly severity: 'mild' | 'severe'; readonly whiteout?: boolean };
  /** How the level ends instead of the storm. */
  readonly finale?: FinaleDef;
  readonly exposure: number;
  readonly parSec: number;
  readonly biome?: string;
  readonly tutorials?: readonly TutorialTriggerDef[];
}

const BUILD: Readonly<Record<string, { building: BuildingType; level: number; mark: string; cost: ResourceBag; labelKey: string }>> = {
  furnace1: { building: 'furnace', level: 1, mark: 'C', cost: { wood: 4, coal: 2 }, labelKey: 'obj.furnace1' },
  furnace2: { building: 'furnace', level: 2, mark: 'C', cost: { wood: 6, coal: 3, scrap: 2 }, labelKey: 'l3.obj.furnace2' },
  furnace3: { building: 'furnace', level: 3, mark: 'C', cost: { wood: 8, coal: 4, scrap: 4 }, labelKey: 'trek.obj.furnace3' },
  shelter: { building: 'shelter', level: 1, mark: 'O', cost: { wood: 5, scrap: 2 }, labelKey: 'obj.shelter1' },
  workshop1: { building: 'workshop', level: 1, mark: 'T', cost: { wood: 5, scrap: 2 }, labelKey: 'obj.workshop1' },
  workshop2: { building: 'workshop', level: 2, mark: 'U', cost: { wood: 8, scrap: 5 }, labelKey: 'obj2.workshop2' },
  kitchen: { building: 'kitchen', level: 1, mark: 'Q', cost: { wood: 4 }, labelKey: 'obj2.kitchen' },
  tower: { building: 'signalTower', level: 1, mark: 'Y', cost: { wood: 5, scrap: 3 }, labelKey: 'l3.obj.tower' },
  bridge: { building: 'shelter', level: 1, mark: 'B', cost: { wood: 6, scrap: 3 }, labelKey: 'obj2.bridge' },
};
const RES: Readonly<Record<string, ResourceType>> = { W: 'wood', K: 'coal', S: 'scrap', F: 'food' };
const CLUE = { '!': 'signpost', '^': 'smoke', '"': 'footprints' } as const;

export const goalId = (g: Goal): string => `obj-${g.replace(':', '-')}`;

function objective(g: Goal, prerequisites: readonly string[]): ObjectiveDef {
  const id = goalId(g);
  const [kind, num] = g.split(':') as [string, string | undefined];
  const n = Number(num);
  if (kind === 'rescue') return { id, type: 'rescue', count: n, prerequisites, labelKey: `trek.obj.rescue${n}` };
  if (kind === 'coal') return { id, type: 'storage', resource: 'coal', amount: n, prerequisites, labelKey: `trek.obj.coal${n}` };
  if (kind === 'meals') return { id, type: 'meals', count: n, prerequisites, labelKey: `trek.obj.meals${n}` };
  if (kind === 'cook') return { id, type: 'assign', role: 'cook', prerequisites, labelKey: 'obj2.cook' };
  const b = BUILD[kind]!;
  return { id, type: 'building', building: b.building, level: b.level, prerequisites, labelKey: b.labelKey };
}

export function sketchLevel(s: Sketch): LevelData {
  const id = `level-${s.n}`;
  const width = s.map[0]!.length;
  const at = new Map<string, Vec2[]>();
  const snow: string[] = [];
  const collision = s.map.map((row, y) => {
    let line = '';
    let depth = '';
    for (let x = 0; x < width; x++) {
      const c = row[x] ?? '#';
      const solid = c === '#' || c === '~' || c === 'x';
      line += solid ? c : '.';
      let d = '0';
      for (let r = 0; !solid && r < width; r++) {
        const near = [row[x - r], row[x + r]].find((q) => q !== undefined && q >= '0' && q <= '3');
        if (near) { d = near; break; }
      }
      depth += c === 'i' ? '0' : d;
      if (!solid && !(c >= '0' && c <= '3')) at.set(c, [...(at.get(c) ?? []), { x: x + 0.5, y: y + 0.5 }]);
    }
    if (row.length !== width) throw new Error(`${id}: row ${y} is ${row.length} wide, not ${width}`);
    snow.push(depth);
    return line;
  });
  const all = (mark: string): readonly Vec2[] => at.get(mark) ?? [];
  const one = (mark: string): Vec2 => {
    const p = all(mark)[0];
    if (!p) throw new Error(`${id}: no ${mark} on the map`);
    return p;
  };

  const entities: LevelEntityDef[] = [{ kind: 'clue', id: 'clue-campfire', ...one('C'), clue: 'campfire' }];
  for (const [mark, clue] of Object.entries(CLUE)) all(mark).forEach((p, i) => entities.push({ kind: 'clue', id: `clue-${clue}-${i + 1}`, ...p, clue }));
  for (const [mark, resource] of Object.entries(RES)) {
    const amounts = s[resource] ?? [];
    const spots = all(mark);
    if (amounts.length !== spots.length) throw new Error(`${id}: ${spots.length} ${resource} piles but ${amounts.length} amounts`);
    spots.forEach((p, i) => entities.push({ kind: 'resource', id: `${resource}-${i + 1}`, ...p, resource, amount: amounts[i]!, mandatory: true }));
    all(mark.toLowerCase()).forEach((p, i) => entities.push({ kind: 'resource', id: `${resource}-cache-${i + 1}`, ...p, resource, amount: 3, mandatory: false }));
  }
  if (all('P').length !== s.people.length) throw new Error(`${id}: ${all('P').length} survivors drawn, ${s.people.length} named`);
  s.people.forEach(([name, condition, after], i) =>
    entities.push({ kind: 'survivor', id: `survivor-${name}`, ...all('P')[i]!, condition, mandatory: true, ...(after ? { signalAfter: goalId(after) } : {}) }));

  const pads: BuildPadDef[] = [];
  const objectives: ObjectiveDef[] = [];
  let before: string[] = [];
  for (const g of s.goals) {
    const b = BUILD[g];
    if (b) {
      const opens = g === 'bridge' ? { opensTiles: s.map.flatMap((row, y) => [...row].flatMap((c, x) => (c === 'x' ? [{ x, y }] : []))) } : {};
      pads.push({ id: `pad-${g}`, building: b.building, level: b.level, ...one(b.mark), cost: b.cost, requires: before, ...opens });
    }
    objectives.push(objective(g, before));
    before = [goalId(g)];
  }
  const goalIds = objectives.map((o) => o.id);
  objectives.push({ id: 'obj-survive', type: 'survive-blizzard', prerequisites: before, labelKey: 'obj.survive' });

  const dens = all('V');
  if (dens.length !== (s.wolves?.length ?? 0)) throw new Error(`${id}: ${dens.length} dens, ${s.wolves?.length ?? 0} wolves`);
  const zones: AvalancheZoneDef[] = (s.avalanches ?? []).map(([x, y, w, h], i) => ({ id: `avalanche-${i + 1}`, x, y, width: w, height: h }));
  const ice = all('i').map((p, i) => ({ id: `ice-${i + 1}`, x: Math.floor(p.x), y: Math.floor(p.y) }));
  const heaters = all('J').map((p, i) => ({ id: `station-${i + 1}`, ...p, requires: ['pad-tower'] }));
  const portable = all('H').map((p, i) => ({ id: `heater-${i + 1}`, ...p, requires: s.heatersAfter ? [goalId(s.heatersAfter)] : [], fuel: 4.5 }));
  const sled = all('L')[0];

  return {
    schemaVersion: LEVEL_SCHEMA_VERSION,
    id,
    nameKey: `level${s.n}.name`,
    ...(s.biome ? { biome: s.biome } : {}),
    width,
    height: s.map.length,
    collision,
    snow,
    playerSpawn: one('@'),
    camp: one('C'),
    rope: one('R'),
    entities,
    pads,
    objectives,
    completionObjectives: [...goalIds, 'obj-survive'],
    weather: {
      forecastAfterObjectives: goalIds,
      forecastSec: s.storm.forecastSec,
      blizzardSec: s.storm.blizzardSec,
      severity: s.storm.severity,
      driftTiles: s.drift.map(([x, y]) => ({ x, y })),
      ...(s.storm.whiteout ? { whiteout: true } : {}),
    },
    tutorials: s.tutorials ?? [],
    cameraBounds: { x: 0, y: 0, width, height: s.map.length },
    rngSeed: 20270100 + s.n,
    exposure: s.exposure,
    upgrades: true,
    ...(dens.length > 0 ? { wolves: dens.map((p, i) => ({ id: `wolf-${i + 1}`, ...p, requires: [goalId(s.wolves![i]!)] })) } : {}),
    gusts: true,
    parSec: s.parSec,
    ...(s.finale ? { finale: s.finale } : {}),
    ...(sled ? { sled: { id: 'sled', ...sled, requires: [goalId(s.sledAfter ?? 'furnace1')] } } : {}),
    ...(heaters.length > 0 ? { heaters } : {}),
    ...(portable.length > 0 ? { portableHeaters: portable } : {}),
    ...(ice.length > 0 ? { fragileIce: ice } : {}),
    ...(zones.length > 0 ? { avalancheZones: zones } : {}),
  };
}
