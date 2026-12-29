import { describe, expect, it } from 'vitest';
import type { DomainEvent, TelemetryEvent } from '../../../src/contracts';
import {
  ALLOWED_EVENT_TYPES,
  DEFAULT_BUFFER_CAPACITY,
  PERF_SAMPLE_FRAMES,
  attachInputTypeProbe,
  createTelemetry,
  getAnalytics,
  perfTierFromFrameMs,
  readAnalytics,
  resetAnalytics,
  sanitizeEvent,
} from '../../../src/analytics';

const ev = (e: Record<string, unknown>): DomainEvent => e as unknown as DomainEvent;

describe('analytics: default off', () => {
  it('starts disabled and records nothing from any entry point', () => {
    const a = createTelemetry();
    expect(a.enabled).toBe(false);
    a.track({ type: 'level_start', levelId: 'level-1', resumed: false });
    a.observeEvents('level-1', [ev({ type: 'SurvivorRescued', survivorId: 's1', tick: 5 }), ev({ type: 'LevelCompleted', tick: 9 })]);
    a.observeActions('level-1', [{ type: 'MOVE', x: 1, y: 0 }], () => 1);
    a.noteInput('touch');
    for (let i = 0; i < PERF_SAMPLE_FRAMES; i++) a.observeFrame(16);
    a.endLevel();
    expect(a.read()).toEqual([]);
  });

  it('enable/disable toggle recording and disable clears the buffer', () => {
    const a = createTelemetry();
    a.enable();
    a.track({ type: 'setting_changed', key: 'muted' });
    expect(a.read()).toHaveLength(1);
    a.disable();
    expect(a.enabled).toBe(false);
    expect(a.read()).toEqual([]);
    a.track({ type: 'setting_changed', key: 'muted' });
    expect(a.read()).toEqual([]);
  });
});

describe('analytics: bounded buffer', () => {
  it('keeps at most capacity events and drops the oldest', () => {
    const a = createTelemetry(undefined, { capacity: 3 });
    a.enable();
    const keys = ['muted', 'reducedMotion', 'highContrast', 'textScale', 'haptics'];
    for (const key of keys) a.track({ type: 'setting_changed', key });
    expect(a.capacity).toBe(3);
    expect(a.read().map((e) => (e as { key: string }).key)).toEqual(['highContrast', 'textScale', 'haptics']);
    expect(a.dropped).toBe(2);
  });

  it('uses the default capacity and clamps bad values', () => {
    expect(createTelemetry().capacity).toBe(DEFAULT_BUFFER_CAPACITY);
    expect(createTelemetry(undefined, { capacity: 0 }).capacity).toBeGreaterThanOrEqual(1);
    expect(createTelemetry(undefined, { capacity: 1e9 }).capacity).toBeLessThanOrEqual(1000);
  });

  it('read returns a copy that cannot change the buffer', () => {
    const a = createTelemetry();
    a.enable();
    a.track({ type: 'input_type', input: 'keyboard' });
    const copy = a.read() as TelemetryEvent[];
    copy.length = 0;
    expect(a.read()).toHaveLength(1);
  });
});

describe('analytics: only allowed events', () => {
  it('allowlist is exactly the spec 11.10 recommended events', () => {
    expect([...ALLOWED_EVENT_TYPES].sort()).toEqual(
      ['checkpoint_retry', 'input_type', 'level_complete', 'level_fail', 'level_start', 'milestone', 'perf_tier', 'setting_changed', 'tutorial_step'].sort(),
    );
  });

  it('rejects unknown types, unknown setting keys, free text and bad numbers', () => {
    const a = createTelemetry();
    a.enable();
    const bad: unknown[] = [
      { type: 'page_view', url: 'https://example.com' },
      { type: 'identify', email: 'a@b.c' },
      { type: 'setting_changed', key: 'playerName' },
      { type: 'level_start', levelId: 'Level One! (my save)', resumed: false },
      { type: 'level_start', levelId: 'level-1' },
      { type: 'level_fail', levelId: 'level-1', reason: 'boredom', ticks: 3 },
      { type: 'level_complete', levelId: 'level-1', ticks: -1 },
      { type: 'checkpoint_retry', levelId: 'level-1', count: 0 },
      { type: 'input_type', input: 'gamepad' },
      { type: 'perf_tier', tier: 'ultra' },
      null,
      'level_start',
    ];
    for (const b of bad) a.track(b as TelemetryEvent);
    expect(a.read()).toEqual([]);
  });

  it('strips extra fields such as ids, email or location from allowed events', () => {
    const a = createTelemetry();
    a.enable();
    a.track({ type: 'level_start', levelId: 'level-2', resumed: true, userId: 'u-123', email: 'x@y.z', lat: 52.1 } as unknown as TelemetryEvent);
    expect(a.read()).toEqual([{ type: 'level_start', levelId: 'level-2', resumed: true }]);
    expect(Object.isFrozen(a.read()[0])).toBe(true);
  });

  it('records no wall-clock timestamps or identifiers on any derived event', () => {
    const a = createTelemetry();
    a.enable();
    a.track({ type: 'level_start', levelId: 'level-1', resumed: false });
    a.observeEvents('level-1', [ev({ type: 'BuildingCompleted', padId: 'pad-a', building: 'shelter', level: 1, tick: 40 })]);
    for (const e of a.read()) {
      for (const k of Object.keys(e)) expect(['type', 'levelId', 'resumed', 'milestone', 'ticks']).toContain(k);
    }
  });

  it('sanitizeEvent returns null for non-objects', () => {
    expect(sanitizeEvent(undefined)).toBeNull();
    expect(sanitizeEvent(42)).toBeNull();
  });
});

