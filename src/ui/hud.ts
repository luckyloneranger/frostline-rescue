// OWNER: hud-ui-leveldata
// DOM HUD overlay (spec 7.2, 7.4, 7.5, 5.12; docs/visual-direction.md, Mockup A).
// Reads ONLY SimSnapshot via the pure HudModel; user choices go out as typed GameActions.
import type { GameAction, LevelData, SimSnapshot } from '../contracts';
import { HudTracker, type ButtonView, type HudModel } from './hud-model';
import { computeLayout, PALETTE, RESOURCE_COLORS, RESOURCE_GLYPHS, rectToCss, type Rect } from './layout';
import { getLocale } from '../i18n/runtime';
import { t } from './strings';
import { whiteoutAlpha } from './whiteout';

/** Sled HUD icon (art workstream asset, same path as HUD_ICONS.sled in src/game/render-config.ts). */
const SLED_ICON = 'assets/icons/sled.svg';

export interface Hud {
  update(snapshot: SimSnapshot): void;
  destroy(): void;
  /** P1: collapses counted this run (resets on restart, rewinds on checkpoint retry). */
  readonly collapses: number;
}

export interface HudOptions {
  /** Receives HUD button actions (retry, restart, resume, pause, start blizzard). */
  readonly dispatch?: (action: GameAction) => void;
  /** Level data, used for the completion screen's optional-cache count. */
  readonly level?: LevelData;
  readonly fuelThresholds?: readonly number[];
  readonly conditionMax?: number;
  /** Tutorial prompts show only while this returns true (spec 7.3; default true). */
  readonly tutorialsEnabled?: () => boolean;
  /** Extra buttons for the completion and pause dialogs (shell navigation). */
  readonly extraButtons?: (kind: 'won' | 'paused') => readonly ExtraButton[];
  /** When true the default Replay button of the completion dialog is replaced by the extra buttons. */
  readonly replaceWonButtons?: boolean;
  /** P1: personal-best line on the completion dialog (e.g. "New best time!"); null hides it. */
  readonly summaryNote?: () => string | null;
}

export interface ExtraButton {
  readonly id: string;
  readonly label: string;
  readonly onClick: () => void;
}

