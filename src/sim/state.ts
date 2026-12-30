// Mutable, serializable simulation state (spec 11.5). No functions, Phaser refs or DOM objects.
import {
  BUILDING_TYPES,
  STATE_SCHEMA_VERSION,
  type BuildingType,
  type FailureReason,
  type GamePhase,
  type LevelData,
  type ResourceBag,
  type ResourceType,
  type SurvivorStatus,
  type UpgradeId,
  type WeatherStage,
  type WolfMode,
  type WorkerRole,
} from '../contracts';
import { normalizeSeed } from './rng';

export interface MutVec2 {
  x: number;
  y: number;
}

export interface PlayerState {
  pos: MutVec2;
  facing: MutVec2;
  /** Current movement intent from input, components in [-1, 1]. */
  intent: MutVec2;
  condition: number;
  collapsed: boolean;
  inventory: ResourceBag;
  capacity: number;
  shovelLevel: number;
  /** Accumulated clearing points per tile index (partial layers). */
  clearProgress: Record<string, number>;
  /** P1 additive: absent for levels without a sled, so existing checkpoints stay byte-identical. */
  sled?: SledState;
  /** Additive (rope levels only): flat x, y pairs of the rope trail since leaving camp. */
  rope?: { trail: number[] };
  /** Additive (body heat): ticks since blacking out in the cold; absent while standing. */
  blackoutTicks?: number;
}

/** P2 additive (FR-16): one picked-up portable heater. Entries are created on first pickup only. */
export interface PortableHeaterState {
  id: string;
  status: 'carried' | 'placed' | 'expired';
  /** Where it was placed (only while placed or after expiry). */
  x?: number;
  y?: number;
  /** Ticks of warmth left (full lifetime while carried). */
  ticksLeft: number;
}

/** P2 additive (FR-17): hazard state. Created the first time the player steps on ice or nears an avalanche zone. */
export interface HazardState {
  /** Tile index of the ice tile the player is standing on, if any. */
  onIce?: number;
  /** Completed crossings per ice id (only ids that have been crossed). */
  crossings: Record<string, number>;
  /** Tile indices of broken ice (sorted ascending). */
  broken: number[];
  /** Avalanche zones that have warned or fallen, by id. */
  avalanches: Record<string, { phase: 'warning' | 'fallen'; ticksLeft: number }>;
}

/** P1 additive (owner: product): sled state. Created only for levels with a sled. */
export interface SledState {
  attached: boolean;
  /** Heading in radians, used to limit turning while attached. */
  headingRad: number;
}

export interface SurvivorState {
  id: string;
  pos: MutVec2;
  status: SurvivorStatus;
  condition: number;
  role: WorkerRole | null;
  /** Ticks spent in current timed status (warming / resting / job). */
  timerTicks: number;
  /** Additive (freezing survivors): 'ice' while frozen, 'thawed' once warmed up again. */
  froze?: 'ice' | 'thawed';
}

export interface ResourceNodeState {
  id: string;
  pos: MutVec2;
  resource: ResourceType;
  remaining: number;
  revealed: boolean;
}

export interface PadState {
  id: string;
  /** Ticks the player has stood on the pad while affordable. */
  confirmTicks: number;
  /** Remaining assembly ticks; null when not building. */
  assembleTicks: number | null;
  built: boolean;
}

export interface CampState {
  storage: ResourceBag;
  buildings: Record<BuildingType, number>;
  fuel: number;
  meals: number;
  /** Ticks into the current deposit (0.4 s). */
  depositTicks: number;
  /** Ticks since fuel hit 0 (warm zone shrink + failure grace). */
  fuelOutTicks: number;
  /** Highest low-fuel threshold index already announced. */
  lowFuelAnnounced: number;
  /** Resources spent on builds (for invariant accounting). */
  spent: ResourceBag;
  pads: PadState[];
}

export interface WeatherState {
  stage: WeatherStage;
  /** Ticks remaining in the current stage (forecast/blizzard), else 0. */
  ticksRemaining: number;
}

export interface ObjectiveState {
  id: string;
  complete: boolean;
}

export interface TutorialState {
  active: string[];
  completed: string[];
}

