// P1 access_i18n: automated accessibility checks and an "untranslated text" sweep.
// The checks are a small, dependency-free audit (no axe-core in this project): accessible names
// on every button, a label for every field, unique ids, labelled modal dialogs, image alt text,
// slider value text, a polite live region, WCAG contrast for the UI palette, and keyboard routing.
// The sweep renders every shell screen, the level cards, the HUD through real Level 1-3 play, the
// worker panel, the sled chip, the summary and the world labels in Spanish, and fails on any
// English text that has a Spanish translation.
import { afterEach, describe, expect, it } from 'vitest';
import type { GameAction, LevelData, SimSnapshot } from '../../../src/contracts';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { getLevel } from '../../../src/content/levels';
import { buildSceneView } from '../../../src/game/view-model';
import { englishCatalog } from '../../../src/i18n/catalog';
import { localeTable, setLocale } from '../../../src/i18n/runtime';
import { FOCUS_LAYERS, nextFocusIndex, topLayer } from '../../../src/input/focus';
import { gameKeyAllowed } from '../../../src/input/input-adapter';
import { DEFAULT_SETTINGS, NOTICES } from '../../../src/persist';
import { createSim } from '../../../src/sim';
import { createHud } from '../../../src/ui/hud';
import { renderLevelMap } from '../../../src/ui/level-select';
import { createScreens, localizeNotice, type ScreenHandlers } from '../../../src/ui/screens';
import { t } from '../../../src/ui/strings';
import { createWorkerPanel } from '../../../src/ui/workers';
import { showUpdatePrompt } from '../../../src/pwa/update-prompt';
import { Autoplay } from '../../integration/autoplay';
import { Level2Bot } from '../../integration/level2-bot';
import { Level3Autoplay } from '../../integration/level3-autoplay';
import { makeSnapshot } from '../hud-level/snapshot-factory';
import { makeRoot, visibleTexts, type FakeDoc, type FakeEl } from './fake-dom';

afterEach(() => {
  setLocale('en');
});

const handlers = (over: Partial<ScreenHandlers> = {}): ScreenHandlers => ({
  onPlay: () => {},
  onContinue: () => {},
  onSettings: () => {},
  onLevels: () => {},
  onStartLevel: () => {},
  onBack: () => {},
  onSetting: () => {},
  onReset: () => {},
  onResume: () => {},
  onUnlockAudio: () => {},
  renderLevels: (card, rows, start) => renderLevelMap(card, rows, start),
  ...over,
});

const levelRows = () => [
  {
    id: 'level-1', name: t('level1.name'), unlocked: true, completed: true, number: 1,
    record: {
      completions: 2, bestTicks: 4000, lastPlayedAt: null,
      bestSummary: { ticks: 4000, survivorsRescued: 1, survivorsTotal: 1, cachesFound: 1, cachesTotal: 2, endFuelFraction: 0.8, collapses: 0 },
    } as never,
  },
  { id: 'level-2', name: t('level2.name'), unlocked: true, completed: false, number: 2, hasSled: true },
  { id: 'level-3', name: t('level3.name'), unlocked: false, completed: false, number: 3, previousName: t('level2.name'), hasSled: true },
];

/** Render every shell screen state into one root, returning snapshots of each. */
function renderAllScreens(locale = 'en'): { root: FakeEl; doc: FakeDoc; states: { name: string; root: FakeEl }[] } {
  const states: { name: string; root: FakeEl }[] = [];
  const { root, doc } = makeRoot();
  const s = createScreens(root as unknown as HTMLElement, handlers());
  const shot = (name: string): void => {
    states.push({ name, root });
    audits.push(...audit(root, name));
    texts.push(...visibleTexts(root));
  };
  const settings = { ...DEFAULT_SETTINGS, locale };
  s.applySettings(settings);
  s.showLoading();
  shot('loading');
  s.showTitle({ canContinue: true, canLevelSelect: true, notice: `${NOTICES.runRecovered} ${NOTICES.settingsLost}` });
  shot('title');
  s.showSettings({ settings, canDisableTutorials: false });
  shot('settings');
  root.get('reset-progress').click();
  shot('settings-reset-confirm');
  s.showLevels(levelRows());
  shot('levels');
  s.hideMenus();
  s.showResume();
  shot('resume');
  s.hideResume();
  return { root, doc, states };
}