const CSS = `
.fr-hud{position:absolute;inset:0;pointer-events:none;font-family:Nunito,system-ui,sans-serif;color:${PALETTE.text};z-index:10;user-select:none}
.fr-hud [hidden]{display:none!important}
.fr-panel{position:absolute;box-sizing:border-box;background:${PALETTE.panel};border-radius:12px;padding:6px 10px}
.fr-obj-title{font-size:calc(14px*var(--fr-ts,1));font-weight:800;line-height:1.2}
.fr-obj-progress{font-size:calc(12px*var(--fr-ts,1));font-weight:700;opacity:.9}
.fr-bar{height:6px;border-radius:3px;background:rgba(255,255,255,.2);margin-top:4px;overflow:hidden}
.fr-bar-fill{height:100%;background:${PALETTE.success};width:0}
.fr-forecast{display:flex;align-items:center;justify-content:center;font-size:calc(12px*var(--fr-ts,1));font-weight:800;border-radius:16px;padding:0 8px;text-align:center}
.fr-forecast[data-mode=blizzard]{background:${PALETTE.cold};color:#0E1B26}
.fr-counters{display:flex;flex-wrap:wrap;gap:4px 6px;align-content:flex-start}
.fr-chip{display:inline-flex;align-items:center;gap:3px;font-size:calc(17px*var(--fr-ts,1));font-weight:800}
.fr-glyph{display:inline-flex;width:18px;height:18px;border-radius:5px;align-items:center;justify-content:center;font-size:calc(11px*var(--fr-ts,1));font-weight:800;color:#fff}
.fr-fuel{font-size:calc(12px*var(--fr-ts,1));font-weight:700;width:100%;line-height:1.2}
.fr-fuel[data-warning=low],.fr-fuel[data-warning=very-low]{color:${PALETTE.warm}}
.fr-fuel[data-warning=critical],.fr-fuel[data-warning=out]{color:${PALETTE.danger}}
.fr-capacity{display:flex;align-items:center;gap:6px;padding:0 8px;border-radius:12px}
.fr-capacity .fr-bar{flex:1;margin:0;height:8px}
.fr-capacity .fr-bar-fill{background:${PALETTE.warm}}
.fr-capacity[data-state=prominent]{box-shadow:0 0 10px ${PALETTE.warm}}
.fr-capacity[data-state=full]{box-shadow:0 0 14px ${PALETTE.warmStrong};animation:fr-pulse 0.8s ease-in-out infinite alternate}
.fr-cap-text{font-size:calc(14px*var(--fr-ts,1));font-weight:800;white-space:nowrap}
.fr-cond{display:flex;align-items:center;justify-content:center;font-size:calc(12px*var(--fr-ts,1));font-weight:800;border-radius:14px}
.fr-cond[data-low=true]{color:${PALETTE.danger}}
.fr-btn{pointer-events:auto;min-width:44px;min-height:44px;border:0;border-radius:14px;font:800 14px Nunito,system-ui,sans-serif;background:${PALETTE.warmStrong};color:#1D3142;cursor:pointer}
.fr-btn[disabled]{opacity:.45;cursor:not-allowed}
.fr-btn-secondary{background:#E8EEF5}
.fr-action{position:absolute;border-radius:50%}
.fr-pause{position:absolute;background:${PALETTE.panel};color:#fff}
.fr-overlay{position:absolute;inset:0;pointer-events:auto;display:flex;align-items:center;justify-content:center;background:rgba(14,27,38,.72)}
.fr-dialog{background:#1D3142;border-radius:16px;padding:20px;max-width:80%;text-align:center;display:flex;flex-direction:column;gap:10px}
.fr-dialog h2{margin:0;font-size:calc(20px*var(--fr-ts,1));font-weight:800}
.fr-cause{font-size:calc(16px*var(--fr-ts,1));font-weight:800;color:${PALETTE.warm}}
.fr-hint{font-size:calc(14px*var(--fr-ts,1));font-weight:700;opacity:.9}
.fr-stats{list-style:none;margin:0;padding:0;font-size:calc(14px*var(--fr-ts,1));font-weight:700;text-align:left}
.fr-summary{display:grid;grid-template-columns:1fr auto;gap:4px 12px;margin:0;font-size:calc(14px*var(--fr-ts,1));font-weight:700;text-align:left}
.fr-summary dt{opacity:.85}
.fr-summary dd{margin:0;font-weight:800;text-align:right}
.fr-note{font-size:calc(14px*var(--fr-ts,1));font-weight:800;color:${PALETTE.warm}}
.fr-won-actions{display:flex;flex-direction:column;gap:8px}
.fr-won-actions .fr-btn{min-height:48px;font-size:calc(16px*var(--fr-ts,1))}
.fr-chipstack{position:absolute;display:flex;flex-direction:column-reverse;justify-content:flex-start;align-items:stretch;gap:4px;pointer-events:none}
.fr-chipstack>.fr-panel{position:static;flex:none;min-width:0;max-width:100%;padding:3px 8px;overflow-wrap:anywhere;hyphens:auto}
.fr-chipstack>.fr-panel>span{min-width:0}
.fr-sled{position:absolute;display:flex;align-items:center;justify-content:center;gap:6px;font-size:calc(13px*var(--fr-ts,1));font-weight:800;border-radius:14px;text-align:center;line-height:1.15}
.fr-sled img{width:22px;height:22px;flex:none}
.fr-heater{position:absolute;display:flex;align-items:center;justify-content:center;font-size:calc(13px*var(--fr-ts,1));font-weight:800;border-radius:14px;text-align:center;line-height:1.15}
.fr-hazard{position:absolute;display:flex;align-items:center;justify-content:center;gap:6px;font-size:calc(13px*var(--fr-ts,1));font-weight:800;border-radius:14px;text-align:center;line-height:1.15;border:2px solid ${PALETTE.danger}}
.fr-hazard[data-state=avalanche]{border-style:double;border-width:4px}
.fr-hazard[data-state=ice-critical]{border-style:dashed}
.fr-hazard-icon{flex:none;font-size:calc(18px*var(--fr-ts,1))}
.fr-heater[data-state=nearby],.fr-heater[data-state=carried]{box-shadow:0 0 10px ${PALETTE.warm}}
.fr-sled[data-state=nearby]{box-shadow:0 0 10px ${PALETTE.warm}}
.fr-highlight{font-size:calc(14px*var(--fr-ts,1));font-weight:800;color:${PALETTE.success}}
.fr-prompt{position:absolute;left:50%;transform:translateX(-50%);top:18%;max-width:80%;text-align:center;background:${PALETTE.panel};border-radius:14px;padding:8px 14px;font-size:calc(15px*var(--fr-ts,1));font-weight:800}
.fr-whiteout{position:absolute;inset:0;z-index:-1;pointer-events:none;background:radial-gradient(circle at 50% 50%,rgba(255,255,255,0) 0,rgba(240,246,252,.12) 28%,rgba(240,246,252,.68) 62%,rgba(240,246,252,.9) 100%);opacity:0;transition:opacity .6s}
.fr-high-contrast .fr-panel,.fr-high-contrast .fr-dialog{background:#000;border:2px solid #fff}
.fr-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
@keyframes fr-pulse{from{transform:scale(1)}to{transform:scale(1.04)}}
@media (prefers-reduced-motion: reduce){.fr-capacity[data-state=full]{animation:none}}
`;