describe('analytics: derivation from domain events', () => {
  it('derives level, milestone, tutorial and retry events once each', () => {
    const a = createTelemetry();
    a.enable();
    a.track({ type: 'level_start', levelId: 'level-1', resumed: false });
    a.observeActions('level-1', [{ type: 'STOP_MOVE' }], () => 1);
    a.observeActions('level-1', [{ type: 'MOVE', x: 0, y: 1 }], () => 3);
    a.observeActions('level-1', [{ type: 'MOVE', x: 1, y: 0 }], () => 9);
    a.observeEvents('level-1', [
      ev({ type: 'TutorialPromptShown', promptId: 'tut-move', tick: 1 }),
      ev({ type: 'SnowDepthReduced', x: 1, y: 1, depth: 1, tick: 10 }),
      ev({ type: 'SnowDepthReduced', x: 1, y: 1, depth: 0, tick: 12 }),
      ev({ type: 'SnowDepthReduced', x: 2, y: 1, depth: 0, tick: 13 }),
      ev({ type: 'TutorialPromptCompleted', promptId: 'tut-move', tick: 14 }),
      ev({ type: 'TutorialPromptShown', promptId: 'tut-build', tick: 15 }),
      ev({ type: 'SurvivorRescued', survivorId: 's1', tick: 20 }),
      ev({ type: 'SurvivorRescued', survivorId: 's2', tick: 21 }),
      ev({ type: 'BuildingCompleted', padId: 'p', building: 'shelter', level: 1, tick: 30 }),
      ev({ type: 'LevelFailed', reason: 'furnace-out', tick: 50 }),
      ev({ type: 'CheckpointRestored', tick: 51 }),
      ev({ type: 'CheckpointRestored', tick: 60 }),
      ev({ type: 'LevelCompleted', tick: 90 }),
    ]);
    expect(a.read()).toEqual([
      { type: 'level_start', levelId: 'level-1', resumed: false },
      { type: 'milestone', levelId: 'level-1', milestone: 'first-move', ticks: 3 },
      { type: 'milestone', levelId: 'level-1', milestone: 'first-clear', ticks: 12 },
      { type: 'tutorial_step', levelId: 'level-1', promptId: 'tut-move', outcome: 'completed' },
      { type: 'milestone', levelId: 'level-1', milestone: 'first-rescue', ticks: 20 },
      { type: 'milestone', levelId: 'level-1', milestone: 'first-build', ticks: 30 },
      { type: 'tutorial_step', levelId: 'level-1', promptId: 'tut-build', outcome: 'abandoned' },
      { type: 'level_fail', levelId: 'level-1', reason: 'furnace-out', ticks: 50 },
      { type: 'checkpoint_retry', levelId: 'level-1', count: 1 },
      { type: 'checkpoint_retry', levelId: 'level-1', count: 2 },
      { type: 'level_complete', levelId: 'level-1', ticks: 90 },
    ]);
  });

  it('endLevel marks open prompts abandoned; a new level_start resets milestones', () => {
    const a = createTelemetry();
    a.enable();
    a.track({ type: 'level_start', levelId: 'level-1', resumed: false });
    a.observeEvents('level-1', [ev({ type: 'TutorialPromptShown', promptId: 'tut-collect', tick: 2 }), ev({ type: 'SurvivorRescued', survivorId: 's', tick: 3 })]);
    a.endLevel();
    a.track({ type: 'level_start', levelId: 'level-1', resumed: true });
    a.observeEvents('level-1', [ev({ type: 'SurvivorRescued', survivorId: 's', tick: 4 })]);
    const types = a.read().map((e) => (e.type === 'milestone' ? `m:${e.milestone}` : e.type === 'tutorial_step' ? `t:${e.outcome}` : e.type));
    expect(types).toEqual(['level_start', 'm:first-rescue', 't:abandoned', 'level_start', 'm:first-rescue']);
  });

  it('reports input type on change and the perf tier once per level', () => {
    const a = createTelemetry();
    a.enable();
    a.track({ type: 'level_start', levelId: 'level-3', resumed: false });
    a.noteInput('touch');
    a.noteInput('touch');
    a.noteInput('keyboard');
    a.observeFrame(5000); // ignored: hidden tab
    for (let i = 0; i < PERF_SAMPLE_FRAMES * 2; i++) a.observeFrame(25);
    expect(a.read().slice(1)).toEqual([
      { type: 'input_type', input: 'touch' },
      { type: 'input_type', input: 'keyboard' },
      { type: 'perf_tier', tier: 'mid' },
    ]);
    expect(perfTierFromFrameMs(16)).toBe('high');
    expect(perfTierFromFrameMs(50)).toBe('low');
  });

  it('input probe reads only the pointer class and key presence', () => {
    const target = new EventTarget();
    const seen: string[] = [];
    const detach = attachInputTypeProbe(target, { noteInput: (k) => seen.push(k) });
    const pointer = (pointerType: string) => Object.assign(new Event('pointerdown'), { pointerType });
    target.dispatchEvent(pointer('touch'));
    target.dispatchEvent(pointer('pen'));
    target.dispatchEvent(pointer('mouse'));
    target.dispatchEvent(new Event('keydown'));
    detach();
    target.dispatchEvent(new Event('keydown'));
    expect(seen).toEqual(['touch', 'touch', 'pointer', 'keyboard']);
  });
});