let audits: string[] = [];
let texts: string[] = [];

/** Dependency-free accessibility audit of the visible tree. Returns a list of problems. */
function audit(root: FakeEl, where: string): string[] {
  const out: string[] = [];
  const shownEls = [...root.descendants()].filter((e) => e.shown);
  const ids = new Map<string, number>();
  for (const e of [...root.descendants()]) if (e.id) ids.set(e.id, (ids.get(e.id) ?? 0) + 1);
  for (const [id, n] of ids) if (n > 1) out.push(`${where}: duplicate id ${id}`);
  const name = (e: FakeEl): string => (e.getAttribute('aria-label') ?? e.textContent).trim();
  for (const e of shownEls) {
    const tag = e.tagName;
    if (tag === 'BUTTON') {
      if (name(e) === '') out.push(`${where}: button ${e.getAttribute('data-testid')} has no accessible name`);
      if (e.getAttribute('type') !== 'button') out.push(`${where}: button ${e.getAttribute('data-testid')} lacks type=button`);
    }
    if (tag === 'INPUT' || tag === 'SELECT') {
      const label = e.id ? root.querySelector(`label[for="${e.id}"]`) : null;
      if (!e.getAttribute('aria-label') && (!label || label.textContent.trim() === '')) out.push(`${where}: field ${e.id || e.getAttribute('data-testid')} has no label`);
      if (e.type === 'range' && !e.getAttribute('aria-valuetext')) out.push(`${where}: slider ${e.id} has no value text`);
    }
    if (tag === 'IMG' && e.getAttribute('alt') === null) out.push(`${where}: img without alt`);
    if (e.getAttribute('role') === 'dialog') {
      if (e.getAttribute('aria-modal') !== 'true') out.push(`${where}: dialog ${e.getAttribute('data-testid')} is not aria-modal`);
      const by = e.getAttribute('aria-labelledby');
      const labelled = (by && root.querySelector(`#${by}`)?.textContent.trim()) || e.getAttribute('aria-label') || e.querySelector('h2')?.textContent.trim();
      if (!labelled && e.children.length > 0) out.push(`${where}: dialog ${e.getAttribute('data-testid')} has no label`);
    }
    if (tag === 'FIELDSET' && !e.querySelector('legend')?.textContent.trim()) out.push(`${where}: fieldset without legend`);
  }
  if (!root.querySelector('[aria-live="polite"]')) out.push(`${where}: no polite live region`);
  return out;
}

