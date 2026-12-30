// HUD view-model behaviour (spec 5.5, 5.11, 5.12, 7.2, 7.4, 7.5).
import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '../../../src/contracts';
import { LEVEL_1 } from '../../../src/data/level1';
import { buildHudModel, formatClock, HudTracker } from '../../../src/ui/hud-model';
import { computeLayout, intersects } from '../../../src/ui/layout';
import { makeSnapshot } from './snapshot-factory';

const obj = (id: string, labelKey: string, complete: boolean, available: boolean, progress = 0, target = 1) => ({ id, labelKey, complete, available, progress, target });

describe('objective card', () => {
  it('shows the first available incomplete objective only', () => {
    const m = buildHudModel(
      makeSnapshot({ objectives: [obj('obj-furnace', 'obj.furnace1', true, true), obj('obj-rescue', 'obj.rescue1', false, true), obj('obj-coal', 'obj.coal3', false, true, 1, 3)] }),
    );
    expect(m.objective).toEqual({ id: 'obj-rescue', title: 'Find the survivor, lead them to the fire', progressText: null, ratio: 0 });
  });

  it('shows progress for multi-step objectives and clamps it', () => {
    const m = buildHudModel(makeSnapshot({ objectives: [obj('obj-coal', 'obj.coal3', false, true, 5, 3)] }));
    expect(m.objective?.progressText).toBe('3/3');
    expect(m.objective?.ratio).toBe(1);
    expect(buildHudModel(makeSnapshot({ objectives: [obj('obj-coal', 'obj.coal3', false, true, 1, 3)] })).objective?.ratio).toBeCloseTo(1 / 3);
  });

  it('hides when nothing is available or all done', () => {
    expect(buildHudModel(makeSnapshot({ objectives: [obj('a', 'obj.survive', false, false)] })).objective).toBeNull();
    expect(buildHudModel(makeSnapshot({ objectives: [obj('a', 'obj.survive', true, true)] })).objective).toBeNull();
  });
});

describe('blizzard forecast', () => {
  it('is hidden while calm', () => {
    expect(buildHudModel(makeSnapshot()).forecast).toBeNull();
  });
  it('counts down during forecast and blizzard', () => {
    const f = buildHudModel(makeSnapshot({ weather: { stage: 'forecast', countdownSec: 19.95 } })).forecast;
    expect(f).toMatchObject({ mode: 'forecast', text: 'Blizzard in 0:20' });
    const b = buildHudModel(makeSnapshot({ phase: 'blizzard', weather: { stage: 'blizzard', blizzardRemainingSec: 30 } })).forecast;
    expect(b).toMatchObject({ mode: 'blizzard', text: 'Blizzard 0:30' });
  });
  it('formats clocks', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(65)).toBe('1:05');
    expect(formatClock(-3)).toBe('0:00');
  });
  it('narrows the objective so forecast, objective and counters never overlap', () => {
    for (const forecastVisible of [true, false]) {
      const l = computeLayout({ forecastVisible, objectiveHasProgress: true });
      expect(intersects(l.objective, l.counters)).toBe(false);
      if (forecastVisible) expect(intersects(l.objective, l.forecast)).toBe(false);
      const regions = [l.objective, l.forecast, l.counters, l.capacity, l.contextAction, l.pause, l.condition];
      for (const r of regions) expect(intersects(r, l.playerSafe)).toBe(false);
      expect(intersects(l.capacity, l.contextAction)).toBe(false);
      expect(l.contextAction.w).toBeGreaterThanOrEqual(44);
      expect(l.pause.w).toBeGreaterThanOrEqual(44);
    }
  });
});

describe('resource counters and fuel', () => {
  it('hides zero rows and keeps resource order', () => {
    const m = buildHudModel(makeSnapshot({ camp: { storage: { coal: 3, wood: 2, food: 0 } } }));
    expect(m.counters.map((c) => [c.resource, c.amount])).toEqual([
      ['wood', 2],
      ['coal', 3],
    ]);
  });
  it('shows fuel only once a furnace exists, with spec thresholds', () => {
    expect(buildHudModel(makeSnapshot()).fuel).toBeNull();
    const at = (fuel: number) => buildHudModel(makeSnapshot({ camp: { buildings: { furnace: 1 }, fuel, maxFuel: 10 } })).fuel!.warning;
    expect(at(10)).toBe('ok');
    expect(at(3)).toBe('low');
    expect(at(1.5)).toBe('very-low');
    expect(at(0.5)).toBe('critical');
    expect(at(0)).toBe('out');
    expect(buildHudModel(makeSnapshot({ camp: { buildings: { furnace: 1 }, fuel: 5, maxFuel: 10 } })).fuel!.text).toBe('Fuel 50%');
  });
});

