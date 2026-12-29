// CONTRACTS-FROZEN: only the integrator may change files in src/contracts/.
// P1 additive (owner of the implementation: analytics). Provider-neutral telemetry contract (spec 11.10).
// Telemetry is off unless the player opts in (SettingsData.analyticsOptIn). Events carry only enums,
// level ids, counts and sim ticks: never names, emails, advertising ids, free text or location.
import type { FailureReason } from './common';
import type { DomainEvent } from './events';

export type TelemetryInputType = 'touch' | 'keyboard' | 'pointer';
export type TelemetryPerfTier = 'low' | 'mid' | 'high';
export type TelemetryMilestone = 'first-move' | 'first-clear' | 'first-rescue' | 'first-build';

export type TelemetryEvent =
  | { readonly type: 'level_start'; readonly levelId: string; readonly resumed: boolean }
  | { readonly type: 'level_complete'; readonly levelId: string; readonly ticks: number }
  | { readonly type: 'level_fail'; readonly levelId: string; readonly reason: FailureReason; readonly ticks: number }
  | { readonly type: 'milestone'; readonly levelId: string; readonly milestone: TelemetryMilestone; readonly ticks: number }
  | { readonly type: 'tutorial_step'; readonly levelId: string; readonly promptId: string; readonly outcome: 'completed' | 'abandoned' }
  | { readonly type: 'checkpoint_retry'; readonly levelId: string; readonly count: number }
  | { readonly type: 'input_type'; readonly input: TelemetryInputType }
  | { readonly type: 'perf_tier'; readonly tier: TelemetryPerfTier }
  /** Only the settings key name; values are not reported. */
  | { readonly type: 'setting_changed'; readonly key: string };

export type TelemetryEventType = TelemetryEvent['type'];

/** Provider adapter. The shipped build includes no network provider (no runtime network requests). */
export interface TelemetrySink {
  send(events: readonly TelemetryEvent[]): void;
}

/** What the app shell calls. Implementations must be no-ops while disabled. */
export interface TelemetryClient {
  readonly enabled: boolean;
  setEnabled(enabled: boolean): void;
  track(event: TelemetryEvent): void;
  /** Called with each stepped snapshot's domain events so milestones and failures can be derived. */
  observeEvents(levelId: string, events: readonly DomainEvent[]): void;
  flush(): void;
}
