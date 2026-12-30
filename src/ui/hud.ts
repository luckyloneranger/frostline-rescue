// OWNER: hud-ui-leveldata
// DOM HUD overlay (spec 7.2, 7.4, 7.5, 5.12; docs/visual-direction.md, Mockup A).
// Reads ONLY SimSnapshot via the pure HudModel; user choices go out as typed GameActions.
import { starViews } from './stars';
import type { GameAction, LevelData, SimSnapshot, UpgradeId } from '../contracts';
import { countUp, EndingBeat, OFFER_BEAT_MS, revealPlan, STAR_FIRST_MS, STAR_STEP_MS, type RevealPlan } from './ending-beat';
import { cheerFor, HudTracker, noticeFor, type ButtonView, type HudModel } from './hud-model';
import { computeLayout, PALETTE, RESOURCE_COLORS, RESOURCE_GLYPHS, rectToCss, type Rect } from './layout';
import { getLocale } from '../i18n/runtime';
import { t } from './strings';
import { whiteoutAlpha } from './whiteout';
import { pt } from '../content/product-strings';

/** Sled HUD icon (art workstream asset, same path as HUD_ICONS.sled in src/game/render-config.ts). */
const SLED_ICON = 'assets/icons/sled.svg';

/** How long a message about the cold stays up, in simulation ticks (4.5 s). */
const NOTICE_TICKS = 90;
/** A hint nobody follows gives way after this long (20 s), so it never clutters the whole level. */
const HINT_TICKS = 400;
const UPGRADE_GUARD_MS = 350;
const UPGRADE_ICONS: Readonly<Record<UpgradeId, string>> = { coat: 'coat', pack: 'capacity', boots: 'boots', shovel: 'shovel', hands: 'warmth', embers: 'fuel', crew: 'worker' };

