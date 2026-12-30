// CONTRACTS-FROZEN: only the integrator may change files in src/contracts/.
// Immutable render snapshot produced at the end of every fixed step (spec 11.3 step 14).
// Phaser and UI read ONLY this; they never mutate simulation state.
import type {
  BuildingType,
  FailureReason,
  GamePhase,
  ResourceBag,
  ResourceType,
  SurvivorStatus,
  UpgradeId,
  Vec2,
  WeatherStage,
  WolfMode,
  WorkerRole,
} from './common';
import type { DomainEvent } from './events';
import type { FinaleKind } from './level-schema';

export interface PlayerSnapshot {
  readonly position: Vec2;
  /** Unit facing vector. */
  readonly facing: Vec2;
  readonly moving: boolean;
  readonly condition: number;
  readonly collapsed: boolean;
  readonly inventory: ResourceBag;
  readonly carried: number;
  readonly capacity: number;
  readonly shovelLevel: number;
}

/** Why an assigned (or unassigned) worker is not working right now. */
export type WorkerIdleReason =
  | 'noJob' | 'noFurnace' | 'noCoal' | 'furnaceFull' | 'noKitchen' | 'noFood'
  | 'needsSupplies' | 'siteTooFar' | 'nothingToBuild' | 'nothingNearby';

export interface WorkerWork {
  /** null while there is work to do. */
  readonly idle: WorkerIdleReason | null;
  readonly carrying: ResourceType | null;
  /** What the worker faces while working. */
  readonly focus: Vec2;
  /** True once the worker has reached the place where this moment of the job happens. */
  readonly atSpot: boolean;
}

export interface SurvivorSnapshot {
  readonly id: string;
  readonly position: Vec2;
  readonly status: SurvivorStatus;
  readonly condition: number;
  readonly role: WorkerRole | null;
  /** 0..1 progress for warming / resting, else 0. */
  readonly progress: number;
  /** Additive (levels with `exposure`): set while they wait for rescue. `left` is 1 (warm) to 0 (frozen). */
  readonly freeze?: { readonly left: number; readonly frozen: boolean };
  /** Additive (levels with `exposure`): they froze before anyone reached them. */
  readonly reachedTooLate?: true;
  /** Additive: only for status 'worker'. */
  readonly work?: WorkerWork;
}

export interface ResourceSnapshot {
  readonly id: string;
  readonly position: Vec2;
  readonly resource: ResourceType;
  readonly remaining: number;
  readonly revealed: boolean;
}

export interface ClueSnapshot {
  readonly id: string;
  readonly position: Vec2;
  readonly clue: string;
}

export type PadState = 'locked' | 'unaffordable' | 'affordable' | 'confirming' | 'building' | 'built';

export interface PadSnapshot {
  readonly id: string;
  readonly building: BuildingType;
  readonly level: number;
  readonly position: Vec2;
  readonly cost: ResourceBag;
  readonly state: PadState;
  /** 0..1 confirm-ring or assembly progress. */
  readonly progress: number;
}

export interface CampSnapshot {
  readonly position: Vec2;
  readonly storage: ResourceBag;
  readonly buildings: Readonly<Record<BuildingType, number>>;
  readonly fuel: number;
  readonly maxFuel: number;
  readonly innerRadius: number;
  readonly outerRadius: number;
  readonly meals: number;
  readonly pads: readonly PadSnapshot[];
}

/** Additive (Level 3): a remote heater's warm zone (present only for levels with heaters). */
export interface HeaterSnapshot {
  readonly id: string;
  readonly position: Vec2;
  readonly lit: boolean;
  readonly innerRadius: number;
  readonly outerRadius: number;
}

/** P2 additive (FR-16): a portable heater. Present only for levels that define portable heaters. */
export interface PortableHeaterSnapshot {
  readonly id: string;
  /** Authored spot, the player's position while carried, or where it was placed. */
  readonly position: Vec2;
  readonly status: 'available' | 'locked' | 'carried' | 'placed' | 'expired';
  /** Seconds of warmth left once placed (full lifetime before placing). */
  readonly remainingSec: number;
  readonly durationSec: number;
  readonly innerRadius: number;
  readonly outerRadius: number;
}

/** P2 additive (FR-17): hazard views. Present only for levels that define hazards. */
export type IceStage = 'intact' | 'cracked' | 'critical' | 'broken';
export interface FragileIceSnapshot {
  readonly id: string;
  /** Tile centre. */
  readonly position: Vec2;
  readonly stage: IceStage;
  readonly crossings: number;
  /** Crossings left before it breaks (0 once broken). */
  readonly crossingsLeft: number;
}
export interface AvalancheSnapshot {
  readonly id: string;
  /** Tile rectangle. */
  readonly rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly phase: 'idle' | 'warning' | 'fallen';
  /** Seconds until the fall while warning, else 0. */
  readonly remainingSec: number;
}
export interface HazardsSnapshot {
  readonly ice: readonly FragileIceSnapshot[];
  readonly avalanches: readonly AvalancheSnapshot[];
}