describe('analytics: reset', () => {
  it('reset clears the buffer, dropped count and derived state but keeps opt-in', () => {
    const a = createTelemetry(undefined, { capacity: 2 });
    a.enable();
    a.track({ type: 'level_start', levelId: 'level-1', resumed: false });
    a.observeEvents('level-1', [ev({ type: 'SurvivorRescued', survivorId: 's', tick: 3 }), ev({ type: 'CheckpointRestored', tick: 4 })]);
    expect(a.dropped).toBe(1);
    a.reset();
    expect(a.read()).toEqual([]);
    expect(a.dropped).toBe(0);
    expect(a.enabled).toBe(true);
    a.observeEvents('level-1', [ev({ type: 'SurvivorRescued', survivorId: 's', tick: 5 }), ev({ type: 'CheckpointRestored', tick: 6 })]);
    expect(a.read()).toEqual([
      { type: 'milestone', levelId: 'level-1', milestone: 'first-rescue', ticks: 5 },
      { type: 'checkpoint_retry', levelId: 'level-1', count: 1 },
    ]);
  });

  it('module-level helpers act on the latest client (for the settings reset control)', () => {
    const a = createTelemetry();
    expect(getAnalytics()).toBe(a);
    a.enable();
    a.track({ type: 'perf_tier', tier: 'low' });
    expect(readAnalytics()).toHaveLength(1);
    resetAnalytics();
    expect(readAnalytics()).toEqual([]);
  });
});

describe('analytics: provider contract (P2, unused in P1)', () => {
  it('flush without a provider keeps events local; with one it drains only while enabled', () => {
    const local = createTelemetry();
    local.enable();
    local.track({ type: 'perf_tier', tier: 'high' });
    local.flush();
    expect(local.read()).toHaveLength(1);

    const sent: TelemetryEvent[] = [];
    const withProvider = createTelemetry({ send: (b) => sent.push(...b) });
    withProvider.track({ type: 'perf_tier', tier: 'high' });
    withProvider.flush();
    expect(sent).toEqual([]);
    withProvider.enable();
    withProvider.track({ type: 'perf_tier', tier: 'high' });
    withProvider.flush();
    expect(sent).toEqual([{ type: 'perf_tier', tier: 'high' }]);
    expect(withProvider.read()).toEqual([]);
  });
});