function place(el: HTMLElement, r: Rect): void {
  const css = rectToCss(r);
  for (const k of Object.keys(css)) el.style.setProperty(k, css[k] ?? '');
}

/** Chip inside the chip stack: no own position, a minimum height as a share of the stack's height. */
function placeInStack(el: HTMLElement, r: Rect, stack: Rect): void {
  el.style.setProperty('min-height', `${((r.h / stack.h) * 100).toFixed(4)}%`);
}

export function createHud(root: HTMLElement, options: HudOptions = {}): Hud {
  const doc = root.ownerDocument;
  const dispatch = options.dispatch ?? (() => {});
  const tracker = new HudTracker({ level: options.level ?? null, fuelThresholds: options.fuelThresholds, conditionMax: options.conditionMax });

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    e.className = cls;
    parent.appendChild(e);
    return e;
  };

  // Keep a stylesheet position (#game is fixed to the screen); only a static root needs one.
  if (!root.style.position && (typeof getComputedStyle !== 'function' || getComputedStyle(root).position === 'static')) root.style.position = 'relative';
  const hud = doc.createElement('div');
  hud.className = 'fr-hud';
  hud.setAttribute('data-testid', 'hud');
  const style = el('style', '', hud);
  style.textContent = CSS;

  const objective = el('div', 'fr-panel fr-objective', hud);
  objective.setAttribute('data-testid', 'hud-objective');
  const objTitle = el('div', 'fr-obj-title', objective);
  const objProgress = el('div', 'fr-obj-progress', objective);
  const objBar = el('div', 'fr-bar', objective);
  const objFill = el('div', 'fr-bar-fill', objBar);

  const forecast = el('div', 'fr-panel fr-forecast', hud);
  forecast.setAttribute('data-testid', 'hud-forecast');
  forecast.setAttribute('role', 'timer');

  const counters = el('div', 'fr-panel fr-counters', hud);
  counters.setAttribute('data-testid', 'hud-counters');
  const counterChips = el('div', 'fr-counters', counters);
  const fuel = el('div', 'fr-fuel', counters);
  fuel.setAttribute('data-testid', 'hud-fuel');

  const condition = el('div', 'fr-panel fr-cond', hud);
  condition.setAttribute('data-testid', 'hud-condition');

  const capacity = el('div', 'fr-panel fr-capacity', hud);
  capacity.setAttribute('data-testid', 'hud-capacity');
  capacity.setAttribute('role', 'meter');
  const capBar = el('div', 'fr-bar', capacity);
  const capFill = el('div', 'fr-bar-fill', capBar);
  const capText = el('div', 'fr-cap-text', capacity);

  const action = el('button', 'fr-btn fr-action', hud);
  action.setAttribute('data-testid', 'hud-context-action');
  action.setAttribute('type', 'button');
  let actionView: ButtonView | null = null;
  action.addEventListener('click', () => {
    if (actionView?.enabled) dispatch(actionView.action);
  });

  const pause = el('button', 'fr-btn fr-pause', hud);
  pause.setAttribute('data-testid', 'hud-pause');
  pause.setAttribute('type', 'button');
  pause.setAttribute('aria-label', t('hud.pause'));
  pause.textContent = 'II';
  pause.addEventListener('click', () => dispatch({ type: 'PAUSE' }));

  // P2 stage A: sled, heater and hazard chips stack bottom-up in one column (sled lowest). Each chip
  // grows with its text instead of clipping, so Spanish and the largest text size stay inside 390x844.
  const chipStack = el('div', 'fr-chipstack', hud);
  chipStack.setAttribute('data-testid', 'hud-chipstack');
  const sled = el('div', 'fr-panel fr-sled', chipStack);
  sled.setAttribute('data-testid', 'hud-sled');
  sled.hidden = true;
  const sledIcon = el('img', '', sled);
  sledIcon.setAttribute('src', SLED_ICON);
  sledIcon.setAttribute('alt', '');
  sledIcon.setAttribute('aria-hidden', 'true');
  const sledText = el('span', '', sled);
  const heater = el('div', 'fr-panel fr-heater', chipStack);
  heater.setAttribute('data-testid', 'hud-heater');
  heater.hidden = true;
  const heaterText = el('span', '', heater);
  const hazard = el('div', 'fr-panel fr-hazard', chipStack);
  hazard.setAttribute('data-testid', 'hud-hazard');
  hazard.setAttribute('role', 'status');
  hazard.hidden = true;
  const hazardIcon = el('span', 'fr-hazard-icon', hazard);
  hazardIcon.setAttribute('aria-hidden', 'true');
  const hazardText = el('span', '', hazard);

  const whiteout = el('div', 'fr-whiteout', hud);
  whiteout.setAttribute('data-testid', 'hud-whiteout');
  const prompt = el('div', 'fr-prompt', hud);
  prompt.setAttribute('data-testid', 'hud-tutorial');
  prompt.hidden = true;

  const live = el('div', 'fr-sr', hud);
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('data-testid', 'hud-live');

  const overlay = el('div', 'fr-overlay', hud);
  overlay.setAttribute('data-testid', 'hud-overlay');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.hidden = true;
  let overlaySig = '';
  let lastModel: HudModel | null = null;

  root.appendChild(hud);

  function renderCounters(m: HudModel): void {
    const sig = getLocale() + m.counters.map((c) => `${c.resource}:${c.amount}`).join('|');
    if (counterChips.getAttribute('data-sig') === sig) return;
    counterChips.setAttribute('data-sig', sig);
    counterChips.textContent = '';
    for (const c of m.counters) {
      const chip = el('span', 'fr-chip', counterChips);
      chip.setAttribute('data-resource', c.resource);
      chip.setAttribute('aria-label', `${c.label} ${c.amount}`);
      const g = el('span', 'fr-glyph', chip);
      // The picture covers the letter, which stays as the fallback if the image cannot load.
      g.style.setProperty('background', RESOURCE_COLORS[c.resource]);
      if (typeof Image === 'function') {
        const img = new Image();
        img.onload = () => {
          g.style.setProperty('background', `#e6f0fa url(assets/icons/${c.resource}.svg) center/90% no-repeat`);
          g.style.setProperty('color', 'transparent');
        };
        img.src = `assets/icons/${c.resource}.svg`;
      }
      // P1 i18n: the letter follows the UI language (a11y.glyph.*); the chip label names it in full.
      const glyphKey = `a11y.glyph.${c.resource}`;
      const glyph = t(glyphKey);
      g.textContent = glyph === glyphKey ? RESOURCE_GLYPHS[c.resource] : glyph;
      g.setAttribute('aria-hidden', 'true');
      const n = el('span', 'fr-num', chip);
      n.textContent = String(c.amount);
    }
  }

  function renderOverlay(m: HudModel): void {
    const o = m.overlay;
    const note = o?.kind === 'won' ? (options.summaryNote?.() ?? null) : null;
    const sig = o ? JSON.stringify(o) + (note ?? '') + (o.kind === 'won' || o.kind === 'paused' ? (options.extraButtons?.(o.kind) ?? []).map((x) => x.id + x.label).join(',') : '') : '';
    if (sig === overlaySig) return;
    overlaySig = sig;
    overlay.textContent = '';
    overlay.hidden = o === null;
    overlay.setAttribute('data-kind', o?.kind ?? '');
    if (!o) return;
    const dialog = el('div', 'fr-dialog', overlay);
    const h = el('h2', 'fr-title', dialog);
    h.textContent = o.title;
    if (o.kind === 'failure') {
      const cause = el('div', 'fr-cause', dialog);
      cause.setAttribute('data-testid', 'hud-failure-cause');
      cause.textContent = o.cause;
      const hint = el('div', 'fr-hint', dialog);
      hint.textContent = o.hint;
    } else if (o.kind === 'won') {
      // P1 summary (spec 7.5): rescued, time, optional caches, camp condition, highlight.
      const dl = el('dl', 'fr-summary', dialog);
      dl.setAttribute('data-testid', 'hud-summary');
      for (const r of o.rows) {
        const dt = el('dt', '', dl);
        dt.textContent = r.label;
        const dd = el('dd', '', dl);
        dd.setAttribute('data-testid', `hud-summary-${r.id}`);
        dd.textContent = r.value;
      }
      const hl = el('div', 'fr-highlight', dialog);
      hl.setAttribute('data-testid', 'hud-summary-highlight');
      hl.textContent = o.highlight;
      if (note) {
        const n = el('div', 'fr-note', dialog);
        n.setAttribute('data-testid', 'hud-summary-note');
        n.textContent = note;
      }
    }
    const extras = o.kind === 'won' || o.kind === 'paused' ? (options.extraButtons?.(o.kind) ?? []) : [];
    const baseButtons = o.kind === 'won' && options.replaceWonButtons && extras.length > 0 ? [] : o.buttons;
    const actions = o.kind === 'won' ? el('div', 'fr-won-actions', dialog) : dialog;
    for (const x of extras) {
      const xb = el('button', 'fr-btn' + (baseButtons.length > 0 || x !== extras[0] ? ' fr-btn-secondary' : ''), actions);
      xb.setAttribute('type', 'button');
      xb.setAttribute('data-testid', `hud-btn-${x.id}`);
      xb.textContent = x.label;
      xb.addEventListener('click', () => x.onClick());
    }
    baseButtons.forEach((b, i) => {
      const btn = el('button', i === 0 ? 'fr-btn' : 'fr-btn fr-btn-secondary', actions);
      btn.setAttribute('type', 'button');
      btn.setAttribute('data-testid', `hud-btn-${b.id}`);
      btn.textContent = b.label;
      if (!b.enabled) btn.setAttribute('disabled', '');
      btn.addEventListener('click', () => {
        if (b.enabled) dispatch(b.action);
      });
    });
  }

  function render(m: HudModel): void {
    const layout = computeLayout({
      forecastVisible: m.forecast !== null,
      objectiveHasProgress: m.objective?.progressText != null,
      fuelHint: m.fuel !== null && m.fuel.warning !== 'ok',
      counterRows: m.counters.reduce((w, c) => w + 27 + 10 * String(c.amount).length, -6) > 108 ? 2 : 1,
    });

    objective.hidden = m.objective === null;
    if (m.objective) {
      place(objective, layout.objective);
      objTitle.textContent = m.objective.title;
      objProgress.textContent = m.objective.progressText ?? '';
      objProgress.hidden = m.objective.progressText === null;
      objBar.hidden = m.objective.progressText === null;
      objFill.style.setProperty('width', `${Math.round(m.objective.ratio * 100)}%`);
    }

    forecast.hidden = m.forecast === null;
    if (m.forecast) {
      place(forecast, layout.forecast);
      forecast.setAttribute('data-mode', m.forecast.mode);
      forecast.textContent = m.forecast.text;
    }

    renderCounters(m);
    fuel.hidden = m.fuel === null;
    if (m.fuel) {
      fuel.textContent = m.fuel.text;
      fuel.setAttribute('data-warning', m.fuel.warning);
    }
    counters.hidden = m.counters.length === 0 && m.fuel === null;
    place(counters, layout.counters);

    condition.hidden = m.condition === null;
    if (m.condition) {
      place(condition, layout.condition);
      const arrow = m.condition.trend === 'declining' ? '\u2193' : '\u2191';
      condition.textContent = `${t('hud.condition')} ${Math.round(m.condition.value)} ${arrow}`;
      condition.setAttribute('data-trend', m.condition.trend);
      condition.setAttribute('data-low', String(m.condition.low));
    }

    place(capacity, layout.capacity);
    capacity.setAttribute('data-state', m.capacity.state);
    capacity.setAttribute('aria-valuenow', String(m.capacity.carried));
    capacity.setAttribute('aria-valuemax', String(m.capacity.capacity));
    capacity.setAttribute(
      'aria-label',
      `${t('hud.capacity')} ${m.capacity.text}${m.capacity.breakdown.map((b) => `, ${b.label} ${b.amount}`).join('')}`,
    );
    capFill.style.setProperty('width', `${Math.round(m.capacity.ratio * 100)}%`);
    capText.textContent = m.capacity.text;

    actionView = m.contextAction;
    action.hidden = m.contextAction === null;
    if (m.contextAction) {
      place(action, layout.contextAction);
      action.textContent = m.contextAction.label;
    }

    pause.hidden = !m.showPause;
    place(pause, layout.pause);
    pause.setAttribute('aria-label', t('hud.pause'));

    // The stack spans the hazard, heater and sled regions; its bottom is the sled region's bottom.
    const stackRect: Rect = { x: layout.sled.x, y: layout.hazard.y, w: layout.sled.w, h: layout.sled.y + layout.sled.h - layout.hazard.y };
    place(chipStack, stackRect);
    chipStack.hidden = m.sled === null && m.heater === null && m.hazard === null;

    sled.hidden = m.sled === null;
    if (m.sled) {
      placeInStack(sled, layout.sled, stackRect);
      sled.setAttribute('data-state', m.sled.state);
      sledText.textContent = m.sled.text;
    }

    heater.hidden = m.heater === null;
    if (m.heater) {
      placeInStack(heater, layout.heater, stackRect);
      heater.setAttribute('data-state', m.heater.state);
      heaterText.textContent = m.heater.text;
    }

    hazard.hidden = m.hazard === null;
    if (m.hazard) {
      placeInStack(hazard, layout.hazard, stackRect);
      hazard.setAttribute('data-state', m.hazard.state);
      hazardIcon.textContent = m.hazard.state === 'avalanche' ? '\u26A0\u2744' : '\u26A0';
      hazardText.textContent = m.hazard.text;
    }

    if (m.announcements.length > 0) live.textContent = m.announcements.join('. ');

    renderOverlay(m);
  }

  function renderExtras(snapshot: SimSnapshot): void {
    whiteout.style.setProperty('opacity', String(whiteoutAlpha(options.level ?? null, snapshot)));
    let text = '';
    const showing = snapshot.phase === 'playing' || snapshot.phase === 'blizzard';
    if (showing && (options.tutorialsEnabled?.() ?? true)) {
      const id = snapshot.tutorial.activePromptIds[0];
      const def = id ? options.level?.tutorials.find((x) => x.id === id) : undefined;
      if (def) text = t(def.textKey);
    }
    prompt.textContent = text;
    prompt.hidden = text === '';
  }

  return {
    update(snapshot: SimSnapshot): void {
      renderExtras(snapshot);
      const m = tracker.update(snapshot);
      if (m === lastModel) return; // same snapshot passed again this frame
      lastModel = m;
      render(m);
    },
    destroy(): void {
      hud.remove();
    },
    get collapses(): number {
      return tracker.collapses;
    },
  };
}
