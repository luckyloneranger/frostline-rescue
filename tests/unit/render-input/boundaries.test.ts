// Architecture checks for the render/input module: game rules stay in the sim, Phaser and the DOM
// stay in the two adapter files, and renderer code never imports simulation internals.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSim } from '../../../src/sim';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { LEVEL_1 } from '../../../src/content/level1';
import { createInputController } from '../../../src/input/input-controller';

const ROOT = join(__dirname, '..', '..', '..');
const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const files = (dir: string) => readdirSync(join(ROOT, dir)).filter((f) => f.endsWith('.ts')).map((f) => join(dir, f));

const ADAPTERS = new Set(['src/game/game-scene.ts', 'src/input/input-adapter.ts']);

describe('render-input boundaries', () => {
  for (const f of [...files('src/game'), ...files('src/input')]) {
    const src = strip(readFileSync(join(ROOT, f), 'utf8'));
    it(`${f} imports no simulation internals`, () => {
      for (const m of src.matchAll(/from\s+['"]([^'"]+)['"]/g)) expect(m[1]?.includes('/sim'), `${m[1]} in ${f}`).toBe(false);
    });
    if (!ADAPTERS.has(f)) {
      it(`${f} is pure (no Phaser, DOM, clock or Math.random)`, () => {
        expect(/from\s+['"]phaser['"]|\bPhaser\b/.test(src)).toBe(false);
        expect(/\b(window|document|localStorage|requestAnimationFrame|setTimeout|setInterval)\b/.test(src)).toBe(false);
        expect(/\bDate\.now\b|\bnew Date\b|\bperformance\.now\b|\bMath\.random\b/.test(src)).toBe(false);
      });
    }
  }

  it('the renderer never calls sim mutation APIs', () => {
    for (const f of [...files('src/game'), ...files('src/input')]) {
      const src = strip(readFileSync(join(ROOT, f), 'utf8'));
      expect(/\.(enqueue|step|restore)\s*\(/.test(src), f).toBe(false);
    }
  });

  it('sim accepts every action the controller emits (keyboard + touch session)', () => {
    const sim = createSim({ level: LEVEL_1, balance: DEFAULT_BALANCE });
    const c = createInputController();
    const view = { width: 390, height: 844 };
    const actions = [];
    c.keyDown('KeyW');
    actions.push(...c.poll());
    c.keyDown('KeyD');
    actions.push(...c.poll());
    c.keyUp('KeyW');
    c.keyUp('KeyD');
    actions.push(...c.poll());
    c.pointerDown(1, 'touch', 120, 700, view);
    for (let i = 0; i < 40; i++) {
      c.pointerMove(1, 120 + Math.cos(i) * 70, 700 + Math.sin(i) * 70);
      actions.push(...c.poll());
    }
    c.pointerUp(1);
    actions.push(...c.poll());
    expect(actions.length).toBeGreaterThan(5);
    for (const a of actions) expect(sim.enqueue(a), JSON.stringify(a)).toEqual({ ok: true });
  });
});
