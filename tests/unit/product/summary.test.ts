// P1-3 completion summary and level-select cards: content, persistence and DOM (owner: product).
import { describe, expect, it } from 'vitest';
import type { GameAction } from '../../../src/contracts';
import { PRODUCT_STRINGS_EN, fmt, pt } from '../../../src/content/product-strings';
import { LEVEL_1 } from '../../../src/data/level1';
import { LEVEL_2 } from '../../../src/data/level2';
import { existsSync } from 'node:fs';
import type { LevelRow } from '../../../src/app/shell';
import {
  DEFAULT_PROFILE,
  betterSummary,
  decodeEnvelope,
  encodeEnvelope,
  recordCompletion,
  validateProfile,
  validateSummary,
  type LevelSummaryStats,
} from '../../../src/persist';
import { createHud } from '../../../src/ui/hud';
import { HudTracker, buildHudModel, sledView } from '../../../src/ui/hud-model';
import { TREK_MAPS } from '../../../src/ui/level-map';
import { LEVELS } from '../../../src/content/levels';
import { frontierIndex, levelCardModel, openingIndex, renderLevelMap } from '../../../src/ui/level-select';
import { STRINGS_EN } from '../../../src/ui/strings';
import {
  campCondition,
  formatTicks,
  highlightKey,
  personalBestNote,
  summaryButtons,
  summaryRows,
  summaryStats,
} from '../../../src/ui/summary';
import { makeSnapshot } from '../hud-level/snapshot-factory';

const base: LevelSummaryStats = {
  ticks: 4820,
  survivorsRescued: 3,
  survivorsTotal: 3,
  cachesFound: 2,
  cachesTotal: 5,
  endFuelFraction: 0.5,
  collapses: 1,
};

function wonSnapshot() {
  return makeSnapshot({
    phase: 'won',
    tick: 7220,
    timeSec: 361,
    camp: { buildings: { furnace: 1 }, fuel: 5, maxFuel: 10 },
    survivors: [{ id: 'survivor-mara', position: { x: 0, y: 0 }, status: 'worker', condition: 100, role: 'stoker', progress: 0 }],
    resources: [
      { id: 'food-cache-optional', position: { x: 0, y: 0 }, resource: 'food', remaining: 0, revealed: true },
      { id: 'coal-cache-optional', position: { x: 0, y: 0 }, resource: 'coal', remaining: 2, revealed: false },
      { id: 'wood-far', position: { x: 0, y: 0 }, resource: 'wood', remaining: 0, revealed: true },
    ],
  });
}

