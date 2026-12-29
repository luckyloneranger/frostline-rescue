// P2 stage B daily challenge UI: strings (en/es), view model, and the overlay in a fake DOM.
import { afterEach, describe, expect, it } from 'vitest';
import { DAILY_POOL, createDailyStore, selectDaily, summarize, type DailySelection } from '../../../src/daily';
import { DAILY_KEYS, DAILY_STRINGS_EN, DAILY_STRINGS_ES, createDailyScreen, dailyModel, summaryModel } from '../../../src/daily/ui';
import { validateCatalog } from '../../../src/i18n/catalog';
import { setLocale } from '../../../src/i18n/runtime';
import { createMemoryStorage } from '../../../src/persist/storage';
import { STRINGS_EN } from '../../../src/ui/strings';
import { makeRoot, visibleTexts, type FakeEl } from '../access-i18n/fake-dom';

const NOW = new Date(2026, 11, 29, 20, 0, 0);
afterEach(() => setLocale('en'));

describe('daily strings', () => {
  it('cover every challenge and modifier in English and Spanish under daily.*', () => {
    const need = new Set<string>(['daily.open']);
    for (const c of DAILY_POOL) {
      need.add(`daily.challenge.${c.id}`);
      need.add(`daily.modifier.${c.modifier.kind}`);
      need.add(`daily.modifier.${c.modifier.kind}.desc`);
    }
    for (const k of need) {
      expect(k in DAILY_STRINGS_EN, k).toBe(true);
      expect(k in DAILY_STRINGS_ES, k).toBe(true);
    }
    for (const k of DAILY_KEYS) {
      expect(k.startsWith('daily.')).toBe(true);
      expect(k in STRINGS_EN, k).toBe(false);
    }
  });
  it('pass the locale validator', () => {
    expect(validateCatalog().filter((i) => i.key.startsWith('daily.'))).toEqual([]);
  });
});

describe('daily model', () => {
  it('shows today from the local date and flags an existing attempt', async () => {
    const store = createDailyStore(createMemoryStorage());
    const sel = selectDaily(NOW);
    let m = dailyModel(NOW, await store.load());
    expect(m.date).toBe('2026-12-29');
    expect(m.selection?.challenge.id).toBe(sel.challenge.id);
    expect(m.playedToday).toBe(false);
    expect(m.best).toBeNull();
    await store.record(summarize(sel.date, sel.challenge, true, sel.challenge.parSec - 1));
    m = dailyModel(NOW, await store.load());
    expect(m.playedToday).toBe(true);
    expect(m.history).toHaveLength(1);
    expect(m.history[0]?.today).toBe(true);
    expect(m.best).toContain('3 of 3 stars');
  });
  it('summary notes a new best and a kept better attempt', async () => {
    const store = createDailyStore(createMemoryStorage());
    const sel = selectDaily(NOW);
    const good = summarize(sel.date, sel.challenge, true, 10);
    const b0 = await store.load();
    const a0 = await store.record(good);
    expect(summaryModel(good, b0, a0).note).toBe('New best result!');
    const worse = summarize(sel.date, sel.challenge, false, 0);
    const a1 = await store.record(worse);
    const s = summaryModel(worse, a0, a1);
    expect(s.completed).toBe(false);
    expect(s.note).toBe('Your better attempt today is kept.');
  });
});

describe('daily screen (fake DOM)', () => {
  const setup = () => {
    const { root } = makeRoot();
    const started: DailySelection[] = [];
    let exited = 0;
    const store = createDailyStore(createMemoryStorage());
    const screen = createDailyScreen({
      root: root as unknown as HTMLElement,
      store,
      onStart: (s) => started.push(s),
      onExit: () => exited++,
      now: () => NOW,
    });
    return { root, screen, store, started, exits: () => exited };
  };

  it('opens with today, starts, then shows the summary and the played-today state', async () => {
    const { root, screen, started } = setup();
    await screen.open();
    const layer = root.get('daily');
    expect(layer.hidden).toBe(false);
    expect(layer.getAttribute('data-played')).toBe('false');
    expect(root.get('daily-date').textContent).toContain('2026-12-29');
    expect(root.get('daily-start').textContent).toBe('Start challenge');
    root.get('daily-history-empty');
    root.get('daily-start').click();
    expect(started).toHaveLength(1);
    expect(layer.hidden).toBe(true);
    const sel = started[0]!;
    await screen.showResult(summarize(sel.date, sel.challenge, true, sel.challenge.parSec));
    expect(layer.getAttribute('data-mode')).toBe('summary');
    expect(layer.getAttribute('data-stars')).toBe('3');
    expect(root.get('daily-summary-stars').getAttribute('aria-label')).toBe('Stars: 3 of 3');
    root.get('daily-summary-continue').click();
    await new Promise((r) => setTimeout(r, 0));
    expect(layer.getAttribute('data-played')).toBe('true');
    root.get('daily-played');
    expect(root.get('daily-start').textContent).toBe('Play again');
    root.get('daily-history-0');
    expect(root.get('daily-best').textContent).toContain('3 of 3 stars');
  });

  it('Back and Escape leave to the title; every button is a real button', async () => {
    const { root, screen, exits } = setup();
    await screen.open();
    for (const b of root.querySelectorAll<FakeEl>('button')) expect(b.getAttribute('type') ?? b.type).toBe('button');
    root.get('daily-back').click();
    expect(exits()).toBe(1);
    await screen.open();
    root.get('daily').dispatch('keydown', { key: 'Escape' });
    expect(exits()).toBe(2);
    expect(screen.visible).toBe(false);
  });

  it('renders in Spanish', async () => {
    const { root, screen } = setup();
    setLocale('es');
    await screen.open();
    expect(root.get('daily-start').textContent).toBe('Empezar desafío');
    expect(visibleTexts(root)).toContain('Desafío diario');
  });
});
