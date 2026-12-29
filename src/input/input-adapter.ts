// OWNER: phaser-render-input (P1: access_i18n)
// Touch joystick, keyboard and pointer adapters (spec 5.2). Emits typed GameActions only.
// Binds DOM events to the pure InputController and draws the floating joystick overlay.
import type { GameAction } from '../contracts';
import { createInputController, type InputController } from './input-controller';
import { DEFAULT_JOYSTICK, type JoystickConfig, type PointerKind } from './joystick';
import { keyCommand } from './keyboard';

export interface InputAdapter {
  /** Drain actions produced since the last call. */
  poll(): GameAction[];
  destroy(): void;
  /** Optional: authoritative paused state from the snapshot, keeps Escape toggling correct. */
  setPausedHint?(paused: boolean): void;
  /** Optional: queue a CONTEXT_ACTION from an on-screen button. */
  contextAction?(targetId?: string): void;
  /** Underlying pure controller (tests, debugging). */
  readonly controller?: InputController;
}

export interface InputAdapterOptions {
  /** Element receiving pointer events. Defaults to #game, then document.body. */
  readonly pointerTarget?: HTMLElement;
  /** Target for key events. Defaults to window. */
  readonly keyTarget?: Window | HTMLElement;
  readonly joystick?: JoystickConfig;
  /** Draw the joystick overlay (default true). */
  readonly showJoystick?: boolean;
}

/** Elements that own their own pointer/keyboard input (HUD buttons, menus, fields). */
const UI_SELECTOR = 'button, a, input, select, textarea, [role="button"], [data-no-joystick]';

function isUiTarget(t: EventTarget | null): boolean {
  const el = t as Element | null;
  return !!el && typeof el.closest === 'function' && el.closest(UI_SELECTOR) !== null;
}

/** Menu screens and overlays that own every key while focused (P1: Escape there means Back). */
const MENU_SELECTOR = '[data-no-game-keys]';

function isMenuTarget(t: EventTarget | null): boolean {
  const el = t as Element | null;
  return !!el && typeof el.closest === 'function' && el.closest(MENU_SELECTOR) !== null;
}

/**
 * P1 keyboard-only play: a focused HUD button (pause, workers, role, dialog buttons) keeps Space
 * and Enter for itself, but movement keys and Escape still reach the game, so a keyboard player
 * can assign a role and walk away without first moving focus off the button.
 */
export function gameKeyAllowed(code: string, target: { editable: boolean; menu: boolean; ui: boolean }): boolean {
  const cmd = keyCommand(code);
  if (cmd === null || target.editable || target.menu) return false;
  if (target.ui) return cmd !== 'context';
  return true;
}

function isEditable(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || typeof el.tagName !== 'string') return false;
  return el.isContentEditable === true || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

const pointerKind = (t: string): PointerKind => (t === 'touch' || t === 'pen' ? t : 'mouse');

const NOOP_ADAPTER: InputAdapter = { poll: () => [], destroy: () => {} };