describe('automated accessibility audit', () => {
  it('every shell screen passes in English and Spanish', () => {
    for (const lang of ['en', 'es']) {
      setLocale(lang);
      audits = [];
      texts = [];
      renderAllScreens(lang);
      expect(audits, lang).toEqual([]);
      expect(texts).toContain(lang === 'es' ? 'Jugar' : 'Play');
    }
  });

  it('each screen has a heading and moves focus to its first control', () => {
    const { root, doc } = makeRoot();
    const s = createScreens(root as unknown as HTMLElement, handlers());
    s.showTitle({ canContinue: false, canLevelSelect: true, notice: null });
    expect(root.get('screen').querySelector('h1')?.textContent).toBe('Frostline Rescue');
    expect(doc.activeElement?.getAttribute('data-testid')).toBe('title-play');
    expect(root.get('title-continue').disabled).toBe(true);
    s.showSettings({ settings: DEFAULT_SETTINGS, canDisableTutorials: true });
    expect(root.get('screen').querySelector('h2')?.textContent).toBe('Settings');
    expect(doc.activeElement?.getAttribute('data-testid')).toBe('setting-mute');
    s.showLevels(levelRows());
    expect(doc.activeElement?.getAttribute('data-testid')).toBe('level-level-2'); // the next level to play
    root.get('level-level-3').click();
    expect(root.get('level-play').disabled).toBe(true);
    root.get('level-level-3').dispatch('keydown', { key: 'ArrowLeft' });
    expect(doc.activeElement?.getAttribute('data-testid')).toBe('level-level-2');
    expect(root.get('level-play').disabled).toBe(false);
    s.showResume();
    expect(doc.activeElement?.getAttribute('data-testid')).toBe('resume-btn');
  });

  it('announces screen changes politely', () => {
    const { root } = makeRoot();
    const s = createScreens(root as unknown as HTMLElement, handlers());
    const live = root.get('a11y-live');
    expect(live.getAttribute('role')).toBe('status');
    s.showTitle({ canContinue: false, canLevelSelect: false, notice: null });
    expect(live.textContent.trim()).toBe('Title screen');
    s.hideMenus();
    expect(live.textContent.trim()).toBe('Level started');
    s.announce('Same');
    const first = live.textContent;
    s.announce('Same');
    expect(live.textContent).not.toBe(first); // repeated messages are re-announced
  });

  it('HUD, worker panel, sled chip and PWA prompt pass the audit', () => {
    const { root, doc } = makeRoot();
    const hud = createHud(root as unknown as HTMLElement, { level: getLevel('level-2')!, extraButtons: () => [{ id: 'x', label: 'Extra', onClick: () => {} }] });
    hud.update(makeSnapshot({ phase: 'paused' }));
    expect(audit(root, 'hud-paused')).toEqual([]);
    hud.update(makeSnapshot({ phase: 'failed', failure: { reason: 'furnace-out' }, checkpointAvailable: false }));
    expect(audit(root, 'hud-failed')).toEqual([]);
    const panel = createWorkerPanel(root as unknown as HTMLElement, () => {});
    panel.update(makeSnapshot({ survivors: [{ id: 'survivor-ines', status: 'worker', role: 'stoker', position: { x: 1, y: 1 }, condition: 100, progress: 0 }] as never }));
    root.get('workers-toggle').click();
    expect(audit(root, 'workers')).toEqual([]);
    expect(root.get('assign-survivor-ines-stoker').getAttribute('aria-pressed')).toBe('true');
    showUpdatePrompt(doc as unknown as Document, () => {});
    expect(audit(doc.body, 'pwa')).toEqual([]);
  });
});

describe('colour-independent states', () => {
  it('pad and survivor states differ by text, not only tint', () => {
    const snap = makeSnapshot({
      camp: {
        pads: [
          { id: 'a', building: 'furnace', level: 1, position: { x: 1, y: 1 }, cost: { wood: 6 }, state: 'locked', progress: 0 },
          { id: 'b', building: 'furnace', level: 1, position: { x: 1, y: 1 }, cost: { wood: 6 }, state: 'unaffordable', progress: 0 },
          { id: 'c', building: 'furnace', level: 1, position: { x: 1, y: 1 }, cost: { wood: 6 }, state: 'affordable', progress: 0 },
          { id: 'd', building: 'furnace', level: 1, position: { x: 1, y: 1 }, cost: { wood: 6 }, state: 'building', progress: 0.5 },
        ],
      } as never,
    });
    const labels = buildSceneView(snap, null, 1).pads.map((p) => p.label);
    expect(new Set(labels).size).toBe(labels.length);
    expect(labels).toEqual(['LOCKED', '6 wood', 'BUILD 6 wood', 'BUILDING 50%']);
    setLocale('es');
    expect(buildSceneView(snap, null, 1).pads.map((p) => p.label)).toEqual(['BLOQUEADO', '6 madera', 'CONSTRUIR 6 madera', 'CONSTRUYENDO 50%']);
  });

  it('warning and state styles add an icon or pattern next to the colour', () => {
    const { root } = makeRoot();
    createScreens(root as unknown as HTMLElement, handlers());
    const css = root.querySelector('style')!.textContent;
    for (const sel of ['.fr-fuel:is([data-warning=low]', '[data-warning=critical],[data-warning=out])::before', '.fr-cond[data-low=true]::before', '.fr-forecast[data-mode=blizzard]::before', '.fr-role[aria-pressed=true]::before', ':focus-visible']) {
      expect(css, sel).toContain(sel);
    }
  });
});