describe('summary stats', () => {
  it('derives rescued, time, optional caches, fuel and collapses from the final snapshot', () => {
    const s = summaryStats(wonSnapshot(), LEVEL_1, 2);
    expect(s).toEqual({
      ticks: 7220,
      survivorsRescued: 1,
      survivorsTotal: 1,
      cachesFound: 1,
      cachesTotal: 4, // Level 1 authors four optional caches
      endFuelFraction: 0.5,
      stars: 3,
      collapses: 2,
    });
    expect(validateSummary(s)).toEqual(s);
  });

  it('records sled use only when the sled was attached', () => {
    const snap = makeSnapshot({ phase: 'won' });
    const withSled = { ...snap, sled: { id: 's', position: { x: 0, y: 0 }, attached: true, available: false, headingRad: 0, capacityBonus: 6 } };
    expect(summaryStats(withSled, LEVEL_2, 0).sledUsed).toBe(true);
    expect('sledUsed' in summaryStats({ ...withSled, sled: { ...withSled.sled, attached: false } }, LEVEL_2, 0)).toBe(false);
  });

  it('maps end fuel to a camp condition', () => {
    expect([0.9, 0.6, 0.59, 0.3, 0.29, 0.01, 0].map(campCondition)).toEqual(['blazing', 'blazing', 'steady', 'steady', 'low', 'low', 'embers']);
  });

  it('picks one highlight, most notable first', () => {
    expect(highlightKey({ ...base, cachesFound: 5, sledUsed: true, collapses: 0 })).toBe('summary.highlight.allCaches');
    expect(highlightKey({ ...base, sledUsed: true, collapses: 0 })).toBe('summary.highlight.sled');
    expect(highlightKey({ ...base, collapses: 0 })).toBe('won.highlight.noCollapse');
    expect(highlightKey({ ...base, endFuelFraction: 0.8 })).toBe('summary.highlight.blazing');
    expect(highlightKey(base)).toBe('won.highlight.default');
    // No optional caches in the level never counts as "found them all".
    expect(highlightKey({ ...base, cachesFound: 0, cachesTotal: 0 })).toBe('won.highlight.default');
  });

  it('shows four rows with plain values', () => {
    expect(summaryRows(base).map((r) => [r.id, r.label, r.value])).toEqual([
      ['rescued', 'Survivors rescued', '3/3'],
      ['time', 'Completion time', '4:01'],
      ['caches', 'Optional caches found', '2/5'],
      ['camp', 'Camp condition', 'Steady \u00b7 fuel 50%'],
    ]);
    expect(formatTicks(1200)).toBe('1:00');
  });

  it('writes a personal-best note against the record saved before this run', () => {
    expect(personalBestNote(base, undefined)).toBe('First clear!');
    expect(personalBestNote(base, { completions: 1, bestTicks: 5000, checkpointRetries: 0 })).toBe('New best time!');
    expect(personalBestNote(base, { completions: 2, bestTicks: 4000, checkpointRetries: 0 })).toBe('Best time 3:20');
  });

  it('orders the actions Next, Replay, Level select and omits what is unavailable', () => {
    expect(summaryButtons({ next: 'level-2', levelSelect: true }).map((b) => [b.id, b.label])).toEqual([
      ['next', 'Next level'],
      ['replay', 'Replay'],
      ['level-select', 'Level select'],
    ]);
    expect(summaryButtons({ next: null, levelSelect: false }).map((b) => b.id)).toEqual(['replay']);
  });
});

describe('summary persistence', () => {
  it('saves the last summary and keeps the best (more rescued, more caches, then faster)', () => {
    let p = recordCompletion(DEFAULT_PROFILE, 'level-1', base.ticks, base);
    expect(p.levels['level-1']).toMatchObject({ completions: 1, bestTicks: 4820, lastSummary: base, bestSummary: base });
    const faster = { ...base, ticks: 4000, cachesFound: 1 };
    p = recordCompletion(p, 'level-1', faster.ticks, faster);
    expect(p.levels['level-1']).toMatchObject({ bestTicks: 4000, lastSummary: faster, bestSummary: base });
    const better = { ...base, ticks: 4500, cachesFound: 4 };
    p = recordCompletion(p, 'level-1', better.ticks, better);
    expect(p.levels['level-1']?.bestSummary).toEqual(better);
    expect(betterSummary(better, { ...better, ticks: 4400 }).ticks).toBe(4400);
    expect(betterSummary(better, { ...better })).toBe(better); // ties keep the existing best
  });

  it('round-trips through the save envelope, sledUsed included, and still accepts P0 calls', () => {
    const s = { ...base, sledUsed: true };
    const p = recordCompletion(DEFAULT_PROFILE, 'level-2', s.ticks, s);
    expect(decodeEnvelope('profile', encodeEnvelope('profile', p))).toEqual(p);
    expect(recordCompletion(DEFAULT_PROFILE, 'level-1', 100).levels['level-1']).toEqual({ completions: 1, bestTicks: 100, checkpointRetries: 0 });
    expect(validateSummary({ ...base, sledUsed: 'yes' })).toEqual(base);
    const old = validateProfile({ completedLevels: ['level-1'], levels: { 'level-1': { completions: 1, bestTicks: 9, checkpointRetries: 0, bestSummary: { ...base, sledUsed: true } } } });
    expect(old?.levels['level-1']?.bestSummary?.sledUsed).toBe(true);
  });
});

describe('completion screen model', () => {
  it('adds summary rows and keeps the P0 stats list unchanged', () => {
    const m = new HudTracker({ level: LEVEL_1 }).update(wonSnapshot());
    if (m.overlay?.kind !== 'won') throw new Error('expected won');
    expect(m.overlay.stats.map((s) => s.value)).toEqual(['1', '6:01', '1', '50%']);
    expect(m.overlay.rows.map((r) => r.value)).toEqual(['1/1', '6:01', '1/4', 'Steady \u00b7 fuel 50%']);
    expect(m.overlay.highlight).toBe('No survivor collapsed');
    expect(m.overlay.summary.collapses).toBe(0);
  });
});

