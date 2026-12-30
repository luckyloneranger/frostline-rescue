// CONTRACTS-FROZEN: only the integrator may change files in src/contracts/.
// Shared primitive types used by actions, events, snapshots and level data.

/** Fixed simulation step (spec 11.2): 50 ms / 20 Hz. */
export const SIM_TICK_MS = 50;
export const SIM_TICKS_PER_SECOND = 1000 / SIM_TICK_MS;
/** Maximum fixed steps the client may run per rendered frame (spec 11.2). */
export const MAX_CATCH_UP_STEPS = 5;

/** Current serialized state / snapshot schema version. */
export const STATE_SCHEMA_VERSION = 1;
/** Current level-data schema version. */
export const LEVEL_SCHEMA_VERSION = 1;

export type ResourceType = 'wood' | 'coal' | 'food' | 'scrap';
export const RESOURCE_TYPES: readonly ResourceType[] = ['wood', 'coal', 'food', 'scrap'];

/** Amount per resource. Missing keys mean 0. */
export type ResourceBag = Partial<Record<ResourceType, number>>;

export type BuildingType = 'furnace' | 'shelter' | 'workshop' | 'kitchen' | 'signalTower';
export const BUILDING_TYPES: readonly BuildingType[] = ['furnace', 'shelter', 'workshop', 'kitchen', 'signalTower'];

export type WorkerRole = 'stoker' | 'cook' | 'builder' | 'gatherer';
export const WORKER_ROLES: readonly WorkerRole[] = ['stoker', 'cook', 'builder', 'gatherer'];

/** Upgrades the player can pick after finishing a building (one of three offered). */
export type UpgradeId = 'coat' | 'pack' | 'boots' | 'shovel' | 'hands' | 'embers' | 'crew';
export const UPGRADE_IDS: readonly UpgradeId[] = ['coat', 'pack', 'boots', 'shovel', 'hands', 'embers', 'crew'];

/** Position in logical tile units (floating point; tile (x,y) spans [x, x+1)). */
export interface Vec2 {
  readonly x: number;
  readonly y: number;
}

/** Integer tile coordinate. Row-major index = y * width + x. */
export interface TileCoord {
  readonly x: number;
  readonly y: number;
}

/** Snow depth per tile, integer 0..3 (spec 5.4). */
export type SnowDepth = 0 | 1 | 2 | 3;
export const MAX_SNOW_DEPTH = 3;

export type GamePhase = 'playing' | 'blizzard' | 'won' | 'failed' | 'paused';

/** 'finale' is an ending other than the storm (see `LevelData.finale`); the game phase is still 'blizzard'. */
export type WeatherStage = 'calm' | 'forecast' | 'blizzard' | 'finale' | 'cleared';

export type SurvivorStatus =
  | 'hidden' // still under snow
  | 'stranded' // revealed, waiting for the player
  | 'warming' // player is holding position nearby (1.5 s)
  | 'following' // escorted by the player
  | 'separated' // stopped at nearest safe cleared tile, shows locator
  | 'resting' // in inner warm zone, recovering
  | 'worker' // available / assigned worker
  | 'collapsed'; // condition reached 0, can be re-warmed

export type FailureReason =
  | 'furnace-out' // furnace without fuel for the grace period during a blizzard
  | 'all-collapsed' // every active character collapsed outside the inner zone
  | 'objective-lost' // level-specific protected objective destroyed or lost
  | 'pack-won' // additive (wolf finale): the wolves put the fire out
  | 'left-behind' // additive (rescue finale): the storm landed with people still outside
  | 'swept'; // additive (sled finale): the avalanche caught the sled

/** Additive (wolves): what a wolf is doing. `caught` is final. */
export const WOLF_MODES = ['rest', 'stalk', 'crouch', 'leap', 'dizzy', 'home', 'caught'] as const;
export type WolfMode = (typeof WOLF_MODES)[number];
