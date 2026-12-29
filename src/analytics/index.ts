// OWNER: analytics. Privacy-safe, provider-neutral analytics core (spec 11.10, P1-5).
//
// - Disabled by default. While disabled every call is a no-op and nothing is derived or stored.
// - When enabled, only the spec 11.10 recommended events are recorded (see allowlist.ts) into a
//   bounded in-memory buffer (fixed capacity, oldest dropped first).
// - No network transport, no storage: the buffer lives in page memory only, so it is gone on
//   reload and nothing links one session to the next. No user, device or session ids, no wall
//   clock timestamps (only sim ticks), no names, email, advertising ids or location.
// - disable() and reset() clear the buffer; reset() also clears derived per-level state.
// - A provider (sink) is a P2 contract (provider.ts) and is not passed anywhere in P1.
import type { DomainEvent, GameAction, TelemetryClient, TelemetryEvent, TelemetryInputType, TelemetryMilestone, TelemetrySink } from '../contracts';
import { perfTierFromFrameMs, sanitizeEvent } from './allowlist';

export { ALLOWED_EVENT_TYPES, ALLOWED_SETTING_KEYS, perfTierFromFrameMs, sanitizeEvent } from './allowlist';
export type { AnalyticsProvider } from './provider';

export const DEFAULT_BUFFER_CAPACITY = 200;
export const MAX_BUFFER_CAPACITY = 1000;
/** Frames sampled per level before a perf tier is reported. */
export const PERF_SAMPLE_FRAMES = 120;
/** Frame deltas above this (tab hidden, debugger) are ignored for the perf tier. */
const PERF_MAX_DELTA_MS = 250;

export interface AnalyticsOptions {
  /** Buffer capacity, clamped to 1..MAX_BUFFER_CAPACITY. Default DEFAULT_BUFFER_CAPACITY. */
  readonly capacity?: number;
}

export interface AnalyticsClient extends TelemetryClient {
  /** Same as setEnabled(true). */
  enable(): void;
  /** Same as setEnabled(false): stops recording and clears the buffer. */
  disable(): void;
  /** Clears the buffer, the dropped counter and all derived per-level state. Keeps enabled as is. */
  reset(): void;
  /** Copy of the buffered events, oldest first. */
  read(): readonly TelemetryEvent[];
  readonly capacity: number;
  /** Events dropped because the buffer was full since the last reset/disable. */
  readonly dropped: number;
  /** Player actions about to enter the sim; used for the first-move milestone. `tick` is read lazily. */
  observeActions(levelId: string, actions: readonly GameAction[], tick: () => number): void;
  /** Coarse input class of the latest player gesture. */
  noteInput(input: TelemetryInputType): void;
  /** Render frame delta in ms; used once per level for the coarse perf tier. */
  observeFrame(deltaMs: number): void;
  /** The level was left (exit to title or relaunch): open tutorial prompts count as abandoned. */
  endLevel(): void;
}

interface LevelContext {
  readonly levelId: string;
  readonly milestones: Set<TelemetryMilestone>;
  readonly openPrompts: Set<string>;
  retries: number;
  lastInput: TelemetryInputType | null;
  readonly frames: number[];
  perfReported: boolean;
}

let active: AnalyticsClient | null = null;

/** The client most recently created by createTelemetry (the app's client), or null. */
export function getAnalytics(): AnalyticsClient | null {
  return active;
}
export function enableAnalytics(): void {
  active?.enable();
}
export function disableAnalytics(): void {
  active?.disable();
}
/** For the settings "reset analytics data" control (UI owned by access_i18n). */
export function resetAnalytics(): void {
  active?.reset();
}
export function readAnalytics(): readonly TelemetryEvent[] {
  return active?.read() ?? [];
}