describe('sled HUD chip', () => {
  const sled = { id: 'sled-road', position: { x: 2, y: 2 }, attached: false, available: true, headingRad: 0, capacityBonus: 6 };
  it('hints when an available sled is near and shows the bonus while attached', () => {
    expect(sledView(makeSnapshot({ player: { position: { x: 3, y: 3 } } }))).toBeNull();
    expect(sledView({ ...makeSnapshot({ player: { position: { x: 3, y: 3 } } }), sled })).toEqual({ state: 'nearby', text: 'Walk onto the sled to carry more' });
    expect(sledView({ ...makeSnapshot({ player: { position: { x: 12, y: 12 } } }), sled })).toBeNull();
    expect(sledView({ ...makeSnapshot(), sled: { ...sled, available: false } })).toBeNull();
    expect(sledView({ ...makeSnapshot(), sled: { ...sled, attached: true, available: false } })).toEqual({ state: 'attached', text: 'Sled +6' });
  });
  it('announces attaching for screen readers', () => {
    const m = buildHudModel(makeSnapshot({ events: [{ tick: 1, type: 'SledAttached', sledId: 'sled-road' }] }));
    expect(m.announcements).toContain('Sled attached. You carry more but turn slower.');
  });
});

describe('level-select card model', () => {
  const row = (over: Partial<LevelRow>): LevelRow => ({ id: 'level-2', name: 'Buried Road', unlocked: true, completed: false, number: 2, previousName: 'First Flame', ...over });

  it('locked: disabled, P0 status suffix and an unlock hint', () => {
    const m = levelCardModel(row({ unlocked: false }));
    expect(m).toMatchObject({ status: 'locked', disabled: true, title: 'Buried Road (locked)', numberLabel: 'Level 2', footer: 'Finish First Flame to unlock', lines: [], feature: null });
    expect(m.tagline).toBe('Pick a road north and repair the broken bridge.');
  });

  it('open and not yet cleared', () => {
    const m = levelCardModel(row({ hasSled: true }));
    expect(m).toMatchObject({ status: 'open', disabled: false, title: 'Buried Road', footer: 'Not cleared yet', feature: 'A sled is parked somewhere here' });
  });

  it('done with a best summary: rescued, best time, caches, camp condition and highlight', () => {
    const m = levelCardModel(
      row({ completed: true, record: { completions: 2, bestTicks: 4000, checkpointRetries: 0, bestSummary: { ...base, collapses: 0 }, lastSummary: base } }),
    );
    expect(m.title).toBe('Buried Road (done)');
    expect(m.lines.map((l) => [l.id, l.value])).toEqual([
      ['rescued', '3/3'],
      ['time', '3:20'],
      ['caches', '2/5'],
      ['camp', 'Steady \u00b7 fuel 50%'],
    ]);
    expect(m.footer).toBe('No survivor collapsed');
  });

  it('done from a P0 save (best time, no summary) still shows the time', () => {
    const m = levelCardModel(row({ completed: true, record: { completions: 1, bestTicks: 2400, checkpointRetries: 0 } }));
    expect(m.lines.map((l) => [l.id, l.value])).toEqual([['time', '2:00']]);
    expect(m.footer).toBe('Play again to record your best run');
  });
});

describe('product strings', () => {
  it('every key is registered, filled and has no leftover placeholders after fmt', () => {
    for (const k of Object.keys(PRODUCT_STRINGS_EN)) {
      const v = pt(k, { n: 1, prev: 'X', a: 1, b: 2, state: 'S', pct: 3, time: '0:01' });
      expect(v, k).not.toBe(k);
      expect(v, k).not.toMatch(/\{\w+\}/);
    }
    // Do not shadow keys the string-table owner already defines.
    for (const k of Object.keys(PRODUCT_STRINGS_EN)) expect(k in STRINGS_EN, k).toBe(false);
    expect(fmt('{a} of {b} {c}', { a: 1, b: 2 })).toBe('1 of 2 {c}');
  });
});