export function createInputAdapter(options: InputAdapterOptions = {}): InputAdapter {
  if (typeof window === 'undefined' || typeof document === 'undefined') return NOOP_ADAPTER;
  const cfg = options.joystick ?? DEFAULT_JOYSTICK;
  const ctrl = createInputController(cfg);
  const pointerTarget = options.pointerTarget ?? document.getElementById('game') ?? document.body;
  const keyTarget: Window | HTMLElement = options.keyTarget ?? window;
  const overlay = options.showJoystick === false ? null : createJoystickOverlay(pointerTarget, cfg);

  const rect = () => pointerTarget.getBoundingClientRect();
  const local = (e: PointerEvent) => {
    const r = rect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, view: { width: r.width || window.innerWidth, height: r.height || window.innerHeight } };
  };
  const draw = () => overlay?.render(ctrl.joystick.active());

  const onKeyDown = (ev: Event) => {
    const e = ev as KeyboardEvent;
    // Fields and menus keep every key; focused HUD buttons keep only Space/Enter (gameKeyAllowed).
    if (!gameKeyAllowed(e.code, { editable: isEditable(e.target), menu: isMenuTarget(e.target), ui: isUiTarget(e.target) })) return;
    ctrl.keyDown(e.code, e.repeat);
    e.preventDefault();
  };
  const onKeyUp = (ev: Event) => ctrl.keyUp((ev as KeyboardEvent).code);
  const onPointerDown = (ev: Event) => {
    const e = ev as PointerEvent;
    if (isUiTarget(e.target) || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const p = local(e);
    ctrl.pointerDown(e.pointerId, pointerKind(e.pointerType), p.x, p.y, p.view);
    if (ctrl.joystick.active()?.pointerId === e.pointerId) {
      pointerTarget.setPointerCapture?.(e.pointerId);
      e.preventDefault();
    }
    draw();
  };
  const onPointerMove = (ev: Event) => {
    const e = ev as PointerEvent;
    if (ctrl.joystick.active()?.pointerId !== e.pointerId) return;
    const p = local(e);
    ctrl.pointerMove(e.pointerId, p.x, p.y);
    draw();
  };
  const onPointerUp = (ev: Event) => {
    ctrl.pointerUp((ev as PointerEvent).pointerId);
    draw();
  };
  const onBlur = () => {
    ctrl.releaseAll();
    draw();
  };
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') onBlur();
    else ctrl.resync();
  };

  keyTarget.addEventListener('keydown', onKeyDown);
  keyTarget.addEventListener('keyup', onKeyUp);
  pointerTarget.addEventListener('pointerdown', onPointerDown);
  pointerTarget.addEventListener('pointermove', onPointerMove);
  pointerTarget.addEventListener('pointerup', onPointerUp);
  pointerTarget.addEventListener('pointercancel', onPointerUp);
  pointerTarget.addEventListener('lostpointercapture', onPointerUp);
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVisibility);
  // Stop the browser from scrolling/zooming while the thumb drives the stick.
  const prevTouchAction = pointerTarget.style.touchAction;
  pointerTarget.style.touchAction = 'none';

  return {
    controller: ctrl,
    poll: () => ctrl.poll(),
    setPausedHint: (p) => ctrl.setPausedHint(p),
    contextAction: (id) => ctrl.contextAction(id),
    destroy() {
      keyTarget.removeEventListener('keydown', onKeyDown);
      keyTarget.removeEventListener('keyup', onKeyUp);
      pointerTarget.removeEventListener('pointerdown', onPointerDown);
      pointerTarget.removeEventListener('pointermove', onPointerMove);
      pointerTarget.removeEventListener('pointerup', onPointerUp);
      pointerTarget.removeEventListener('pointercancel', onPointerUp);
      pointerTarget.removeEventListener('lostpointercapture', onPointerUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      pointerTarget.style.touchAction = prevTouchAction;
      overlay?.destroy();
    },
  };
}

interface JoystickOverlay {
  render(stick: ReturnType<InputController['joystick']['active']>): void;
  destroy(): void;
}

/** Floating joystick visual: translucent base (112 px) and thumb (48 px), shown only while active. */
function createJoystickOverlay(parent: HTMLElement, cfg: JoystickConfig): JoystickOverlay {
  if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
  const base = document.createElement('div');
  const thumb = document.createElement('div');
  base.setAttribute('aria-hidden', 'true');
  base.dataset.testid = 'joystick-base';
  thumb.dataset.testid = 'joystick-thumb';
  const d = cfg.baseRadius * 2;
  const t = cfg.thumbRadius * 2;
  Object.assign(base.style, {
    position: 'absolute', left: '0', top: '0', width: `${d}px`, height: `${d}px`, borderRadius: '50%',
    background: 'rgba(29,49,66,0.28)', border: '2px solid rgba(246,251,254,0.7)', pointerEvents: 'none',
    display: 'none', zIndex: '5', boxSizing: 'border-box',
  } satisfies Partial<CSSStyleDeclaration>);
  Object.assign(thumb.style, {
    position: 'absolute', left: `${cfg.baseRadius - cfg.thumbRadius}px`, top: `${cfg.baseRadius - cfg.thumbRadius}px`,
    width: `${t}px`, height: `${t}px`, borderRadius: '50%', background: 'rgba(246,251,254,0.92)',
    boxShadow: '0 2px 6px rgba(29,49,66,0.45)', pointerEvents: 'none',
  } satisfies Partial<CSSStyleDeclaration>);
  base.appendChild(thumb);
  parent.appendChild(base);
  return {
    render(stick) {
      if (!stick) {
        base.style.display = 'none';
        return;
      }
      base.style.display = 'block';
      base.style.transform = `translate(${stick.baseX - cfg.baseRadius}px, ${stick.baseY - cfg.baseRadius}px)`;
      thumb.style.transform = `translate(${stick.reading.thumb.dx}px, ${stick.reading.thumb.dy}px)`;
    },
    destroy() {
      base.remove();
    },
  };
}
