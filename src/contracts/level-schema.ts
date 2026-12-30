// CONTRACTS-FROZEN: only the integrator may change files in src/contracts/.
// Level data and balance configuration types (spec 8/9/11.8). Levels are authored as data,
// validated against this versioned schema. All gameplay numbers live in BalanceConfig.
import type { BuildingType, ResourceBag, ResourceType, Vec2, WorkerRole } from './common';
import type { DomainEventType } from './events';

/**
 * Collision row legend: '.' ground, '#' rock/cliff, '~' water, 'x' blocked debris.
 * Snow row legend: '0'..'3' initial depth.
 */
export type CollisionChar = '.' | '#' | '~' | 'x';

export type LevelEntityDef =
  | {
      readonly kind: 'resource';
      readonly id: string;
      readonly x: number;
      readonly y: number;
      readonly resource: ResourceType;
      readonly amount: number;
      /** Mandatory resources count toward the 15% safety-margin check. */
      readonly mandatory: boolean;
    }
  | {
      readonly kind: 'survivor';
      readonly id: string;
      readonly x: number;
      readonly y: number;
      readonly condition: number;
      readonly mandatory: boolean;
      /** Optional pad/objective id that must complete before this survivor's signal is shown. */
      readonly signalAfter?: string;
    }
  | {
      readonly kind: 'clue';
      readonly id: string;
      readonly x: number;
      readonly y: number;
      readonly clue: 'signpost' | 'smoke' | 'footprints' | 'structure-edge' | 'campfire';
    };

export interface BuildPadDef {
  readonly id: string;
  readonly building: BuildingType;
  /** Building level this pad produces. */
  readonly level: number;
  readonly x: number;
  readonly y: number;
  readonly cost: ResourceBag;
  /** Pad or objective ids that must be complete before this pad unlocks. */
  readonly requires: readonly string[];
  /** Additive (Level 2): collision 'x' tiles this pad converts to ground when built (bridge repair). */
  readonly opensTiles?: readonly Vec2[];
}

export type ObjectiveDef =
  | { readonly id: string; readonly type: 'building'; readonly building: BuildingType; readonly level: number; readonly prerequisites: readonly string[]; readonly labelKey: string }
  | { readonly id: string; readonly type: 'rescue'; readonly count: number; readonly prerequisites: readonly string[]; readonly labelKey: string }
  | { readonly id: string; readonly type: 'storage'; readonly resource: ResourceType; readonly amount: number; readonly prerequisites: readonly string[]; readonly labelKey: string }
  | { readonly id: string; readonly type: 'assign'; readonly role: WorkerRole; readonly prerequisites: readonly string[]; readonly labelKey: string }
  /** Additive (Level 2): prepared meals in camp storage. */
  | { readonly id: string; readonly type: 'meals'; readonly count: number; readonly prerequisites: readonly string[]; readonly labelKey: string }
  | { readonly id: string; readonly type: 'survive-blizzard'; readonly prerequisites: readonly string[]; readonly labelKey: string };

export interface WeatherTimelineDef {
  /** Forecast starts when all of these objective ids are complete. */
  readonly forecastAfterObjectives: readonly string[];
  /** Seconds of forecast countdown before the blizzard begins. */
  readonly forecastSec: number;
  /** Blizzard finale length (30-60 s). */
  readonly blizzardSec: number;
  readonly severity: 'mild' | 'severe';
  /** Cleared tiles the wind re-covers with shallow snow during the finale. */
  readonly driftTiles: readonly Vec2[];
  /** Additive (Level 3): the finale reduces visibility (render-only, see SimSnapshot.visibilityFactor). */
  readonly whiteout?: boolean;
}

export interface TutorialTriggerDef {
  readonly id: string;
  /** Localisation key; text <= 8 words where possible. */
  readonly textKey: string;
  /** Shown when this event fires (or at level start if omitted). */
  readonly showOn?: DomainEventType;
  /** Additive: pad or objective ids that must be done before it can show. */
  readonly requires?: readonly string[];
  /** Hidden once the player demonstrates the action (event fires). */
  readonly completeOn: DomainEventType;
  /** World-space anchor for the prompt, if any. */
  readonly anchor?: Vec2;
}

