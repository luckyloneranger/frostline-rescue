// Wolves (levels with `LevelData.wolves`). A wolf stalks a player who strays from the fire, crouches,
// then leaps in a straight line. A leap that misses leaves it dizzy, and a rope loop closed round it
// ties it up for good, which earns an upgrade. Wolves never enter warmth. Deterministic: no clock, no RNG.
import type { LevelData, WolfSnapshot } from '../contracts';
import type { SimSystem, SystemContext } from './context';
import { inWarmth } from './exposure';
import { circle, slide, solidsOf, WOLF_RADIUS } from './footprints';
import { requirementMet } from './snapshot';
import type { GameState, WolfState } from './state';

/** How near a leaping wolf must pass to bite (tiles). */
export const BITE_REACH = 0.6;
/** It crouches to leap from this far away (tiles). */
export const LEAP_FROM = 2.6;
/** A wolf that cannot find its way home settles where it is after this long (seconds). */
const GIVE_UP_SEC = 8;

const awake = (state: GameState, level: LevelData, id: string): boolean =>
  (level.wolves?.find((d) => d.id === id)?.requires ?? []).every((r) => requirementMet(state, r));

export function setMode(w: WolfState, mode: WolfState['mode']): void {
  w.mode = mode;
  w.ticks = 0;
}

export const WOLF = circle(WOLF_RADIUS);

/**
 * One step along (dx, dy), sliding along obstacles and trotting round buildings. A `leap` that lands on a
 * building ends there. Returns false when it could not move at all.
 */
function move(state: GameState, ctx: SystemContext, w: WolfState, dx: number, dy: number, dist: number, leap = false): boolean {
  const free = (x: number, y: number): boolean =>
    ctx.level.collision[Math.floor(y)]?.[Math.floor(x)] === '.' && !inWarmth(state, ctx.level, ctx.balance, { x, y });
  const nx = w.x + dx * dist;
  const ny = w.y + dy * dist;
  const to = { x: nx, y: ny };
  const at = slide(solidsOf(state, ctx.level), w, to, WOLF, leap ? undefined : { x: w.x + dx * 4, y: w.y + dy * 4 });
  if (at !== to) {
    const went = Math.hypot(at.x - w.x, at.y - w.y);
    if (!free(at.x, at.y) || went < dist * (leap ? 0.6 : 0.1)) return false;
    w.x = at.x;
    w.y = at.y;
    return true;
  }
  if (free(nx, ny)) {
    w.x = nx;
    w.y = ny;
  } else if (Math.abs(dx) > 0.2 && free(nx, w.y)) w.x = nx;
  else if (Math.abs(dy) > 0.2 && free(w.x, ny)) w.y = ny;
  else return false;
  return true;
}

export const stepWolves: SimSystem = (state, ctx) => {
  const t = ctx.balance.wolves;
  if (!state.wolves || !t) return;
  if (state.weather.stage === 'finale' && ctx.level.finale?.kind === 'wolves') return; // see raid.ts
  const p = state.player;
  const prey = !p.collapsed && !inWarmth(state, ctx.level, ctx.balance, p.pos);
  for (const w of state.wolves) {
    if (w.mode === 'caught' || !awake(state, ctx.level, w.id)) continue;
    w.ticks += 1;
    const sec = w.ticks * ctx.dt;
    const dx = p.pos.x - w.x;
    const dy = p.pos.y - w.y;
    const d = Math.hypot(dx, dy);
    if (d > 1e-6 && w.mode !== 'leap' && w.mode !== 'home' && w.mode !== 'dizzy') w.face = { x: dx / d, y: dy / d };
    switch (w.mode) {
      case 'rest':
        if (prey && sec >= t.restSec && d < t.sightRadius) {
          setMode(w, 'stalk');
          ctx.emit({ type: 'WolfStalks', wolfId: w.id });
        }
        break;
      case 'stalk':
        if (!prey || d > t.sightRadius * 1.6) setMode(w, 'home');
        else if (d <= LEAP_FROM) setMode(w, 'crouch');
        else if (!move(state, ctx, w, dx / d, dy / d, t.stalkSpeed * ctx.dt) && sec > GIVE_UP_SEC) setMode(w, 'home');
        break;
      case 'crouch':
        // Watches the player until halfway, then the direction is fixed, so stepping aside works.
        if (sec <= t.crouchSec / 2) w.dir = { ...w.face };
        if (sec >= t.crouchSec) setMode(w, 'leap');
        break;
      case 'leap': {
        const dir = w.dir ?? w.face;
        w.face = { ...dir };
        const moved = move(state, ctx, w, dir.x, dir.y, t.leapSpeed * ctx.dt, true);
        if (prey && Math.hypot(p.pos.x - w.x, p.pos.y - w.y) <= BITE_REACH) {
          p.condition = Math.max(0, p.condition - t.biteLoss);
          delete w.dir;
          setMode(w, 'home');
          ctx.emit({ type: 'WolfBit', wolfId: w.id });
        } else if (!moved || sec * t.leapSpeed >= t.leapTiles) {
          delete w.dir;
          setMode(w, 'dizzy');
          ctx.emit({ type: 'WolfDizzy', wolfId: w.id });
        }
        break;
      }
      case 'dizzy':
        if (sec >= t.dizzySec) setMode(w, prey ? 'stalk' : 'home');
        break;
      case 'home': {
        const def = ctx.level.wolves?.find((q) => q.id === w.id);
        const hx = (def?.x ?? w.x) - w.x;
        const hy = (def?.y ?? w.y) - w.y;
        const far = Math.hypot(hx, hy);
        if (far < 0.3 || sec > GIVE_UP_SEC) {
          setMode(w, 'rest');
          break;
        }
        w.face = { x: hx / far, y: hy / far };
        move(state, ctx, w, hx / far, hy / far, t.stalkSpeed * 1.6 * ctx.dt);
        break;
      }
    }
  }
};

/** Every wolf inside a closed rope loop is tied up. Returns how many. */
export function catchWolves(state: GameState, ctx: SystemContext, inside: (x: number, y: number) => boolean): number {
  let n = 0;
  for (const w of state.wolves ?? []) {
    if (w.mode === 'caught' || !awake(state, ctx.level, w.id) || !inside(w.x, w.y)) continue;
    setMode(w, 'caught');
    delete w.dir;
    n += 1;
    ctx.emit({ type: 'WolfCaught', wolfId: w.id });
  }
  return n;
}

export function wolvesView(state: GameState, level: LevelData): readonly WolfSnapshot[] | undefined {
  return state.wolves
    ?.filter((w) => awake(state, level, w.id))
    .map((w) => ({ id: w.id, position: { x: w.x, y: w.y }, facing: { ...w.face }, mode: w.mode }));
}
