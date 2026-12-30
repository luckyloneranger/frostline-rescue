// CONTRACTS-FROZEN: only the integrator may change files in src/contracts/.
// Domain events emitted by the simulation (spec 11.7). Rendering, audio, tutorials and
// telemetry subscribe to these; they MUST NOT infer one-time events by diffing state.
import type {
  BuildingType,
  FailureReason,
  ResourceBag,
  ResourceType,
  SnowDepth,
  UpgradeId,
  WorkerRole,
} from './common';
import type { FinaleKind } from './level-schema';
import type { ActionRejectReason, GameActionType } from './actions';

interface EventBase {
  /** Simulation tick on which the event happened. */
  readonly tick: number;
}

export type DomainEvent = EventBase &
  (
    | { readonly type: 'SnowDepthReduced'; readonly x: number; readonly y: number; readonly depth: SnowDepth }
    /** Additive (rope loop): a closed rope loop ripped out these snow tiles at once. */
    | { readonly type: 'SnowRoped'; readonly tiles: readonly { readonly x: number; readonly y: number }[] }
    | { readonly type: 'TileRevealed'; readonly x: number; readonly y: number; readonly entityIds: readonly string[] }
    | { readonly type: 'ResourceCollected'; readonly entityId: string; readonly resource: ResourceType; readonly amount: number; readonly remaining: number }
    | { readonly type: 'InventoryFull' }
    | { readonly type: 'ResourcesDeposited'; readonly resources: ResourceBag }
    | { readonly type: 'SurvivorFound'; readonly survivorId: string }
    | { readonly type: 'SurvivorWarmingStarted'; readonly survivorId: string }
    | { readonly type: 'SurvivorRescued'; readonly survivorId: string }
    | { readonly type: 'SurvivorSeparated'; readonly survivorId: string }
    | { readonly type: 'SurvivorCollapsed'; readonly survivorId: string }
    | { readonly type: 'SurvivorRecovered'; readonly survivorId: string }
    | { readonly type: 'PlayerCollapsed' }
    /** Additive (body heat): the player's warmth just dropped into the danger range. */
    | { readonly type: 'PlayerChilled' }
    /** Additive (body heat): the player blacked out in the cold and woke by the fire; the load stayed behind. */
    | { readonly type: 'PlayerCarriedHome'; readonly dropped: ResourceBag }
    /** Additive (freezing survivors): someone waiting for rescue iced over. */
    | { readonly type: 'SurvivorFroze'; readonly survivorId: string }
    /** Additive (body heat): coal ran short of what the level still needs, so the crew dug some up by the camp. */
    | { readonly type: 'CoalDugUp'; readonly entityId: string; readonly x: number; readonly y: number; readonly amount: number }
    /** Additive (wolves). */
    | { readonly type: 'WolfStalks'; readonly wolfId: string }
    | { readonly type: 'WolfBit'; readonly wolfId: string }
    | { readonly type: 'WolfDizzy'; readonly wolfId: string }
    | { readonly type: 'WolfCaught'; readonly wolfId: string }
    /** Additive (active blizzard): a gust blew the fire down; `entityId` is the coal that landed at (x, y), if any. */
    | { readonly type: 'GustHit'; readonly entityId: string | null; readonly x: number; readonly y: number }
    /** Additive (finales): an ending other than the storm began, or was won. */
    | { readonly type: 'FinaleStarted'; readonly kind: FinaleKind }
    | { readonly type: 'FinaleWon'; readonly kind: FinaleKind }
    /** Additive (wolf finale): another pack came out of the trees; a wolf reached the fire. */
    | { readonly type: 'WolfPackArrived'; readonly count: number }
    | { readonly type: 'FireRaided'; readonly wolfId: string }
    /** Additive (upgrade choice). */
    | { readonly type: 'UpgradeOffered'; readonly options: readonly UpgradeId[] }
    | { readonly type: 'UpgradeChosen'; readonly upgrade: UpgradeId }
    | { readonly type: 'BuildStarted'; readonly padId: string; readonly building: BuildingType; readonly level: number }
    | { readonly type: 'BuildingCompleted'; readonly padId: string; readonly building: BuildingType; readonly level: number }
    | { readonly type: 'ShovelUpgraded'; readonly level: number }
    /** P1 additive (owner: product): the player attached the level's sled. */
    | { readonly type: 'SledAttached'; readonly sledId: string }
    /** P2 additive (FR-16): portable heater events. */
    | { readonly type: 'PortableHeaterPicked'; readonly heaterId: string }
    | { readonly type: 'PortableHeaterPlaced'; readonly heaterId: string; readonly x: number; readonly y: number }
    | { readonly type: 'PortableHeaterExpired'; readonly heaterId: string }
    /** P2 additive (FR-17): environmental hazards. */
    | { readonly type: 'IceStageChanged'; readonly hazardId: string; readonly stage: 'cracked' | 'critical' | 'broken'; readonly x: number; readonly y: number }
    | { readonly type: 'AvalancheWarning'; readonly hazardId: string; readonly warningSec: number }
    | { readonly type: 'AvalancheFell'; readonly hazardId: string; readonly buried: boolean }
    | { readonly type: 'WorkerAssigned'; readonly survivorId: string; readonly role: WorkerRole }
    | { readonly type: 'FuelAdded'; readonly amount: number }
    | { readonly type: 'FuelLow'; readonly threshold: number }
    | { readonly type: 'FurnaceOut' }
    | { readonly type: 'ForecastStarted'; readonly blizzardInSec: number }
    | { readonly type: 'BlizzardStarted'; readonly durationSec: number }
    | { readonly type: 'BlizzardEnded' }
    | { readonly type: 'SnowDrifted'; readonly tiles: readonly { readonly x: number; readonly y: number }[] }
    | { readonly type: 'CheckpointCreated' }
    | { readonly type: 'CheckpointRestored' }
    | { readonly type: 'LevelRestarted' }
    | { readonly type: 'ObjectiveCompleted'; readonly objectiveId: string }
    | { readonly type: 'TutorialPromptShown'; readonly promptId: string }
    | { readonly type: 'TutorialPromptCompleted'; readonly promptId: string }
    | { readonly type: 'LevelFailed'; readonly reason: FailureReason }
    | { readonly type: 'LevelCompleted' }
    | { readonly type: 'Paused' }
    | { readonly type: 'Resumed' }
    | { readonly type: 'ActionRejected'; readonly action: GameActionType | 'unknown'; readonly reason: ActionRejectReason }
  );

export type DomainEventType = DomainEvent['type'];

/** Helper to narrow an event union member by type. */
export type EventOf<T extends DomainEventType> = Extract<DomainEvent, { type: T }>;