// ---- minimal fake DOM (vitest runs in node without jsdom) ----
class FakeStyle {
  readonly props = new Map<string, string>();
  position = '';
  setProperty(k: string, v: string): void {
    this.props.set(k, v);
  }
}
class FakeEl {
  className = '';
  hidden = false;
  type = '';
  readonly children: FakeEl[] = [];
  readonly attrs = new Map<string, string>();
  readonly style = new FakeStyle();
  readonly listeners = new Map<string, (() => void)[]>();
  parent: FakeEl | null = null;
  private text = '';
  constructor(readonly tagName: string, readonly ownerDocument: FakeDoc) {}
  get textContent(): string {
    return this.text + this.children.map((c) => c.textContent).join('');
  }
  set textContent(v: string) {
    this.text = v;
    this.children.length = 0;
  }
  appendChild(c: FakeEl): FakeEl {
    c.parent = this;
    this.children.push(c);
    return c;
  }
  remove(): void {
    if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1);
  }
  setAttribute(k: string, v: string): void {
    this.attrs.set(k, v);
  }
  getAttribute(k: string): string | null {
    return this.attrs.get(k) ?? null;
  }
  addEventListener(t: string, fn: () => void): void {
    this.listeners.set(t, [...(this.listeners.get(t) ?? []), fn]);
  }
  click(): void {
    for (const fn of this.listeners.get('click') ?? []) fn();
  }
  find(id: string): FakeEl | null {
    if (this.attrs.get('data-testid') === id) return this;
    for (const c of this.children) {
      const f = c.find(id);
      if (f) return f;
    }
    return null;
  }
}
class FakeDoc {
  createElement(tag: string): FakeEl {
    return new FakeEl(tag, this);
  }
}