/** WCAG relative luminance contrast. */
function contrast(a: string, b: string): number {
  const lum = (hex: string): number => {
    const n = parseInt(hex.slice(1), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

describe('contrast', () => {
  it('menu text and focus ring colours meet WCAG AA', () => {
    const pairs: [string, string, number][] = [
      ['#1D3142', '#FFB347', 4.5], // primary button
      ['#1D3142', '#E8EEF5', 4.5], // secondary button
      ['#1D3142', '#b8cde2', 4.5], // screen gradient, darker end
      ['#1D3142', '#dfe9f2', 4.5], // screen gradient, lighter end
      ['#7a3b00', '#fff3d6', 4.5], // save notice
      ['#FFFFFF', '#1D3142', 4.5], // toast and resume card
      ['#FFD27A', '#1D3142', 3], // focus ring against its dark halo (non-text, 3:1)
    ];
    for (const [fg, bg, min] of pairs) expect(contrast(fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(min);
  });
});

describe('keyboard routing', () => {
  it('focused HUD buttons keep Space/Enter; movement and Escape still reach the game', () => {
    const ui = { editable: false, menu: false, ui: true };
    expect(gameKeyAllowed('Space', ui)).toBe(false);
    expect(gameKeyAllowed('Enter', ui)).toBe(false);
    expect(gameKeyAllowed('KeyW', ui)).toBe(true);
    expect(gameKeyAllowed('ArrowLeft', ui)).toBe(true);
    expect(gameKeyAllowed('Escape', ui)).toBe(true);
    const body = { editable: false, menu: false, ui: false };
    expect(gameKeyAllowed('Space', body)).toBe(true);
    expect(gameKeyAllowed('KeyQ', body)).toBe(false);
    expect(gameKeyAllowed('ArrowUp', { editable: true, menu: false, ui: true })).toBe(false); // sliders, selects
    expect(gameKeyAllowed('Escape', { editable: false, menu: true, ui: true })).toBe(false); // menus: Escape = Back
  });

  it('Tab wraps inside the top-most layer', () => {
    expect(nextFocusIndex(-1, 3, false)).toBe(0);
    expect(nextFocusIndex(-1, 3, true)).toBe(2);
    expect(nextFocusIndex(2, 3, false)).toBe(0);
    expect(nextFocusIndex(0, 3, true)).toBe(2);
    expect(nextFocusIndex(0, 0, false)).toBe(-1);
    const { root } = makeRoot();
    const s = createScreens(root as unknown as HTMLElement, handlers());
    s.showTitle({ canContinue: false, canLevelSelect: false, notice: null });
    expect(topLayer(root as unknown as ParentNode)?.getAttribute('data-testid')).toBe('screen');
    s.hideMenus();
    s.showResume();
    expect(topLayer(root as unknown as ParentNode)?.getAttribute('data-testid')).toBe('resume-overlay');
    expect(FOCUS_LAYERS[0]).toContain('resume-overlay');
  });

  it('menus and the resume overlay are marked so game keys never fire there', () => {
    const { root } = makeRoot();
    createScreens(root as unknown as HTMLElement, handlers());
    expect(root.get('screen').hasAttribute('data-no-game-keys')).toBe(true);
    expect(root.get('resume-overlay').hasAttribute('data-no-game-keys')).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------
// Untranslated-text sweep.

function englishOnly(): string[] {
  const en = englishCatalog();
  const es = localeTable('es');
  return Object.keys(en)
    .filter((k) => en[k] !== es[k])
    .map((k) => en[k]!.replace(/\{\w+\}/g, '').trim())
    .filter((v) => v.length >= 4 && /[a-z]{3}/i.test(v));
}

function leaks(found: readonly string[]): string[] {
  const en = englishOnly();
  const out = new Set<string>();
  for (const text of found) {
    for (const v of en) {
      const parts = v.split(/\s+/);
      // Whole-phrase match (word-bounded) of an English string that has a Spanish translation.
      const re = new RegExp(`(^|[^\\p{L}])${parts.map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+')}($|[^\\p{L}])`, 'u');
      if (re.test(text)) out.add(`"${v}" in "${text}"`);
    }
  }
  return [...out];
}

function botFor(level: LevelData): { act(s: SimSnapshot): GameAction[] } {
  if (level.id === 'level-1') return new Autoplay(level);
  if (level.id === 'level-2') return new Level2Bot(level);
  return new Level3Autoplay(level);
}

describe('no untranslated text in Spanish', () => {
  it('the sweep detects English text', () => {
    expect(leaks(['Retry from checkpoint'])).not.toEqual([]);
    expect(leaks(['Pulsa: Back'])).not.toEqual([]);
    expect(leaks(['Reintentar desde el punto de control'])).toEqual([]);
  });

  it('shell screens, level cards and save notices', () => {
    setLocale('es');
    audits = [];
    texts = [];
    renderAllScreens('es');
    expect(leaks(texts)).toEqual([]);
    expect(texts).toContain('Jugar');
    expect(localizeNotice(`${NOTICES.runRecovered} ${NOTICES.settingsLost}`)).not.toMatch(/damaged|defaults/);
  });

  it('HUD, summaries, worker panel and world labels through real play of all three levels', () => {
    setLocale('es');
    const found: string[] = [];
    for (const id of ['level-1', 'level-2', 'level-3']) {
      const level = getLevel(id)!;
      const { root } = makeRoot();
      let clock = 0;
      /** Show how a run ended: first the celebration or the slump, then the card. */
      const showEnding = (s: SimSnapshot): void => {
        hud.update(s);
        found.push(...visibleTexts(root));
        clock += 5000;
        hud.update(s);
        found.push(...visibleTexts(root));
      };
      const hud = createHud(root as unknown as HTMLElement, {
        level,
        now: () => clock,
        replaceWonButtons: true,
        summaryNote: () => t('summary.note.firstClear'),
        extraButtons: (kind) => (kind === 'paused' ? [{ id: 'pause-settings', label: t('hud.pauseSettings'), onClick: () => {} }] : [{ id: 'next', label: t('summary.btn.next'), onClick: () => {} }]),
      });
      const panel = createWorkerPanel(root as unknown as HTMLElement, () => {});
      const sim = createSim({ level, balance: DEFAULT_BALANCE });
      const bot = botFor(level);
      let snap = sim.snapshot();
      let prev: SimSnapshot | null = null;
      for (let t2 = 0; t2 < 20 * 60 * 20 && snap.phase !== 'won'; t2++) {
        prev = snap;
        snap = sim.step(bot.act(snap));
        if (t2 % 25 === 0 || snap.events.length > 0) {
          hud.update(snap);
          panel.update(snap);
          if (root.find('workers-toggle')?.shown && root.get('workers-panel').hidden) root.get('workers-toggle').click();
          found.push(...visibleTexts(root));
          const view = buildSceneView(snap, prev, 1);
          for (const p of view.pads) found.push(p.label);
          for (const s of view.survivors) if (s.label) found.push(s.label);
        }
      }
      expect(snap.phase).toBe('won');
      showEnding(snap);
      // Pause and failure dialogs, and the sled chip.
      hud.update(makeSnapshot({ phase: 'paused' }));
      found.push(...visibleTexts(root));
      for (const reason of ['furnace-out', 'all-collapsed', 'objective-lost'] as const) {
        showEnding(makeSnapshot({ tick: 9, phase: 'failed', failure: { reason }, checkpointAvailable: true }));
      }
      hud.update(makeSnapshot({ sled: { id: 's', position: { x: 1, y: 1 }, attached: false, available: true, headingRad: 0, capacityBonus: 6 } } as never));
      found.push(...visibleTexts(root));
      hud.update(makeSnapshot({ tick: 3, sled: { id: 's', position: { x: 1, y: 1 }, attached: true, available: false, headingRad: 0, capacityBonus: 6 }, events: [{ type: 'SledAttached', sledId: 's' }] } as never));
      found.push(...visibleTexts(root));
    }
    expect(found.length).toBeGreaterThan(200);
    expect(leaks(found)).toEqual([]);
    // Spot checks that the Spanish text really rendered.
    const all = found.join('\n');
    for (const es of ['El campamento sobrevivi\u00f3', 'Supervivientes rescatados', 'Trineo +6', 'Reintentar desde el punto de control', 'Combustible']) expect(all).toContain(es);
  }, 90_000); // plays three full levels; 30 s timed out on a slow machine under the full parallel run
});