describe('inventory capacity bar', () => {
  it('is normal below 75%, prominent at >= 75%, full at 100% with text label', () => {
    const cap = (carried: number) => buildHudModel(makeSnapshot({ player: { carried, capacity: 8, inventory: { wood: carried } } })).capacity;
    expect(cap(5)).toMatchObject({ state: 'normal', text: '5/8' });
    expect(cap(6)).toMatchObject({ state: 'prominent', text: '6/8', ratio: 0.75 });
    expect(cap(8)).toMatchObject({ state: 'full', text: '8/8 Full' });
    expect(cap(6).breakdown).toEqual([{ resource: 'wood', label: 'Wood', amount: 6 }]);
  });
});

describe('player condition', () => {
  it('shows only while declining or recovering', () => {
    const tr = new HudTracker();
    expect(tr.update(makeSnapshot({ tick: 1, player: { condition: 100 } })).condition).toBeNull();
    expect(tr.update(makeSnapshot({ tick: 2, player: { condition: 100 } })).condition).toBeNull();
    expect(tr.update(makeSnapshot({ tick: 3, player: { condition: 99 } })).condition).toMatchObject({ trend: 'declining', low: false });
    expect(tr.update(makeSnapshot({ tick: 4, player: { condition: 20 } })).condition).toMatchObject({ trend: 'declining', low: true });
    expect(tr.update(makeSnapshot({ tick: 5, player: { condition: 28 } })).condition).toMatchObject({ trend: 'recovering' });
    expect(tr.update(makeSnapshot({ tick: 6, player: { condition: 28 } })).condition).toBeNull();
  });
  it('does not flicker when the same snapshot is passed every frame', () => {
    const tr = new HudTracker();
    tr.update(makeSnapshot({ tick: 1, player: { condition: 50 } }));
    const s = makeSnapshot({ tick: 2, player: { condition: 49 } });
    const a = tr.update(s);
    expect(tr.update(s)).toBe(a);
    expect(a.condition?.trend).toBe('declining');
  });
});

describe('contextual action', () => {
  it('offers "start storm now" only during the forecast', () => {
    expect(buildHudModel(makeSnapshot()).contextAction).toBeNull();
    const m = buildHudModel(makeSnapshot({ weather: { stage: 'forecast', countdownSec: 10 } }));
    expect(m.contextAction).toMatchObject({ label: 'Start storm now', action: { type: 'CONTEXT_ACTION', targetId: 'start-blizzard' } });
    expect(buildHudModel(makeSnapshot({ phase: 'paused', weather: { stage: 'forecast', countdownSec: 10 } })).contextAction).toBeNull();
  });
});

describe('failure and retry overlay', () => {
  it('names the cause and offers retry from checkpoint and restart', () => {
    const m = buildHudModel(makeSnapshot({ phase: 'failed', failure: { reason: 'furnace-out' }, checkpointAvailable: true }));
    expect(m.overlay).toMatchObject({ kind: 'failure', reason: 'furnace-out', cause: 'The furnace ran out of coal during the blizzard.' });
    if (m.overlay?.kind !== 'failure') throw new Error('expected failure');
    expect(m.overlay.buttons.map((b) => [b.id, b.enabled, b.action.type])).toEqual([
      ['retry', true, 'RETRY_FROM_CHECKPOINT'],
      ['restart', true, 'RESTART_LEVEL'],
    ]);
    expect(m.contextAction).toBeNull();
    expect(m.showPause).toBe(false);
  });
  it('disables retry without a checkpoint and never offers a purchase', () => {
    const m = buildHudModel(makeSnapshot({ phase: 'failed', failure: { reason: 'all-collapsed' }, checkpointAvailable: false }));
    if (m.overlay?.kind !== 'failure') throw new Error('expected failure');
    expect(m.overlay.cause).toBe('Everyone collapsed outside the warm zone.');
    expect(m.overlay.buttons.find((b) => b.id === 'retry')!.enabled).toBe(false);
    expect(JSON.stringify(m.overlay).toLowerCase()).not.toMatch(/buy|purchase|pay|gem/);
  });
  it('shows a paused overlay with resume', () => {
    const m = buildHudModel(makeSnapshot({ phase: 'paused' }));
    expect(m.overlay).toMatchObject({ kind: 'paused', buttons: [{ id: 'resume', action: { type: 'RESUME' } }] });
  });
});