describe('DOM rendering', () => {
  const mapRows: LevelRow[] = [
    { id: 'level-1', name: 'First Flame', unlocked: true, completed: true, number: 1, hasStars: true, parSec: 240, record: { completions: 1, bestTicks: 1200, checkpointRetries: 0, stars: 5, bestSummary: base } },
    { id: 'level-2', name: 'Buried Road', unlocked: true, completed: false, number: 2, previousName: 'First Flame', hasSled: true, hasStars: true, parSec: 300 },
    { id: 'level-3', name: 'Silent Station', unlocked: false, completed: false, number: 3, previousName: 'Buried Road', hasSled: true, hasStars: true, parSec: 360 },
  ];

  it('the level map opens on the next level; choosing a stop shows it and only Play starts it', () => {
    const doc = new FakeDoc();
    const card = doc.createElement('div');
    const started: string[] = [];
    let taps = 0;
    renderLevelMap(card as unknown as HTMLElement, mapRows, (id) => started.push(id), () => taps++);
    const panel = card.find('level-panel')!;
    expect(card.find('levels-star-total')!.textContent).toBe('\u26052/9');
    expect(card.find('level-level-2')!.getAttribute('aria-current')).toBe('true');
    expect(panel.textContent).toContain('A sled is parked');

    const l1 = card.find('level-level-1')!;
    expect(l1.tagName).toBe('button');
    expect(l1.textContent).toContain('(done)');
    expect(card.find('level-level-1-stars')!.textContent).toBe('\u2605\u2606\u2605');
    l1.click();
    expect(started).toEqual([]);
    expect(panel.textContent).toContain('First Flame');
    expect(panel.textContent).toContain('Finish within 4:00');
    expect(card.find('level-level-1-time')!.textContent).toBe('1:00');
    expect(card.find('level-level-1-camp')!.textContent).toBe('Steady \u00b7 fuel 50%');
    expect(card.find('level-play')!.textContent).toBe('Replay');

    // A locked stop can be looked at, but says what opens it instead of starting.
    card.find('level-level-3')!.click();
    expect(card.find('level-play')!.getAttribute('disabled')).toBe('');
    expect(card.find('level-play')!.textContent).toBe('Finish Buried Road to unlock');
    expect(panel.textContent).not.toContain('sled'); // no spoilers while locked
    card.find('level-play')!.click();
    card.find('level-level-3')!.click();
    expect(started).toEqual([]);

    card.find('level-level-2')!.click();
    card.find('level-play')!.click();
    expect(started).toEqual(['level-2']);
    // Pressing the chosen stop again starts it too (Enter, Space or a double-click).
    card.find('level-level-2')!.click();
    expect(started).toEqual(['level-2', 'level-2']);
    expect(taps).toBe(7);
  });

  it('comes back to the level last looked at, or the one after it once that is won', () => {
    expect(frontierIndex(mapRows)).toBe(1);
    expect(frontierIndex(mapRows.map((r) => ({ ...r, unlocked: true, completed: true })))).toBe(2);
    expect(openingIndex(mapRows, null)).toBe(1);
    expect(openingIndex(mapRows, { id: 'level-1', done: true })).toBe(0);
    expect(openingIndex(mapRows, { id: 'level-1', done: false })).toBe(1);
    expect(openingIndex(mapRows, { id: 'level-3', done: false })).toBe(1); // locked again after a reset
  });

  it('every level has a stop on both maps, inside the picture, and a picture of its own', () => {
    for (const m of TREK_MAPS) {
      expect(m.stops.length).toBe(LEVELS.length);
      for (const [x, z] of m.stops) expect(x > 1 && x < m.width - 1 && z > 3 && z < m.depth - 1).toBe(true);
      for (let i = 0; i < m.stops.length; i++) for (let j = 0; j < i; j++) {
        const [a, b] = [m.stops[i]!, m.stops[j]!];
        expect(Math.hypot(a[0] - b[0], a[1] - b[1]), `${m.id} ${j + 1}-${i + 1}`).toBeGreaterThan(3.5);
      }
    }
    for (const l of LEVELS) expect(existsSync(`src/ui/level-art/${l.id}.webp`), l.id).toBe(true);
  });

  it('the completion dialog shows rows, highlight, note and Next/Replay/Level select in order', () => {
    const doc = new FakeDoc();
    const root = doc.createElement('div');
    const clicked: string[] = [];
    const hud = createHud(root as unknown as HTMLElement, {
      level: LEVEL_1,
      replaceWonButtons: true,
      summaryNote: () => 'First clear!',
      extraButtons: (kind) =>
        kind === 'won' ? summaryButtons({ next: 'level-2', levelSelect: true }).map((b) => ({ id: b.id, label: b.label, onClick: () => clicked.push(b.id) })) : [],
      dispatch: (_a: GameAction) => {},
    });
    hud.update(wonSnapshot());
    expect(root.find('hud-summary-rescued')!.textContent).toBe('1/1');
    expect(root.find('hud-summary-time')!.textContent).toBe('6:01');
    expect(root.find('hud-summary-caches')!.textContent).toBe('1/4');
    expect(root.find('hud-summary-camp')!.textContent).toBe('Steady \u00b7 fuel 50%');
    expect(root.find('hud-summary-highlight')!.textContent).toBe('No survivor collapsed');
    expect(root.find('hud-summary-note')!.textContent).toBe('First clear!');
    const next = root.find('hud-btn-next')!;
    expect(next.className).toBe('fr-btn'); // primary
    expect(root.find('hud-btn-replay')!.className).toContain('fr-btn-secondary');
    expect(root.find('hud-btn-replay-default')).toBeNull();
    const actions = next.parent!;
    expect(actions.children.map((c) => c.getAttribute('data-testid'))).toEqual(['hud-btn-next', 'hud-btn-replay', 'hud-btn-level-select']);
    next.click();
    root.find('hud-btn-level-select')!.click();
    expect(clicked).toEqual(['next', 'level-select']);
    expect(hud.collapses).toBe(0);
  });

  it('shows the sled chip with the art icon', () => {
    const doc = new FakeDoc();
    const root = doc.createElement('div');
    const hud = createHud(root as unknown as HTMLElement);
    const sledSnap = { ...makeSnapshot(), sled: { id: 's', position: { x: 0, y: 0 }, attached: true, available: false, headingRad: 0, capacityBonus: 6 } };
    hud.update(sledSnap);
    const chip = root.find('hud-sled')!;
    expect(chip.hidden).toBe(false);
    expect(chip.textContent).toBe('Sled +6');
    expect(chip.children[0]!.getAttribute('src')).toBe('assets/icons/sled.svg');
    hud.update(makeSnapshot({ tick: 2 }));
    expect(chip.hidden).toBe(true);
  });
});
