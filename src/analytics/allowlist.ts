// OWNER: analytics. Allowlist and sanitiser for telemetry events (spec 11.10).
// Every event entering the buffer is rebuilt field by field from this allowlist, so extra fields
// (names, emails, ids, free text, coordinates) can never ride along on an allowed event type.
import type { FailureReason, TelemetryEvent, TelemetryEventType, TelemetryInputType, TelemetryMilestone, TelemetryPerfTier } from '../contracts';

/** The only event types the buffer accepts: the spec 11.10 recommended events. */
export const ALLOWED_EVENT_TYPES: readonly TelemetryEventType[] = [
  'level_start',
  'level_complete',
  'level_fail',
  'milestone',
  'tutorial_step',
  'checkpoint_retry',
  'input_type',
  'perf_tier',
  'setting_changed',
];

/**
 * Settings keys whose CHANGE may be reported (key name only, never the value).
 * Mirrors the SettingsData keys in src/persist/schema.ts; anything else is dropped.
 */
export const ALLOWED_SETTING_KEYS: readonly string[] = [
  'muted',
  'reducedMotion',
  'highContrast',
  'textScale',
  'tutorials',
  'reducedParticles',
  'musicVolume',
  'effectsVolume',
  'haptics',
  'locale',
  'analyticsOptIn',
];

const FAILURE_REASONS: readonly FailureReason[] = ['furnace-out', 'all-collapsed', 'objective-lost', 'pack-won', 'left-behind', 'swept'];
const MILESTONES: readonly TelemetryMilestone[] = ['first-move', 'first-clear', 'first-rescue', 'first-build'];
const INPUTS: readonly TelemetryInputType[] = ['touch', 'keyboard', 'pointer'];
const TIERS: readonly TelemetryPerfTier[] = ['low', 'mid', 'high'];

/** Content ids authored in level data, e.g. 'level-2' or 'tut-move'. Rejects free text. */
const CONTENT_ID_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const MAX_TICKS = 1_000_000_000;
const MAX_COUNT = 100_000;

const isContentId = (v: unknown): v is string => typeof v === 'string' && CONTENT_ID_RE.test(v);
const isCount = (v: unknown, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;
const oneOf = <T extends string>(set: readonly T[], v: unknown): v is T => typeof v === 'string' && (set as readonly string[]).includes(v);

/** Returns a fresh, frozen copy holding only allowlisted fields, or null when the event is not allowed. */
export function sanitizeEvent(raw: unknown): TelemetryEvent | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const e = raw as Record<string, unknown>;
  let out: TelemetryEvent | null = null;
  switch (e.type) {
    case 'level_start':
      if (isContentId(e.levelId) && typeof e.resumed === 'boolean') out = { type: 'level_start', levelId: e.levelId, resumed: e.resumed };
      break;
    case 'level_complete':
      if (isContentId(e.levelId) && isCount(e.ticks, MAX_TICKS)) out = { type: 'level_complete', levelId: e.levelId, ticks: e.ticks };
      break;
    case 'level_fail':
      if (isContentId(e.levelId) && oneOf(FAILURE_REASONS, e.reason) && isCount(e.ticks, MAX_TICKS))
        out = { type: 'level_fail', levelId: e.levelId, reason: e.reason, ticks: e.ticks };
      break;
    case 'milestone':
      if (isContentId(e.levelId) && oneOf(MILESTONES, e.milestone) && isCount(e.ticks, MAX_TICKS))
        out = { type: 'milestone', levelId: e.levelId, milestone: e.milestone, ticks: e.ticks };
      break;
    case 'tutorial_step':
      if (isContentId(e.levelId) && isContentId(e.promptId) && (e.outcome === 'completed' || e.outcome === 'abandoned'))
        out = { type: 'tutorial_step', levelId: e.levelId, promptId: e.promptId, outcome: e.outcome };
      break;
    case 'checkpoint_retry':
      if (isContentId(e.levelId) && isCount(e.count, MAX_COUNT) && e.count > 0) out = { type: 'checkpoint_retry', levelId: e.levelId, count: e.count };
      break;
    case 'input_type':
      if (oneOf(INPUTS, e.input)) out = { type: 'input_type', input: e.input };
      break;
    case 'perf_tier':
      if (oneOf(TIERS, e.tier)) out = { type: 'perf_tier', tier: e.tier };
      break;
    case 'setting_changed':
      if (oneOf(ALLOWED_SETTING_KEYS, e.key)) out = { type: 'setting_changed', key: e.key };
      break;
    default:
      return null;
  }
  return out ? Object.freeze(out) : null;
}

/** Coarse device tier from the median frame time; no device or browser properties are read. */
export function perfTierFromFrameMs(medianMs: number): TelemetryPerfTier {
  if (medianMs <= 20) return 'high'; // ~50+ FPS
  if (medianMs <= 34) return 'mid'; // ~30-50 FPS
  return 'low';
}