/** Additive (wolves): one wolf that is awake. */
export interface WolfSnapshot {
  readonly id: string;
  readonly position: Vec2;
  readonly facing: Vec2;
  readonly mode: WolfMode;
}

/** P1 additive (owner: product): sled view. Present only for levels that define a sled. */
export interface SledSnapshot {
  readonly id: string;
  /** World position when unattached; follows the player when attached. */
  readonly position: Vec2;
  readonly attached: boolean;
  /** Attachable now (requirements met and not attached). */
  readonly available: boolean;
  /** Current sled heading in radians (0 = +x). */
  readonly headingRad: number;
  readonly capacityBonus: number;
}

export interface WeatherSnapshot {
  readonly stage: WeatherStage;
  readonly severity: 'mild' | 'severe';
  /** Seconds until blizzard during forecast, else null. */
  readonly countdownSec: number | null;
  /** Seconds remaining in blizzard, else null. */
  readonly blizzardRemainingSec: number | null;
}

export interface ObjectiveSnapshot {
  readonly id: string;
  readonly labelKey: string;
  readonly complete: boolean;
  readonly available: boolean;
  readonly progress: number;
  readonly target: number;
}

export interface FinaleSnapshot {
  readonly kind: FinaleKind;
  /** Under way now. */
  readonly active: boolean;
  /** Sled: the countdown is over but the player has to come to the fire first. */
  readonly waiting: boolean;
  /** Wolves to rope, people to bring home or people to pick up, and how many are done. 0 before it starts. */
  readonly total: number;
  readonly done: number;
  /** Rescue: seconds until the storm lands, and the full time. */
  readonly secondsLeft: number | null;
  readonly seconds: number | null;
  /** Sled: the gate to reach, and the edge of the avalanche (everything with a larger y is buried). */
  readonly exit: Vec2 | null;
  readonly front: number | null;
}

export interface TutorialSnapshot {
  readonly activePromptIds: readonly string[];
  readonly completedPromptIds: readonly string[];
}

export interface SimSnapshot {
  readonly schemaVersion: number;
  readonly levelId: string;
  readonly tick: number;
  readonly timeSec: number;
  readonly phase: GamePhase;
  readonly width: number;
  readonly height: number;
  /** Row-major snow depth 0..3 (copy). */
  readonly snow: readonly number[];
  readonly player: PlayerSnapshot;
  readonly survivors: readonly SurvivorSnapshot[];
  readonly resources: readonly ResourceSnapshot[];
  readonly clues: readonly ClueSnapshot[];
  readonly camp: CampSnapshot;
  readonly weather: WeatherSnapshot;
  readonly objectives: readonly ObjectiveSnapshot[];
  readonly tutorial: TutorialSnapshot;
  readonly failure: { readonly reason: FailureReason } | null;
  readonly checkpointAvailable: boolean;
  /** Events emitted during the step that produced this snapshot. */
  readonly events: readonly DomainEvent[];
  /** Additive (Level 3): remote heaters; omitted for levels without heaters. */
  readonly heaters?: readonly HeaterSnapshot[];
  /** Additive (Level 3): render-only visibility 0..1 (1 = clear); omitted for levels without a whiteout. */
  readonly visibilityFactor?: number;
  /** P1 additive (owner: product): sled; omitted for levels without a sled. */
  readonly sled?: SledSnapshot;
  /** Additive (rope loop): the post and the flat x, y trail; omitted for levels without a rope. */
  readonly rope?: { readonly post: Vec2; readonly trail: readonly number[] };
  /** P2 additive (FR-16): portable heaters; omitted for levels without them. */
  readonly portableHeaters?: readonly PortableHeaterSnapshot[];
  /** P2 additive (FR-17): hazards; omitted for levels without them. */
  readonly hazards?: HazardsSnapshot;
  /** Additive (levels with `exposure`): whether the player is losing warmth now, and in danger. */
  readonly cold?: { readonly losing: boolean; readonly danger: boolean };
  /** Additive (levels with `upgrades`): what is owned, and the choice waiting for the player (null when none). */
  readonly upgrades?: { readonly owned: readonly UpgradeId[]; readonly offer: readonly UpgradeId[] | null };
  /** Additive (finales): only for levels with an ending other than the storm. */
  readonly finale?: FinaleSnapshot;
  /** Additive: wolves that are awake; omitted for levels without wolves. */
  readonly wolves?: readonly WolfSnapshot[];
}

/** Serialized checkpoint. `data` is the canonical serializer output; `hash` its FNV-1a hex. */
export interface Checkpoint {
  readonly schemaVersion: number;
  readonly levelId: string;
  readonly tick: number;
  readonly data: string;
  readonly hash: string;
}
