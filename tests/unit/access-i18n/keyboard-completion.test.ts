// P1 access_i18n: keyboard-only completion of all three levels (spec 5.2 "SHOULD support
// keyboard-only completion"). The scripted bots decide where to go; every intent is pushed through
// the real keyboard path (createInputController with KeyboardEvent codes), so the sim only ever
// sees actions a keyboard can produce: 8-way MOVE/STOP_MOVE from WASD/arrows, CONTEXT_ACTION from
// Space, and ASSIGN_WORKER from the focusable role buttons (Tab + Enter). No pointer, no joystick.
import { describe, expect, it } from 'vitest';
import type { GameAction, LevelData, SimSnapshot } from '../../../src/contracts';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { getLevel } from '../../../src/content/levels';
import { createInputController, type InputController } from '../../../src/input/input-controller';
import { createSim } from '../../../src/sim';
import { Autoplay } from '../../integration/autoplay';
import { Level2Bot } from '../../integration/level2-bot';
import { Level3Autoplay } from '../../integration/level3-autoplay';

interface Bot {
  act(snap: SimSnapshot): GameAction[];
}

function botFor(level: LevelData): Bot {
  if (level.id === 'level-1') return new Autoplay(level);
  if (level.id === 'level-2') return new Level2Bot(level);
  return new Level3Autoplay(level);
}

/** The eight directions WASD/arrow chords can make, with the key codes for each. */
const DIRS: readonly { readonly x: number; readonly y: number; readonly keys: readonly string[] }[] = [
  { x: 1, y: 0, keys: ['KeyD'] },
  { x: 1, y: 1, keys: ['KeyD', 'ArrowDown'] },
  { x: 0, y: 1, keys: ['ArrowDown'] },
  { x: -1, y: 1, keys: ['KeyA', 'ArrowDown'] },
  { x: -1, y: 0, keys: ['KeyA'] },
  { x: -1, y: -1, keys: ['KeyA', 'ArrowUp'] },
  { x: 0, y: -1, keys: ['ArrowUp'] },
  { x: 1, y: -1, keys: ['KeyD', 'ArrowUp'] },
];

/**
 * Turns bot intents into key presses on a real InputController and returns what it emits.
 * Like a person at a keyboard, it holds the chord closest to where it wants to go and, when a
 * chord stops making progress against a wall, tries the next-closest chord for a moment.
 */
class KeyboardPlayer {
  private readonly ctrl: InputController = createInputController();
  private held = new Set<string>();
  private heldDir = -1;
  private readonly blockedUntil = new Array<number>(DIRS.length).fill(-1);
  private lastPos = { x: 0, y: 0 };
  private still = 0;
  private tick = 0;
  readonly produced = new Set<string>();

  private hold(codes: Set<string>): void {
    for (const c of this.held) if (!codes.has(c)) this.ctrl.keyUp(c);
    for (const c of codes) if (!this.held.has(c)) this.ctrl.keyDown(c);
    this.held = codes;
  }

  private chooseDir(x: number, y: number): number {
    const len = Math.hypot(x, y) || 1;
    let best = -1;
    let bestDot = 0;
    DIRS.forEach((d, i) => {
      if (this.blockedUntil[i]! > this.tick) return;
      const dot = (d.x * x + d.y * y) / (len * Math.hypot(d.x, d.y));
      if (dot > bestDot + 1e-9) {
        best = i;
        bestDot = dot;
      }
    });
    return best;
  }

  translate(snap: SimSnapshot, intents: readonly GameAction[]): GameAction[] {
    this.tick += 1;
    const p = snap.player.position;
    const moved = Math.hypot(p.x - this.lastPos.x, p.y - this.lastPos.y);
    this.lastPos = { x: p.x, y: p.y };
    this.still = this.heldDir >= 0 && moved < 0.005 ? this.still + 1 : 0;
    if (this.still >= 6 && this.heldDir >= 0) {
      this.blockedUntil[this.heldDir] = this.tick + 30;
      this.still = 0;
    }
    const extra: GameAction[] = [];
    for (const a of intents) {
      if (a.type === 'MOVE') {
        const i = this.chooseDir(a.x, a.y);
        this.heldDir = i;
        this.hold(new Set(i >= 0 ? DIRS[i]!.keys : []));
      } else if (a.type === 'STOP_MOVE') {
        this.heldDir = -1;
        this.hold(new Set());
      } else if (a.type === 'CONTEXT_ACTION') {
        this.ctrl.keyDown('Space');
        this.ctrl.keyUp('Space');
      } else if (a.type === 'CHOOSE_UPGRADE') extra.push(a); // number keys 1 to 3 (tests/unit/hud-level/upgrade-hud.test.ts)
      else if (a.type === 'ASSIGN_WORKER') extra.push(a); // role button: Tab to it, press Enter
      else throw new Error(`bot used an action with no keyboard path: ${a.type}`);
    }
    const out = [...this.ctrl.poll(), ...extra];
    for (const a of out) this.produced.add(a.type);
    return out;
  }
}

describe('keyboard-only completion', () => {
  for (const id of ['level-1', 'level-2', 'level-3'] as const) {
    it(`${id} can be won with keyboard input only`, () => {
      const level = getLevel(id)!;
      const sim = createSim({ level, balance: DEFAULT_BALANCE });
      const bot = botFor(level);
      const kb = new KeyboardPlayer();
      let snap = sim.snapshot();
      for (let t = 0; t < 20 * 60 * 25 && snap.phase !== 'won' && snap.phase !== 'failed'; t++) snap = sim.step(kb.translate(snap, bot.act(snap)));
      expect(snap.failure?.reason ?? null).toBeNull();
      expect(snap.phase).toBe('won');
      for (const type of kb.produced) expect(['MOVE', 'STOP_MOVE', 'CONTEXT_ACTION', 'ASSIGN_WORKER', 'CHOOSE_UPGRADE']).toContain(type);
    });
  }
});