/** Additive (Level 3): a remote heater. Lit once all `requires` ids are met and the camp furnace has fuel; uses furnace level 1 radii and burn. */
export interface HeaterDef {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly requires: readonly string[];
}

/** P1 additive (owner: product): a sled the player can attach (spec 6 "future level ingredients"). */
export interface SledDef {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  /** Pad or objective ids that must be complete before the sled can be attached. */
  readonly requires?: readonly string[];
}

/** P2 additive (FR-16): an authored portable heater pickup. Separate from the fixed station `HeaterDef`. */
export interface PortableHeaterDef {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  /** Pad or objective ids that must be complete before it can be picked up. */
  readonly requires?: readonly string[];
  /** Coal units it holds; burns at `BalanceConfig.portableHeater.burnPerSec`. Absent means the full duration. */
  readonly fuel?: number;
}

/** P2 additive (FR-17): a ground tile of fragile ice. Cracks as the player crosses it and breaks after enough crossings. */
export interface FragileIceDef {
  readonly id: string;
  /** Tile coordinates (floor of x, y). */
  readonly x: number;
  readonly y: number;
}

/** P2 additive (FR-17): a rectangle of tiles an avalanche covers with new snow after a warning. Tile coordinates. */
export interface AvalancheZoneDef {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface LevelData {
  readonly schemaVersion: number;
  readonly id: string;
  readonly nameKey: string;
  readonly width: number;
  readonly height: number;
  /** height rows of width chars, see CollisionChar. */
  readonly collision: readonly string[];
  /** height rows of width digits 0..3. */
  readonly snow: readonly string[];
  readonly playerSpawn: Vec2;
  /** Furnace position: camp centre for warm zones and deposits. */
  readonly camp: Vec2;
  readonly entities: readonly LevelEntityDef[];
  readonly pads: readonly BuildPadDef[];
  readonly objectives: readonly ObjectiveDef[];
  /** Objective ids required for completion. */
  readonly completionObjectives: readonly string[];
  readonly weather: WeatherTimelineDef;
  readonly tutorials: readonly TutorialTriggerDef[];
  readonly cameraBounds: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  /** Seed for the sim's deterministic RNG. */
  readonly rngSeed: number;
  /** Additive (Level 3): extra warm zones fuelled from the camp furnace's fuel. Absent means none. */
  readonly heaters?: readonly HeaterDef[];
  /** P1 additive (owner: product): optional sled. Absent means none, so existing state and checkpoints are unchanged. */
  readonly sled?: SledDef;
  /** Additive (rope loop): post the player's rope is tied to. Absent means no rope and unchanged state. */
  readonly rope?: Vec2;
  /** P2 additive (FR-16): portable heaters the player can pick up and place. Absent means none. */
  readonly portableHeaters?: readonly PortableHeaterDef[];
  /** P2 additive (FR-17): fragile ice tiles. Absent means none. */
  readonly fragileIce?: readonly FragileIceDef[];
  /** P2 additive (FR-17): avalanche zones. Absent means none. */
  readonly avalancheZones?: readonly AvalancheZoneDef[];
  /**
   * Additive (body heat, freezing survivors): how harsh the cold is outside the warm zones at any time,
   * as a multiple of `BalanceConfig.exposure`. Absent means cold only bites during the blizzard.
   */
  readonly exposure?: number;
  /** Additive (upgrade choice): finishing a building offers three upgrades. Absent means none. */
  readonly upgrades?: boolean;
  /** Additive (wolves): dens. A wolf stirs once every pad or objective in `requires` is done. Needs `rope`. */
  readonly wolves?: readonly WolfDef[];
  /** Additive (active blizzard): gusts blow the furnace down and drop coal out in the snow. */
  readonly gusts?: boolean;
  /** Additive (finales): how the level ends instead of the storm. Absent means the storm. */
  readonly finale?: FinaleDef;
  /** Additive (star goals): finish within this many seconds for the time star. Absent means no stars. */
  readonly parSec?: number;
  /** P2 additive (biomes): presentation biome id from `src/content/biomes.ts`. Render-only; absent means the default tundra. */
  readonly biome?: string;
}

/** Additive: the endings that replace the storm. */
export type FinaleDef =
  /** Packs run in from `from` and jump at the fire. Won once every wolf is roped, lost if the fire stays out. */
  | { readonly kind: 'wolves'; readonly packs: readonly number[]; readonly from: readonly Vec2[] }
  /** A lost party calls for help at `people`. Won when all are home, lost if the storm lands first. */
  | { readonly kind: 'rescue'; readonly people: readonly Vec2[]; readonly seconds: number }
  /** An avalanche sweeps up from below the camp and reaches `exit` after `seconds`. Won by driving the sled there with
   *  everyone aboard: people waiting along the way at `people` jump on as it passes. Lost if it catches anyone. */
  | { readonly kind: 'sled'; readonly exit: Vec2; readonly people: readonly Vec2[]; readonly seconds: number };
export type FinaleKind = FinaleDef['kind'];

export interface WolfDef extends Vec2 {
  readonly id: string;
  readonly requires: readonly string[];
}

export interface FurnaceLevelBalance {
  readonly innerRadius: number;
  readonly outerRadius: number;
  /** Coal consumed per simulated second. */
  readonly burnPerSec: number;
  readonly maxFuel: number;
}

export interface BalanceConfig {
  readonly player: {
    readonly moveSpeed: number; // tiles/sec (3)
    readonly deepSnowSpeedFactor: number; // 0.35
    readonly warmPathBonus: number; // 0.10
    readonly clearRadius: number; // 1.25 tiles
    /** Clear points per second by shovel level index (0 = level 1). */
    readonly clearPowerPerSec: readonly number[];
    readonly snowPointsPerLayer: number;
    readonly startCapacity: number; // 8
    /** Capacity by workshop level index (0 = no workshop). */
    readonly capacityByWorkshop: readonly number[];
    readonly followerCapacity: number; // 3
    readonly conditionMax: number; // 100
    readonly collisionRadius: number;
  };
  readonly cold: {
    readonly mildLossPerSec: number; // 1
    readonly severeLossPerSec: number; // 3
    readonly innerRecoveryPerSec: number; // 8
  };
  readonly rescue: {
    readonly interactRadius: number;
    readonly warmHoldSec: number; // 1.5
    readonly recoverySec: number;
    readonly separationDistance: number;
  };
  readonly camp: {
    readonly depositSec: number; // 0.4
    readonly buildConfirmSec: number; // 0.8
    readonly buildAssembleSec: number; // 1-2
    readonly builderConfirmFactor: number;
  };
  readonly furnace: {
    /** Index 0 = unbuilt (campfire); 1..3 = furnace levels. */
    readonly levels: readonly FurnaceLevelBalance[];
    readonly lowFuelThresholds: readonly number[]; // [0.3, 0.15, 0.05]
    readonly shrinkSec: number; // 5
    readonly blizzardBurnMultiplier: number;
    readonly outGraceSec: number; // 15
  };
  readonly workers: {
    readonly stokerCoalPerSec: number;
    readonly cookMealSec: number;
    readonly gathererTripSec: number;
  };
  readonly safetyMargin: number; // 0.15
  /** P1 additive (owner: product): sled tuning. Required only by levels that define `sled`. */
  readonly sled?: SledBalance;
  /** P2 additive (FR-16): portable heater tuning. Required only by levels that define `portableHeaters`. */
  readonly portableHeater?: PortableHeaterBalance;
  /** P2 additive (FR-17): hazard tuning. Required only by levels that define `fragileIce` or `avalancheZones`. */
  readonly hazards?: HazardBalance;
  /** Additive: required only by levels that define `exposure`. */
  readonly exposure?: ExposureBalance;
  /** Additive: required only by levels that define `wolves`. */
  readonly wolves?: WolfBalance;
  /** Additive: required only by levels that define `finale`. */
  readonly finale?: FinaleBalance;
  /** Additive: required only by levels with `gusts`. */
  readonly gusts?: GustBalance;
}

export interface WolfBalance {
  /** It notices a player this near (tiles). */
  readonly sightRadius: number;
  readonly stalkSpeed: number;
  /** Warning time before the leap. */
  readonly crouchSec: number;
  readonly leapSpeed: number;
  readonly leapTiles: number;
  /** How long a missed leap leaves it helpless. */
  readonly dizzySec: number;
  /** Quiet time in its den after a bite or a chase. */
  readonly restSec: number;
  /** Warmth the player loses to a bite. */
  readonly biteLoss: number;
}

export interface FinaleBalance {
  /** Wolves: the crew stokes the fire up to at least this share of full before the pack comes. */
  readonly startFuel: number;
  readonly runSpeed: number;
  /** How far outside the camp the wolves circle, how fast, and how long before one jumps at the fire. */
  readonly ringGap: number;
  readonly prowlSpeed: number;
  readonly prowlSec: number;
  /** Share of a full furnace each wolf that reaches the fire scatters; half of it can be picked up again. */
  readonly raidLoss: number;
  /** Rest after a raid: the moment to rope it. */
  readonly windedSec: number;
  /** The next pack comes after this long even if the last is not all roped. */
  readonly packGapSec: number;
  /** Sled: time before the avalanche reaches the camp. */
  readonly headStartSec: number;
  /** Sled speed on cleared ground and through snow (tiles per second), and how wide it ploughs. */
  readonly sledSpeed: number;
  readonly sledSnowSpeed: number;
  /** Radians per second: a fast sled needs quicker steering than one being hauled. */
  readonly sledTurnRate: number;
  readonly ploughRadius: number;
}

export interface GustBalance {
  readonly firstSec: number;
  readonly everySec: number;
  /** No gust this close to the end of the storm. */
  readonly quietEndSec: number;
  /** Share of a full furnace each gust takes. */
  readonly fuelLoss: number;
}

/** Additive: the constant cold, used by levels that define `exposure`. */
export interface ExposureBalance {
  /** Warmth the player loses per second away from every warm zone. */
  readonly playerLossPerSec: number;
  /** In a storm the harsher of the two losses applies, times this, so a blizzard always bites harder. */
  readonly stormFactor: number;
  /** Multiplies every warmth loss of the player (1 = none; the coat upgrade lowers it). */
  readonly playerLossFactor: number;
  /** Warmth a buried or stranded survivor loses per second once they call for help. */
  readonly strandedLossPerSec: number;
  /** Warming up a survivor who has frozen takes this many times longer. */
  readonly frozenHoldFactor: number;
  /** Seconds the player lies in the snow before the crew brings them home, and their warmth on waking. */
  readonly blackoutSec: number;
  readonly wakeCondition: number;
  /** Below this warmth the player is in danger. */
  readonly chilledBelow: number;
}

/** P2 additive (FR-17): environmental hazard tuning. */
export interface HazardBalance {
  /** Crossings (leaving an ice tile) after which it breaks. At least 2, so there is always a warning stage. */
  readonly iceCrossingsToBreak: number;
  /** Seconds between the avalanche warning and the fall. At least 3 so the player can avoid it. */
  readonly avalancheWarningSec: number;
  /** The warning starts when the player is within this many tiles of the zone. */
  readonly avalancheTriggerRadius: number;
  /** Snow depth (1..3) the fall leaves on every open tile of the zone. */
  readonly avalancheSnowDepth: number;
  /** Condition lost by a player still inside the zone when it falls (never collapses them). */
  readonly avalancheBuriedLoss: number;
}

/** P2 additive (FR-16): a placed portable heater warms a temporary zone until its duration or fuel runs out. */
export interface PortableHeaterBalance {
  readonly innerRadius: number;
  readonly outerRadius: number;
  /** Longest a placed heater burns (simulated seconds). */
  readonly durationSec: number;
  /** Coal units burned per second of its own fuel (see `PortableHeaterDef.fuel`). */
  readonly burnPerSec: number;
}

/** P1 additive: a sled raises carrying capacity but reduces turning speed (spec 6). */
export interface SledBalance {
  /** Extra carrying capacity while the sled is attached. */
  readonly capacityBonus: number;
  /** Maximum heading change while attached, radians per simulated second. */
  readonly turnRateRadPerSec: number;
  /** Movement speed multiplier while attached (1 = unchanged). */
  readonly speedFactor: number;
}