export interface GameState {
  version: number;
  tick: number;
  levelId: string;
  phase: GamePhase;
  /** Phase to return to on RESUME. */
  resumePhase: GamePhase;
  rngSeed: number;
  rngState: number;
  weather: WeatherState;
  player: PlayerState;
  survivors: SurvivorState[];
  resources: ResourceNodeState[];
  camp: CampState;
  snow: Uint8Array;
  objectives: ObjectiveState[];
  tutorial: TutorialState;
  failure: FailureReason | null;
  /** Additive (Level 2): row-major tile indices opened by pads with opensTiles. Absent means none. */
  openedTiles?: number[];
  /** P2 additive (FR-16): created on the first portable heater pickup, so other runs keep identical state. */
  portableHeaters?: PortableHeaterState[];
  /** P2 additive (FR-17): created on first use, so other runs keep identical state. */
  hazards?: HazardState;
  /** Additive (upgrade choice): created when the first building is finished. */
  upgrades?: { owned: UpgradeId[]; offer: UpgradeId[]; pending: number };
  /** Additive (finales): created when an ending other than the storm starts. `packs` sent so far, `since` ticks after the last, `early` wolves roped before it. */
  finale?: { ticks: number; packs: number; since: number; early: number };
  /** Additive (wolves): present only on levels that define them. */
  wolves?: WolfState[];
}

export interface WolfState {
  id: string;
  x: number;
  y: number;
  face: MutVec2;
  mode: WolfMode;
  /** Ticks in the current mode. */
  ticks: number;
  /** Direction of the coming leap, fixed while crouching. */
  dir?: MutVec2;
  /** Additive (wolf finale): the coming leap is at the fire, not at the player. */
  raid?: true;
}

function wolvesOf(level: LevelData): Pick<GameState, 'wolves'> {
  if (!level.wolves || level.wolves.length === 0) return {};
  return { wolves: level.wolves.map((d) => ({ id: d.id, x: d.x, y: d.y, face: { x: 0, y: 1 }, mode: 'rest', ticks: 0 })) };
}

function emptyBuildings(): Record<BuildingType, number> {
  const out = {} as Record<BuildingType, number>;
  for (const b of BUILDING_TYPES) out[b] = 0;
  return out;
}

/** Build the initial state from authored level data. Deterministic. */
export function createInitialState(level: LevelData, startCapacity: number, conditionMax: number, seed?: number): GameState {
  const snow = new Uint8Array(level.width * level.height);
  for (let y = 0; y < level.height; y++) {
    const row = level.snow[y] ?? '';
    for (let x = 0; x < level.width; x++) {
      const d = Number(row[x] ?? '0');
      snow[y * level.width + x] = Number.isInteger(d) && d >= 0 && d <= 3 ? d : 0;
    }
  }
  const rngSeed = normalizeSeed(seed ?? level.rngSeed);
  const survivors: SurvivorState[] = [];
  const resources: ResourceNodeState[] = [];
  for (const e of level.entities) {
    if (e.kind === 'survivor') {
      survivors.push({ id: e.id, pos: { x: e.x, y: e.y }, status: 'hidden', condition: e.condition, role: null, timerTicks: 0 });
    } else if (e.kind === 'resource') {
      resources.push({ id: e.id, pos: { x: e.x, y: e.y }, resource: e.resource, remaining: e.amount, revealed: false });
    }
  }
  return {
    version: STATE_SCHEMA_VERSION,
    tick: 0,
    levelId: level.id,
    phase: 'playing',
    resumePhase: 'playing',
    rngSeed,
    rngState: rngSeed,
    weather: { stage: 'calm', ticksRemaining: 0 },
    player: {
      pos: { x: level.playerSpawn.x, y: level.playerSpawn.y },
      facing: { x: 0, y: 1 },
      intent: { x: 0, y: 0 },
      condition: conditionMax,
      collapsed: false,
      inventory: {},
      capacity: startCapacity,
      shovelLevel: 1,
      clearProgress: {},
    },
    survivors,
    resources,
    camp: {
      storage: {},
      buildings: emptyBuildings(),
      fuel: 0,
      meals: 0,
      depositTicks: 0,
      fuelOutTicks: 0,
      lowFuelAnnounced: -1,
      spent: {},
      pads: level.pads.map((p) => ({ id: p.id, confirmTicks: 0, assembleTicks: null, built: false })),
    },
    snow,
    objectives: level.objectives.map((o) => ({ id: o.id, complete: false })),
    tutorial: { active: [], completed: [] },
    failure: null,
    ...wolvesOf(level),
  };
}