describe('completion screen', () => {
  it('summarises survivors, time, optional caches, fuel and a highlight', () => {
    const snap = makeSnapshot({
      phase: 'won',
      timeSec: 361,
      camp: { buildings: { furnace: 1 }, fuel: 5, maxFuel: 10 },
      survivors: [{ id: 'survivor-mara', position: { x: 0, y: 0 }, status: 'worker', condition: 100, role: 'stoker', progress: 0 }],
      resources: [
        { id: 'food-cache-optional', position: { x: 0, y: 0 }, resource: 'food', remaining: 0, revealed: true },
        { id: 'coal-cache-optional', position: { x: 0, y: 0 }, resource: 'coal', remaining: 2, revealed: false },
        { id: 'wood-far', position: { x: 0, y: 0 }, resource: 'wood', remaining: 0, revealed: true },
      ],
    });
    const m = new HudTracker({ level: LEVEL_1 }).update(snap);
    if (m.overlay?.kind !== 'won') throw new Error('expected won');
    expect(m.overlay.stats.map((s) => s.value)).toEqual(['1', '6:01', '1', '50%']);
    expect(m.overlay.highlight).toBe('No survivor collapsed');
    expect(m.overlay.buttons[0]!.action).toEqual({ type: 'RESTART_LEVEL' });
  });

  it('tracks collapses deterministically across checkpoint restore and restart', () => {
    const ev = (...events: DomainEvent[]) => events;
    const tr = new HudTracker();
    tr.update(makeSnapshot({ tick: 1, events: ev({ tick: 1, type: 'SurvivorCollapsed', survivorId: 's' }) }));
    tr.update(makeSnapshot({ tick: 2, events: ev({ tick: 2, type: 'CheckpointCreated' }) }));
    tr.update(makeSnapshot({ tick: 3, events: ev({ tick: 3, type: 'PlayerCollapsed' }) }));
    expect(tr.collapses).toBe(2);
    tr.update(makeSnapshot({ tick: 2, events: ev({ tick: 2, type: 'CheckpointRestored' }) }));
    expect(tr.collapses).toBe(1);
    tr.update(makeSnapshot({ tick: 0, events: ev({ tick: 0, type: 'LevelRestarted' }) }));
    expect(tr.collapses).toBe(0);
    const won = tr.update(makeSnapshot({ tick: 9, phase: 'won' }));
    expect(won.overlay?.kind === 'won' && won.overlay.highlight).toBe('No survivor collapsed');
  });
});

describe('announcements and determinism', () => {
  it('announces important warnings as text (visual + aria-live)', () => {
    const m = buildHudModel(
      makeSnapshot({
        events: [
          { tick: 1, type: 'FuelLow', threshold: 0.15 },
          { tick: 1, type: 'InventoryFull' },
          { tick: 1, type: 'BlizzardStarted', durationSec: 30 },
        ],
      }),
    );
    expect(m.announcements).toEqual(['Fuel 15%', 'Carrying: Full', 'Blizzard']);
  });
  it('same snapshot sequence gives identical models', () => {
    const seq = [makeSnapshot({ tick: 1 }), makeSnapshot({ tick: 2, player: { condition: 90 } }), makeSnapshot({ tick: 3, phase: 'failed', failure: { reason: 'furnace-out' } })];
    const run = () => {
      const tr = new HudTracker({ level: LEVEL_1 });
      return JSON.stringify(seq.map((s) => tr.update(s)));
    };
    expect(run()).toBe(run());
  });
});
