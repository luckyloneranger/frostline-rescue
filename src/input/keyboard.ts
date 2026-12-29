// OWNER: phaser-render-input
// Keyboard mapping (spec 5.2): WASD/arrows move, Space/Enter context action, Escape pause.
// Pure state machine over KeyboardEvent.code values; DOM binding lives in input-adapter.ts.
import { normalizeMove, type MoveVector } from './vector';

export type KeyCommand = 'up' | 'down' | 'left' | 'right' | 'context' | 'pause';

const KEY_MAP: Readonly<Record<string, KeyCommand>> = {
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  Space: 'context',
  Enter: 'context',
  NumpadEnter: 'context',
  Escape: 'pause',
};

export function keyCommand(code: string): KeyCommand | null {
  return KEY_MAP[code] ?? null;
}

export interface KeyboardState {
  /** Returns the one-shot command this key-down triggers (context/pause), else null. */
  keyDown(code: string, repeat?: boolean): KeyCommand | null;
  keyUp(code: string): void;
  /** Release everything (window blur, tab hidden). */
  clear(): void;
  vector(): MoveVector;
}

export function createKeyboardState(): KeyboardState {
  const held = new Set<string>();
  const dirHeld = (cmd: KeyCommand): boolean => {
    for (const code of held) if (KEY_MAP[code] === cmd) return true;
    return false;
  };
  return {
    keyDown(code, repeat = false) {
      const cmd = keyCommand(code);
      if (!cmd) return null;
      if (cmd === 'context' || cmd === 'pause') return repeat ? null : cmd;
      held.add(code);
      return null;
    },
    keyUp(code) {
      held.delete(code);
    },
    clear() {
      held.clear();
    },
    vector() {
      const x = (dirHeld('right') ? 1 : 0) - (dirHeld('left') ? 1 : 0);
      const y = (dirHeld('down') ? 1 : 0) - (dirHeld('up') ? 1 : 0);
      return normalizeMove(x, y);
    },
  };
}
