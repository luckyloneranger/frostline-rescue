// OWNER: phaser-render-input
// Combines keyboard, joystick and pointer sources into typed GameActions (spec 5.2, 11.6).
// Pure and deterministic: callers feed it already-decoded input; it never reads the DOM or clock.
// Contains no game rules: it only reports intent; the sim validates and applies it.
import type { GameAction } from '../contracts';
import { createJoystickState, DEFAULT_JOYSTICK, type JoystickConfig, type JoystickState, type PointerKind, type Viewport } from './joystick';
import { createKeyboardState, type KeyboardState } from './keyboard';
import { isZero, sameVector, ZERO_VECTOR, type MoveVector } from './vector';

export interface InputController {
  keyDown(code: string, repeat?: boolean): void;
  keyUp(code: string): void;
  pointerDown(pointerId: number, kind: PointerKind, x: number, y: number, view: Viewport): void;
  pointerMove(pointerId: number, x: number, y: number): void;
  pointerUp(pointerId: number): void;
  /** Release all held input (blur, hidden tab). Emits STOP_MOVE on next poll if moving. */
  releaseAll(): void;
  /** Contextual action button / Space / Enter. */
  contextAction(targetId?: string): void;
  /** Escape: toggles PAUSE / RESUME based on the latest known pause state. */
  togglePause(): void;
  /** Tell the controller the authoritative paused state (from SimSnapshot.phase). */
  setPausedHint(paused: boolean): void;
  /** Force the current movement intent to be re-sent on next poll (e.g. after resume). */
  resync(): void;
  /** Drain queued actions plus a MOVE/STOP_MOVE if the movement intent changed. */
  poll(): GameAction[];
  /** Current combined movement intent (joystick wins over keyboard while active). */
  intent(): MoveVector;
  readonly joystick: JoystickState;
  readonly keyboard: KeyboardState;
}

export function createInputController(cfg: JoystickConfig = DEFAULT_JOYSTICK): InputController {
  const keyboard = createKeyboardState();
  const joystick = createJoystickState(cfg);
  const queue: GameAction[] = [];
  let lastSent: MoveVector = ZERO_VECTOR;
  let paused = false;

  const intent = (): MoveVector => (joystick.active() ? joystick.vector() : keyboard.vector());

  const ctrl: InputController = {
    keyboard,
    joystick,
    keyDown(code, repeat = false) {
      const cmd = keyboard.keyDown(code, repeat);
      if (cmd === 'context') ctrl.contextAction();
      else if (cmd === 'pause') ctrl.togglePause();
    },
    keyUp(code) {
      keyboard.keyUp(code);
    },
    pointerDown(id, kind, x, y, view) {
      joystick.down(id, kind, x, y, view);
    },
    pointerMove(id, x, y) {
      joystick.move(id, x, y);
    },
    pointerUp(id) {
      joystick.up(id);
    },
    releaseAll() {
      keyboard.clear();
      joystick.cancel();
    },
    contextAction(targetId) {
      queue.push(targetId === undefined ? { type: 'CONTEXT_ACTION' } : { type: 'CONTEXT_ACTION', targetId });
    },
    togglePause() {
      if (paused) {
        queue.push({ type: 'RESUME' });
        paused = false;
        ctrl.resync();
      } else {
        queue.push({ type: 'PAUSE' });
        paused = true;
      }
    },
    setPausedHint(p) {
      if (paused && !p) ctrl.resync();
      paused = p;
    },
    resync() {
      // Sentinel that never equals a real vector, so the next poll re-sends the intent.
      lastSent = { x: Number.NaN, y: Number.NaN };
    },
    poll() {
      const out = queue.splice(0, queue.length);
      const now = intent();
      if (!sameVector(now, lastSent)) {
        out.push(isZero(now) ? { type: 'STOP_MOVE' } : { type: 'MOVE', x: now.x, y: now.y });
        lastSent = now;
      }
      return out;
    },
    intent,
  };
  return ctrl;
}