export function createTelemetry(sink?: TelemetrySink, options: AnalyticsOptions = {}): AnalyticsClient {
  const capacity = Math.max(1, Math.min(MAX_BUFFER_CAPACITY, Math.floor(options.capacity ?? DEFAULT_BUFFER_CAPACITY) || DEFAULT_BUFFER_CAPACITY));
  let enabled = false;
  let buffer: TelemetryEvent[] = [];
  let dropped = 0;
  let level: LevelContext | null = null;

  const record = (raw: TelemetryEvent): void => {
    if (!enabled) return;
    const ev = sanitizeEvent(raw);
    if (!ev) return;
    buffer.push(ev);
    if (buffer.length > capacity) {
      const over = buffer.length - capacity;
      buffer.splice(0, over);
      dropped += over;
    }
  };

  const abandonOpenPrompts = (): void => {
    if (!level) return;
    for (const promptId of level.openPrompts) record({ type: 'tutorial_step', levelId: level.levelId, promptId, outcome: 'abandoned' });
    level.openPrompts.clear();
  };

  const startContext = (levelId: string): LevelContext => {
    abandonOpenPrompts();
    level = { levelId, milestones: new Set(), openPrompts: new Set(), retries: 0, lastInput: null, frames: [], perfReported: false };
    return level;
  };
  const contextFor = (levelId: string): LevelContext => (level && level.levelId === levelId ? level : startContext(levelId));

  const milestone = (ctx: LevelContext, m: TelemetryMilestone, ticks: number): void => {
    if (ctx.milestones.has(m)) return;
    ctx.milestones.add(m);
    record({ type: 'milestone', levelId: ctx.levelId, milestone: m, ticks });
  };

  const clear = (): void => {
    buffer = [];
    dropped = 0;
  };

  const client: AnalyticsClient = {
    get enabled() {
      return enabled;
    },
    get capacity() {
      return capacity;
    },
    get dropped() {
      return dropped;
    },
    setEnabled(on: boolean) {
      if (on === enabled) return;
      enabled = on;
      level = null;
      if (!on) clear();
    },
    enable() {
      client.setEnabled(true);
    },
    disable() {
      client.setEnabled(false);
    },
    reset() {
      clear();
      level = null;
    },
    read() {
      return buffer.slice();
    },
    track(event: TelemetryEvent) {
      if (!enabled) return;
      const clean = sanitizeEvent(event);
      if (!clean) return;
      if (clean.type === 'level_start') startContext(clean.levelId);
      record(clean);
    },
    observeEvents(levelId: string, events: readonly DomainEvent[]) {
      if (!enabled) return;
      const ctx = contextFor(levelId);
      for (const e of events) {
        switch (e.type) {
          case 'SnowDepthReduced':
            if (e.depth === 0) milestone(ctx, 'first-clear', e.tick);
            break;
          case 'SurvivorRescued':
            milestone(ctx, 'first-rescue', e.tick);
            break;
          case 'BuildingCompleted':
            milestone(ctx, 'first-build', e.tick);
            break;
          case 'TutorialPromptShown':
            ctx.openPrompts.add(e.promptId);
            break;
          case 'TutorialPromptCompleted':
            ctx.openPrompts.delete(e.promptId);
            record({ type: 'tutorial_step', levelId, promptId: e.promptId, outcome: 'completed' });
            break;
          case 'CheckpointRestored':
            ctx.retries += 1;
            record({ type: 'checkpoint_retry', levelId, count: ctx.retries });
            break;
          case 'LevelRestarted':
            abandonOpenPrompts();
            break;
          case 'LevelFailed':
            abandonOpenPrompts();
            record({ type: 'level_fail', levelId, reason: e.reason, ticks: e.tick });
            break;
          case 'LevelCompleted':
            abandonOpenPrompts();
            record({ type: 'level_complete', levelId, ticks: e.tick });
            break;
          default:
            break;
        }
      }
    },
    observeActions(levelId: string, actions: readonly GameAction[], tick: () => number) {
      if (!enabled || actions.length === 0) return;
      const ctx = contextFor(levelId);
      if (ctx.milestones.has('first-move')) return;
      if (actions.some((a) => a.type === 'MOVE' && (a.x !== 0 || a.y !== 0))) milestone(ctx, 'first-move', tick());
    },
    noteInput(input: TelemetryInputType) {
      if (!enabled || !level || level.lastInput === input) return;
      level.lastInput = input;
      record({ type: 'input_type', input });
    },
    observeFrame(deltaMs: number) {
      if (!enabled || !level || level.perfReported) return;
      if (!Number.isFinite(deltaMs) || deltaMs <= 0 || deltaMs > PERF_MAX_DELTA_MS) return;
      level.frames.push(deltaMs);
      if (level.frames.length < PERF_SAMPLE_FRAMES) return;
      const sorted = level.frames.slice().sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)] as number;
      level.perfReported = true;
      level.frames.length = 0;
      record({ type: 'perf_tier', tier: perfTierFromFrameMs(median) });
    },
    endLevel() {
      if (!enabled) return;
      abandonOpenPrompts();
      level = null;
    },
    flush() {
      // P1 passes no sink, so the buffer simply stays local. A P2 provider receives and drains it.
      if (!enabled || !sink || buffer.length === 0) return;
      const batch = buffer.splice(0, buffer.length);
      sink.send(batch);
    },
  };
  active = client;
  return client;
}

/**
 * Reports the coarse input class (touch / pointer / keyboard) of player gestures on `target`.
 * Reads only PointerEvent.pointerType and the fact that a key was pressed, never which key,
 * coordinates or device details. Returns a detach function.
 */
export function attachInputTypeProbe(target: EventTarget, client: Pick<AnalyticsClient, 'noteInput'>): () => void {
  const onPointer = (ev: Event): void => {
    const kind = (ev as PointerEvent).pointerType;
    client.noteInput(kind === 'touch' || kind === 'pen' ? 'touch' : 'pointer');
  };
  const onKey = (): void => client.noteInput('keyboard');
  const opts = { capture: true, passive: true } as const;
  target.addEventListener('pointerdown', onPointer, opts);
  target.addEventListener('keydown', onKey, opts);
  return () => {
    target.removeEventListener('pointerdown', onPointer, opts);
    target.removeEventListener('keydown', onKey, opts);
  };
}