export interface Hud {
  update(snapshot: SimSnapshot): void;
  /** Called for every simulation step, so a message is not missed when several steps share a frame. */
  ingestStep(snapshot: SimSnapshot): void;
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
  /** Star goals reached in earlier runs of this level, as bits. */
  readonly starsBefore?: () => number;
  /** Extra buttons for the completion and pause dialogs (shell navigation). */
  readonly extraButtons?: (kind: 'won' | 'paused') => readonly ExtraButton[];
  /** When true the default Replay button of the completion dialog is replaced by the extra buttons. */
  readonly replaceWonButtons?: boolean;
  /** P1: personal-best line on the completion dialog (e.g. "New best time!"); null hides it. */
  readonly summaryNote?: () => string | null;
  /** False while the completion card's buttons are still unknown; the card waits a moment for them. */
  readonly wonReady?: () => boolean;
  /** Called when the celebration ends. True when the host shows its own result instead of the card. */
  readonly takeOverWon?: () => boolean;
  /** Reduced motion setting: endings show their card at once, without springs. */
  readonly reducedMotion?: () => boolean;
  /** Milliseconds, for the pace of the endings. */
  readonly now?: () => number;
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
.fr-counters{display:flex;flex-wrap:wrap;gap:4px;align-content:flex-start}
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
.fr-cond>*,.fr-cond::before{position:relative}
.fr-cond::before,.fr-cond>span{z-index:1}
.fr-warm-fill{position:absolute!important;left:0;top:0;bottom:0;border-radius:inherit;background:linear-gradient(90deg,#FF7A2E,#FFB347);opacity:.8}
.fr-cond[data-bar=true]{overflow:hidden;font-size:calc(14px*var(--fr-ts,1));border:2px solid rgba(255,255,255,.75);padding:0 8px;text-shadow:0 1px 2px #14283a}
.fr-cond[data-bar=true][data-low=true]{color:#fff;border-color:#bfe9ff;animation:fr-pulse .45s ease-in-out infinite alternate}
.fr-cond[data-bar=true][data-low=true] .fr-warm-fill{background:linear-gradient(90deg,#1d6fd1,#58b7ff)}
.fr-upgrades{display:flex;flex-direction:column;gap:10px;width:min(300px,72vw)}
.fr-upgrade{pointer-events:auto;display:grid;grid-template-columns:52px 1fr auto;grid-template-rows:auto auto;align-items:center;column-gap:12px;text-align:left;border:0;border-radius:16px;padding:12px;min-height:76px;background:#fff;color:#1D3142;font-family:inherit;cursor:pointer;box-shadow:0 4px 0 #b9cbe0;animation:fr-card .28s ease-out backwards}
.fr-upgrade:nth-child(2){animation-delay:.07s}.fr-upgrade:nth-child(3){animation-delay:.14s}
.fr-upgrade:hover,.fr-upgrade:focus-visible{background:#FFF3DB;box-shadow:0 4px 0 ${PALETTE.warmStrong}}
.fr-upgrade:active{transform:translateY(3px);box-shadow:0 1px 0 #b9cbe0}
.fr-upgrade img{grid-row:1/3;width:48px;height:48px;background:#DCEBFA;border-radius:13px;padding:7px;box-sizing:border-box}
.fr-up-title{font-size:calc(18px*var(--fr-ts,1));font-weight:900;align-self:end}
.fr-up-note{font-size:calc(14px*var(--fr-ts,1));font-weight:700;color:#4a6178;align-self:start;grid-column:2}
.fr-up-key{grid-row:1/3;grid-column:3;width:26px;height:26px;border-radius:8px;background:#E8EEF5;display:grid;place-items:center;font-size:14px;font-weight:900;color:#4a6178}
@media (pointer:coarse){.fr-up-key{display:none}}
.fr-stars{display:flex;flex-direction:column;gap:6px;text-align:left}
.fr-star{display:flex;align-items:center;gap:10px;font-size:calc(15px*var(--fr-ts,1));font-weight:800}
.fr-star i{font-style:normal;font-size:30px;line-height:1;color:#5b7189}
.fr-star{position:relative}
.fr-star[data-on=true]::before{content:'\\2606' / '';position:absolute;left:0;font-size:30px;line-height:1;color:#5b7189}
.fr-star[data-on=true] i{position:relative;color:#FFC93C;animation:fr-star .42s cubic-bezier(.3,1.6,.5,1) backwards}
.fr-star:nth-child(1) i{animation-delay:${STAR_FIRST_MS}ms}.fr-star:nth-child(2) i{animation-delay:${STAR_FIRST_MS + STAR_STEP_MS}ms}.fr-star:nth-child(3) i{animation-delay:${STAR_FIRST_MS + STAR_STEP_MS * 2}ms}
.fr-star[data-on=before] i{color:#c79a2a}
.fr-star:not([data-on=true]) span{opacity:.75}
@keyframes fr-star{0%{transform:scale(0) rotate(-90deg)}55%{transform:scale(1.55)}}
.fr-overlay[data-kind=upgrade]{background:rgba(14,27,38,.55)}
@keyframes fr-card{from{transform:translateY(26px) scale(.94);opacity:0}}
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
.fr-dialog{animation:fr-pop .18s cubic-bezier(.25,1.5,.45,1) backwards}
.fr-overlay{animation:fr-dim .18s ease-out backwards}
.fr-overlay[data-kind=won] .fr-dialog{animation:fr-arrive .38s cubic-bezier(.25,1.5,.45,1) backwards}
.fr-overlay[data-kind=won]{animation-duration:.3s}
.fr-overlay[data-reveal=on] .fr-summary dd{position:relative;color:transparent}
.fr-overlay[data-reveal=on] .fr-summary dd::after{content:attr(data-count);position:absolute;right:0;top:0;white-space:nowrap;color:${PALETTE.text};font-variant-numeric:tabular-nums}
.fr-overlay[data-reveal=on] :is(.fr-highlight,.fr-note,.fr-btn){animation:fr-late .18s ease-out var(--fr-late,0ms) backwards}
.fr-overlay[data-reveal=on] .fr-btn{pointer-events:none}
.fr-overlay[data-still],.fr-overlay[data-still] *{animation:none!important}
@keyframes fr-pop{from{transform:translateY(10px) scale(.93);opacity:0}}
@keyframes fr-arrive{from{transform:translateY(60px) scale(.8);opacity:0}}
@keyframes fr-dim{from{background-color:transparent}}
@keyframes fr-late{from{transform:translateY(8px);opacity:0}}
.fr-hud>.fr-panel,.fr-chipstack{transition:transform .32s cubic-bezier(.5,0,.8,.5),opacity .3s}
.fr-hud[data-ending=won]>.fr-panel,.fr-hud[data-ending=won]>.fr-chipstack{opacity:0;transform:translateY(-90px);animation:none!important}
.fr-hud[data-ending=won]>.fr-capacity,.fr-hud[data-ending=won]>.fr-chipstack{transform:translateY(120px)}
[data-testid=joystick-base]:has(~.fr-hud[data-ending=won]){opacity:0}
.fr-cheer{position:absolute;left:4%;right:4%;top:17%;text-align:center;text-wrap:balance;line-height:1.05;font-size:calc(min(64px,12.5vw)*var(--fr-ts,1));font-weight:900;font-style:italic;letter-spacing:.5px;color:#ffd23f;-webkit-text-stroke:9px #1D3142;paint-order:stroke fill;animation:fr-cheer 2.1s linear .12s both}
@keyframes fr-cheer{0%{transform:scale(.2) rotate(-7deg);opacity:0;animation-timing-function:ease-out}8%{transform:scale(1.18) rotate(-2deg);opacity:1;animation-timing-function:ease-in-out}13%{transform:scale(.95) rotate(-3deg);animation-timing-function:ease-in-out}18%{transform:scale(1) rotate(-3deg)}86%{transform:scale(1.05) rotate(-3deg);opacity:1;animation-timing-function:ease-in}100%{transform:translateY(-70px) scale(.8) rotate(-3deg);opacity:0}}
.fr-whiteout{position:absolute;inset:0;z-index:-1;pointer-events:none;background:radial-gradient(circle at 50% 50%,rgba(255,255,255,0) 0,rgba(240,246,252,.12) 28%,rgba(240,246,252,.68) 62%,rgba(240,246,252,.9) 100%);opacity:0;transition:opacity .6s}
.fr-high-contrast .fr-panel,.fr-high-contrast .fr-dialog{background:#000;border:2px solid #fff}
.fr-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
@keyframes fr-pulse{from{transform:scale(1)}to{transform:scale(1.04)}}
@media (prefers-reduced-motion: reduce){.fr-capacity[data-state=full],.fr-cond[data-bar=true][data-low=true],.fr-upgrade,.fr-star i,.fr-overlay,.fr-overlay *{animation:none!important}.fr-hud>*{transition:none!important}}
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
  const warmFill = el('div', 'fr-warm-fill', condition);
  const warmText = el('span', '', condition);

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
  const cheer = el('div', 'fr-cheer', hud);
  cheer.setAttribute('data-testid', 'hud-cheer');
  cheer.setAttribute('aria-hidden', 'true'); // the live region says it
  cheer.hidden = true;
  const now = options.now ?? (() => performance.now());
  const beat = new EndingBeat();
  let offerSince: number | null = null;
  let offerHeld = false;
  let wasHeld = false;
  let ending = '';
  /** The win card showing its parts one after another. */
  let reveal: { readonly plan: RevealPlan; readonly at: number; readonly counts: readonly { readonly dd: HTMLElement; readonly value: string }[] } | null = null;
  let staged = false;
  let shownKind = '';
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

  /** The card is complete: nothing moves any more and the buttons work. */
  function settle(): void {
    if (!reveal) return;
    reveal = null;
    overlay.setAttribute('data-reveal', 'done');
    overlay.setAttribute('data-still', '');
  }

  function stepReveal(): void {
    if (!reveal) return;
    const t = now() - reveal.at;
    if (t >= reveal.plan.doneAt) return settle();
    const k = (t - reveal.plan.rowsAt) / reveal.plan.rowsMs;
    for (const c of reveal.counts) c.dd.setAttribute('data-count', countUp(c.value, k));
  }

  function renderOverlay(o: HudModel['overlay']): void {
    const note = o?.kind === 'won' ? (options.summaryNote?.() ?? null) : null;
    const sig = o ? JSON.stringify(o) + (note ?? '') + (o.kind === 'won' || o.kind === 'paused' ? (options.extraButtons?.(o.kind) ?? []).map((x) => x.id + x.label).join(',') : '') : '';
    if (sig === overlaySig) return;
    overlaySig = sig;
    overlay.textContent = '';
    overlay.hidden = o === null;
    overlay.setAttribute('data-kind', o?.kind ?? '');
    // Only a card that has just come up springs in; one that is filled in again stays still.
    const again = o !== null && o.kind === shownKind;
    shownKind = o?.kind ?? '';
    reveal = null;
    overlay.setAttribute('data-reveal', '');
    if (again) overlay.setAttribute('data-still', '');
    else overlay.removeAttribute?.('data-still');
    if (!o) return;
    overlay.setAttribute('aria-label', o.title);
    const dialog = el('div', 'fr-dialog', overlay);
    const h = el('h2', 'fr-title', dialog);
    h.textContent = o.title;
    if (o.kind === 'upgrade') {
      const list = el('div', 'fr-upgrades', dialog);
      o.cards.forEach((c, i) => {
        const action = o.buttons[i]?.action;
        const card = el('button', 'fr-upgrade', list);
        card.setAttribute('type', 'button');
        card.setAttribute('data-testid', `hud-upgrade-${c.id}`);
        const img = el('img', '', card);
        img.setAttribute('src', `assets/icons/${UPGRADE_ICONS[c.id]}.svg`);
        img.setAttribute('alt', '');
        el('span', 'fr-up-title', card).textContent = c.title;
        const key = el('span', 'fr-up-key', card);
        key.textContent = String(i + 1);
        key.setAttribute('aria-hidden', 'true');
        el('span', 'fr-up-note', card).textContent = c.note;
        // The cards appear while the player is steering, so the first moment ignores taps.
        card.setAttribute('disabled', '');
        setTimeout(() => card.removeAttribute('disabled'), UPGRADE_GUARD_MS);
        card.addEventListener('click', () => {
          if (action) dispatch(action);
        });
      });
      return;
    }
    if (o.kind === 'failure') {
      const cause = el('div', 'fr-cause', dialog);
      cause.setAttribute('data-testid', 'hud-failure-cause');
      cause.textContent = o.cause;
      const hint = el('div', 'fr-hint', dialog);
      hint.textContent = o.hint;
    } else if (o.kind === 'won') {
      // P1 summary (spec 7.5): rescued, time, optional caches, camp condition, highlight.
      if (o.parSec && o.summary.stars !== undefined) {
        const list = el('div', 'fr-stars', dialog);
        list.setAttribute('data-testid', 'hud-stars');
        for (const s of starViews(o.summary.stars, options.starsBefore?.() ?? 0, o.parSec, o.finale)) {
          const row = el('div', 'fr-star', list);
          row.setAttribute('data-on', s.earned ? 'true' : s.before ? 'before' : 'false');
          row.setAttribute('data-testid', `hud-star-${s.id}`);
          const icon = el('i', '', row);
          icon.textContent = s.earned || s.before ? '\u2605' : '\u2606';
          icon.setAttribute('aria-label', pt(s.earned || s.before ? 'stars.done' : 'stars.open'));
          icon.setAttribute('role', 'img');
          el('span', '', row).textContent = s.label;
        }
      }
      const dl = el('dl', 'fr-summary', dialog);
      dl.setAttribute('data-testid', 'hud-summary');
      const counts: { dd: HTMLElement; value: string }[] = [];
      for (const r of o.rows) {
        const dt = el('dt', '', dl);
        dt.textContent = r.label;
        const dd = el('dd', '', dl);
        dd.setAttribute('data-testid', `hud-summary-${r.id}`);
        dd.textContent = r.value;
        counts.push({ dd, value: r.value });
      }
      if (staged && !again) {
        const plan = revealPlan(o.parSec && o.summary.stars !== undefined ? 3 : 0);
        overlay.style.setProperty('--fr-late', `${plan.buttonsAt}ms`);
        overlay.setAttribute('data-reveal', 'on');
        reveal = { plan, at: now(), counts };
        stepReveal();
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
      counterRows: m.counters.reduce((w, c) => w + 25 + 11 * String(c.amount).length, -4) > 108 ? 2 : 1,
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
      const bar = m.condition.ratio !== undefined;
      place(condition, bar ? layout.warmth : layout.condition);
      condition.setAttribute('data-bar', String(bar));
      warmFill.hidden = !bar;
      warmFill.style.setProperty('width', `${Math.round((m.condition.ratio ?? 0) * 100)}%`);
      const arrow = m.condition.trend === 'steady' ? '' : m.condition.trend === 'declining' ? ' \u2193' : ' \u2191';
      const name = bar && m.condition.low && m.condition.trend === 'declining' ? pt('cold.danger') : t('hud.condition');
      warmText.textContent = `${name} ${Math.round(m.condition.value)}${arrow}`;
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

    renderOverlay(wasHeld || offerHeld ? null : m.overlay);
  }

  // Number keys pick an upgrade card, so the choice never needs a pointer.
  const onKey = (e: KeyboardEvent): void => {
    const n = /^(?:Digit|Numpad)([1-3])$/.exec(e.code)?.[1];
    if (!n || e.repeat || lastModel?.overlay?.kind !== 'upgrade') return;
    overlay.querySelectorAll<HTMLButtonElement>('.fr-upgrade')[Number(n) - 1]?.click();
  };
  const view = doc.defaultView ?? null;
  view?.addEventListener('keydown', onKey);

  const isCalm = (): boolean => options.reducedMotion?.() === true || view?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  // Any press during an ending goes on to the finished card. It is used up by that: it must not steer,
  // nor press the button that turns up under the finger, nor keep pressing it while the key is held.
  const muted = new Set<string>();
  let muteClick = false;
  const swallow = (e: Event): void => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const press = (e: Event): boolean => {
    if (!beat.holding && !reveal) return false;
    swallow(e);
    if (reveal) settle();
    else if (beat.skip(now())) staged = false;
    return true;
  };
  const onEndKey = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey || /^(F\d+|Shift|Control|Alt|Meta)$/.test(e.key)) return;
    if (e.repeat && muted.has(e.code)) return swallow(e);
    muted.delete(e.code);
    if (e.repeat && (beat.holding || reveal)) {
      // Held since before the ending: not a wish to skip.
      swallow(e);
      muted.add(e.code);
    } else if (press(e)) muted.add(e.code);
  };
  const onEndKeyUp = (e: KeyboardEvent): void => {
    if (muted.delete(e.code)) e.preventDefault();
  };
  const onEndPointer = (e: Event): void => {
    muteClick = press(e);
  };
  const onEndClick = (e: MouseEvent): void => {
    if (muteClick && e.detail > 0) swallow(e);
    muteClick = false;
  };
  view?.addEventListener('keydown', onEndKey, true);
  view?.addEventListener('keyup', onEndKeyUp, true);
  view?.addEventListener('pointerdown', onEndPointer, true);
  view?.addEventListener('click', onEndClick, true);

  let notice = '';
  let noticeUntil = 0;
  let toldAboutCold = false;
  const hintSeen = new Map<string, { ticks: number; last: number }>();
  /** The newest hint that has not had its time on screen yet. */
  const hintNow = (snapshot: SimSnapshot): string | undefined => {
    const id = [...snapshot.tutorial.activePromptIds].reverse().find((q) => (hintSeen.get(q)?.ticks ?? 0) < HINT_TICKS);
    if (id === undefined) return undefined;
    const seen = hintSeen.get(id) ?? { ticks: 0, last: snapshot.tick };
    if (snapshot.tick < seen.last) seen.ticks = 0; // a restart shows it again
    else seen.ticks += Math.min(20, snapshot.tick - seen.last);
    seen.last = snapshot.tick;
    hintSeen.set(id, seen);
    return id;
  };
  const say = (text: string, tick: number): void => {
    notice = text;
    noticeUntil = tick + NOTICE_TICKS;
  };

  function renderExtras(snapshot: SimSnapshot): void {
    whiteout.style.setProperty('opacity', String(whiteoutAlpha(options.level ?? null, snapshot)));
    let text = '';
    const showing = snapshot.phase === 'playing' || snapshot.phase === 'blizzard';
    if (showing && (options.tutorialsEnabled?.() ?? true)) {
      const id = hintNow(snapshot);
      const def = id ? options.level?.tutorials.find((x) => x.id === id) : undefined;
      if (def) text = t(def.textKey);
    }
    // A restart or a checkpoint rewinds the clock; drop messages from the abandoned run.
    if (snapshot.tick > noticeUntil || snapshot.tick < noticeUntil - NOTICE_TICKS) notice = '';
    if (showing && notice && !snapshot.upgrades?.offer) text = notice;
    prompt.textContent = text;
    prompt.hidden = text === '';
  }

  return {
    update(snapshot: SimSnapshot): void {
      renderExtras(snapshot);
      const m = tracker.update(snapshot);
      const end = m.overlay?.kind === 'won' ? 'won' : m.overlay?.kind === 'failure' ? 'failure' : null;
      const calm = isCalm();
      const held = beat.update(end, now(), { calm, ready: options.wonReady?.() ?? true });
      if (held && !wasHeld) staged = end === 'won' && !calm;
      const released = wasHeld && !held && end !== null;
      const cheering = held && staged;
      if (cheer.hidden === cheering) {
        cheer.textContent = cheering ? cheerFor(snapshot) : '';
        cheer.hidden = !cheering;
      }
      if ((end ?? '') !== ending) hud.setAttribute('data-ending', (ending = end ?? ''));
      wasHeld = held;
      if (released && end === 'won' && options.takeOverWon?.()) return;
      stepReveal();
      if (m.overlay?.kind !== 'upgrade') offerSince = null;
      else offerSince ??= now();
      const offerWas = offerHeld;
      offerHeld = offerSince !== null && !calm && now() - offerSince < OFFER_BEAT_MS;
      if (m === lastModel && !released && offerWas === offerHeld) return; // same snapshot passed again this frame
      lastModel = m;
      render(m);
    },
    ingestStep(snapshot: SimSnapshot): void {
      const text = noticeFor(snapshot);
      if (text) say(text, snapshot.tick);
      else if (snapshot.cold?.losing && !toldAboutCold) {
        toldAboutCold = true;
        if (snapshot.tick < 20 * 60 && (options.tutorialsEnabled?.() ?? true)) say(pt('cold.lead'), snapshot.tick);
      }
    },
    destroy(): void {
      view?.removeEventListener('keydown', onKey);
      view?.removeEventListener('keydown', onEndKey, true);
      view?.removeEventListener('keyup', onEndKeyUp, true);
      view?.removeEventListener('pointerdown', onEndPointer, true);
      view?.removeEventListener('click', onEndClick, true);
      hud.remove();
    },
    get collapses(): number {
      return tracker.collapses;
    },
  };
}
