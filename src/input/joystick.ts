// OWNER: phaser-render-input
// Floating virtual joystick (spec 5.2, visual-direction touch placement).
// Pure geometry over screen pixels; DOM binding lives in input-adapter.ts.
import { normalizeMove, ZERO_VECTOR, type MoveVector } from './vector';

export interface JoystickConfig {
  /** Base radius in CSS px (base diameter 112). */
  readonly baseRadius: number;
  /** Thumb radius in CSS px (thumb diameter 48). */
  readonly thumbRadius: number;
  /** Base is kept this far from the viewport edge. */
  readonly edgeMargin: number;
  /** Fraction of baseRadius below which movement is zero. */
  readonly deadZone: number;
  /** Touches must start in the lower part of the screen: y >= height * (1 - touchZoneFraction). */
  readonly touchZoneFraction: number;
}

export const DEFAULT_JOYSTICK: JoystickConfig = {
  baseRadius: 56,
  thumbRadius: 24,
  edgeMargin: 16,
  deadZone: 0.15,
  touchZoneFraction: 0.6,
};

export type PointerKind = 'touch' | 'pen' | 'mouse';

export interface Viewport {
  readonly width: number;
  readonly height: number;
}

/** Touch/pen must start in the lower 60%; mouse drag may start anywhere (pointer emulation). */
export function inJoystickZone(kind: PointerKind, y: number, view: Viewport, cfg: JoystickConfig = DEFAULT_JOYSTICK): boolean {
  if (kind === 'mouse') return true;
  return y >= view.height * (1 - cfg.touchZoneFraction);
}

/** Base centre at the touch point, clamped so the whole base stays on screen. */
export function placeBase(x: number, y: number, view: Viewport, cfg: JoystickConfig = DEFAULT_JOYSTICK): { x: number; y: number } {
  const m = cfg.baseRadius + cfg.edgeMargin;
  const clamp = (v: number, lo: number, hi: number) => (hi < lo ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  return { x: clamp(x, m, view.width - m), y: clamp(y, m, view.height - m) };
}

export interface JoystickReading {
  readonly vector: MoveVector;
  /** Thumb offset from base centre in px, clamped to baseRadius. */
  readonly thumb: { readonly dx: number; readonly dy: number };
}

/** Direction and speed from drag distance: linear from the dead zone to full speed at baseRadius. */
export function readJoystick(baseX: number, baseY: number, px: number, py: number, cfg: JoystickConfig = DEFAULT_JOYSTICK): JoystickReading {
  const dx = px - baseX;
  const dy = py - baseY;
  const dist = Math.hypot(dx, dy);
  const r = cfg.baseRadius;
  const k = dist > r ? r / dist : 1;
  const thumb = { dx: dx * k, dy: dy * k };
  const dz = cfg.deadZone * r;
  if (dist <= dz || dist === 0) return { vector: ZERO_VECTOR, thumb };
  const mag = Math.min(1, (dist - dz) / (r - dz));
  return { vector: normalizeMove((dx / dist) * mag, (dy / dist) * mag), thumb };
}

export interface ActiveStick {
  readonly pointerId: number;
  readonly baseX: number;
  readonly baseY: number;
  readonly reading: JoystickReading;
}

/** Tracks a single active joystick pointer. Extra pointers are ignored while one is active. */
export interface JoystickState {
  down(pointerId: number, kind: PointerKind, x: number, y: number, view: Viewport): boolean;
  move(pointerId: number, x: number, y: number): void;
  up(pointerId: number): void;
  cancel(): void;
  active(): ActiveStick | null;
  vector(): MoveVector;
}

export function createJoystickState(cfg: JoystickConfig = DEFAULT_JOYSTICK): JoystickState {
  let stick: ActiveStick | null = null;
  return {
    down(pointerId, kind, x, y, view) {
      if (stick || !inJoystickZone(kind, y, view, cfg)) return false;
      const base = placeBase(x, y, view, cfg);
      stick = { pointerId, baseX: base.x, baseY: base.y, reading: readJoystick(base.x, base.y, x, y, cfg) };
      return true;
    },
    move(pointerId, x, y) {
      if (!stick || stick.pointerId !== pointerId) return;
      stick = { ...stick, reading: readJoystick(stick.baseX, stick.baseY, x, y, cfg) };
    },
    up(pointerId) {
      if (stick && stick.pointerId === pointerId) stick = null;
    },
    cancel() {
      stick = null;
    },
    active: () => stick,
    vector: () => (stick ? stick.reading.vector : ZERO_VECTOR),
  };
}
