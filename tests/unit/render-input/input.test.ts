import { describe, expect, it } from 'vitest';
import type { GameAction } from '../../../src/contracts';
import { createInputController } from '../../../src/input/input-controller';
import { createJoystickState, DEFAULT_JOYSTICK, inJoystickZone, placeBase, readJoystick } from '../../../src/input/joystick';
import { createKeyboardState, keyCommand } from '../../../src/input/keyboard';
import { normalizeMove } from '../../../src/input/vector';

const VIEW = { width: 390, height: 844 };

function assertValidMove(a: GameAction): void {
  if (a.type !== 'MOVE') return;
  expect(Number.isFinite(a.x) && Number.isFinite(a.y)).toBe(true);
  expect(Math.abs(a.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(a.y)).toBeLessThanOrEqual(1);
  expect(Math.hypot(a.x, a.y)).toBeLessThanOrEqual(1);
}

describe('normalizeMove', () => {
  it('clamps magnitude to 1 and keeps direction', () => {
    const v = normalizeMove(3, 4);
    expect(v).toEqual({ x: 0.6, y: 0.8 });
  });
  it('never exceeds the MOVE contract after rounding', () => {
    for (let i = 0; i < 2000; i++) {
      const a = (i / 2000) * Math.PI * 2;
      const v = normalizeMove(Math.cos(a) * 1.0000001, Math.sin(a) * 1.0000001);
      expect(Math.hypot(v.x, v.y)).toBeLessThanOrEqual(1);
    }
  });
  it('maps non-finite input to zero and avoids negative zero', () => {
    expect(normalizeMove(Number.NaN, 1)).toEqual({ x: 0, y: 0 });
    expect(Object.is(normalizeMove(-0.0001, 0).x, -0)).toBe(false);
  });
});

describe('keyboard', () => {
  it('maps WASD and arrows to the same directions', () => {
    for (const [a, b] of [['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown'], ['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']] as const) {
      expect(keyCommand(a)).toBe(keyCommand(b));
    }
    const k = createKeyboardState();
    k.keyDown('KeyW');
    expect(k.vector()).toEqual({ x: 0, y: -1 });
    k.keyUp('KeyW');
    k.keyDown('ArrowRight');
    expect(k.vector()).toEqual({ x: 1, y: 0 });
  });
  it('normalises diagonals and cancels opposites', () => {
    const k = createKeyboardState();
    k.keyDown('KeyD');
    k.keyDown('KeyS');
    const v = k.vector();
    expect(v.x).toBeCloseTo(Math.SQRT1_2, 2);
    expect(v.y).toBeCloseTo(Math.SQRT1_2, 2);
    expect(Math.hypot(v.x, v.y)).toBeLessThanOrEqual(1);
    k.keyDown('KeyA');
    expect(k.vector().x).toBe(0);
    k.clear();
    expect(k.vector()).toEqual({ x: 0, y: 0 });
  });
  it('Space/Enter -> context and Escape -> pause, once per press', () => {
    const k = createKeyboardState();
    expect(k.keyDown('Space')).toBe('context');
    expect(k.keyDown('Enter')).toBe('context');
    expect(k.keyDown('Space', true)).toBeNull();
    expect(k.keyDown('Escape')).toBe('pause');
    expect(k.keyDown('KeyQ')).toBeNull();
  });
});

describe('virtual joystick', () => {
  it('touch starts only in the lower 60% of the screen; mouse anywhere', () => {
    expect(inJoystickZone('touch', 0.4 * VIEW.height - 1, VIEW)).toBe(false);
    expect(inJoystickZone('touch', 0.4 * VIEW.height, VIEW)).toBe(true);
    expect(inJoystickZone('pen', 100, VIEW)).toBe(false);
    expect(inJoystickZone('mouse', 10, VIEW)).toBe(true);
  });
  it('floats at the touch point but stays on screen', () => {
    expect(placeBase(200, 600, VIEW)).toEqual({ x: 200, y: 600 });
    const m = DEFAULT_JOYSTICK.baseRadius + DEFAULT_JOYSTICK.edgeMargin;
    expect(placeBase(2, 840, VIEW)).toEqual({ x: m, y: VIEW.height - m });
  });
  it('dead zone, proportional speed, full speed at the rim, clamped beyond', () => {
    const r = DEFAULT_JOYSTICK.baseRadius;
    expect(readJoystick(100, 100, 103, 100).vector).toEqual({ x: 0, y: 0 });
    const half = readJoystick(100, 100, 100 + r * 0.575, 100).vector;
    expect(half.x).toBeCloseTo(0.5, 2);
    expect(readJoystick(100, 100, 100 + r, 100).vector).toEqual({ x: 1, y: 0 });
    const far = readJoystick(100, 100, 100, 100 - r * 5);
    expect(far.vector).toEqual({ x: 0, y: -1 });
    expect(far.thumb).toEqual({ dx: 0, dy: -r });
  });
  it('tracks one pointer; release stops', () => {
    const j = createJoystickState();
    expect(j.down(1, 'touch', 200, 600, VIEW)).toBe(true);
    expect(j.down(2, 'touch', 250, 650, VIEW)).toBe(false);
    j.move(2, 400, 600);
    expect(j.vector()).toEqual({ x: 0, y: 0 });
    j.move(1, 300, 600);
    expect(j.vector()).toEqual({ x: 1, y: 0 });
    j.up(1);
    expect(j.active()).toBeNull();
    expect(j.vector()).toEqual({ x: 0, y: 0 });
  });
});

describe('input controller -> typed actions', () => {
  it('emits MOVE on change only, STOP_MOVE on release', () => {
    const c = createInputController();
    expect(c.poll()).toEqual([]);
    c.keyDown('KeyD');
    expect(c.poll()).toEqual([{ type: 'MOVE', x: 1, y: 0 }]);
    expect(c.poll()).toEqual([]);
    c.keyUp('KeyD');
    expect(c.poll()).toEqual([{ type: 'STOP_MOVE' }]);
    expect(c.poll()).toEqual([]);
  });
  it('joystick overrides keyboard while active, then keyboard resumes', () => {
    const c = createInputController();
    c.keyDown('KeyW');
    c.poll();
    c.pointerDown(7, 'touch', 200, 600, VIEW);
    c.pointerMove(7, 200 + DEFAULT_JOYSTICK.baseRadius, 600);
    expect(c.poll()).toEqual([{ type: 'MOVE', x: 1, y: 0 }]);
    c.pointerUp(7);
    expect(c.poll()).toEqual([{ type: 'MOVE', x: 0, y: -1 }]);
  });
  it('touch in the top 40% does not move', () => {
    const c = createInputController();
    c.pointerDown(1, 'touch', 200, 100, VIEW);
    c.pointerMove(1, 380, 100);
    expect(c.poll()).toEqual([]);
  });
  it('Space/Enter -> CONTEXT_ACTION; Escape toggles PAUSE/RESUME and re-sends held movement', () => {
    const c = createInputController();
    c.keyDown('Space');
    c.keyDown('KeyD');
    expect(c.poll()).toEqual([{ type: 'CONTEXT_ACTION' }, { type: 'MOVE', x: 1, y: 0 }]);
    c.keyDown('Escape');
    expect(c.poll()).toEqual([{ type: 'PAUSE' }]);
    c.keyDown('Escape');
    expect(c.poll()).toEqual([{ type: 'RESUME' }, { type: 'MOVE', x: 1, y: 0 }]);
    c.contextAction('pad-1');
    expect(c.poll()).toEqual([{ type: 'CONTEXT_ACTION', targetId: 'pad-1' }]);
  });
  it('setPausedHint keeps Escape in sync with the sim phase', () => {
    const c = createInputController();
    c.setPausedHint(true);
    c.keyDown('Escape');
    // After resume the current intent (idle here) is re-sent so the sim cannot stay moving.
    expect(c.poll()).toEqual([{ type: 'RESUME' }, { type: 'STOP_MOVE' }]);
  });
  it('releaseAll (blur / hidden tab) stops movement', () => {
    const c = createInputController();
    c.keyDown('ArrowLeft');
    c.poll();
    c.releaseAll();
    expect(c.poll()).toEqual([{ type: 'STOP_MOVE' }]);
  });
  it('is deterministic and every MOVE satisfies the action contract', () => {
    const script = (c: ReturnType<typeof createInputController>) => {
      const out: GameAction[] = [];
      c.pointerDown(3, 'touch', 195, 700, VIEW);
      for (let i = 0; i < 360; i += 7) {
        const a = (i * Math.PI) / 180;
        c.pointerMove(3, 195 + Math.cos(a) * (10 + i / 4), 700 + Math.sin(a) * (10 + i / 4));
        out.push(...c.poll());
      }
      c.pointerUp(3);
      out.push(...c.poll());
      return out;
    };
    const a = script(createInputController());
    const b = script(createInputController());
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(10);
    a.forEach(assertValidMove);
    expect(a.at(-1)).toEqual({ type: 'STOP_MOVE' });
  });
});
