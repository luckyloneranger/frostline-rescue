// Rope loop mechanic (opt-in per level through `LevelData.rope`). The player trails a rope from a
// post beside the camp. When the trail closes a loop, or comes home to camp, every snow tile inside
// the loop is ripped out at once. Pure and deterministic: no clock, no RNG. Rope state exists only
// in levels that author a rope, so other levels keep byte-identical state and checkpoints.
import type { SimSystem, SystemContext } from './context';
import { campRadius } from './snapshot';
import type { GameState } from './state';
import { earnUpgrade } from './upgrades';
import { catchWolves } from './wolves';

/** Distance between stored trail points (tiles). */
export const ROPE_SAMPLE = 0.3;
/** The rope closes a loop when the player comes this near to an earlier part of it (tiles). */
export const ROPE_CLOSE = 0.55;
/** Shortest rope that counts as a loop, so jitter and tight turns never close one (tiles). */
export const ROPE_MIN_LOOP = 3.5;
/** Longest rope: older points are dropped, so one lap can never clear the whole map. */
export const ROPE_MAX_POINTS = 120;

const round = (v: number): number => Math.round(v * 1000) / 1000;

/** Even-odd test of a point against a closed polygon stored as flat x, y pairs. */
export function insidePolygon(poly: readonly number[], x: number, y: number): boolean {
  let inside = false;
  const n = poly.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = poly[i * 2]!;
    const yi = poly[i * 2 + 1]!;
    const xj = poly[j * 2]!;
    const yj = poly[j * 2 + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Rip out every open snow tile whose centre is inside the loop. Returns how many were cleared. */
function ripOut(state: GameState, ctx: SystemContext, poly: readonly number[]): number {
  const { level } = ctx;
  const tiles: { x: number; y: number }[] = [];
  for (let y = 0; y < level.height; y++) {
    for (let x = 0; x < level.width; x++) {
      const i = y * level.width + x;
      if ((state.snow[i] ?? 0) === 0 || level.collision[y]?.[x] !== '.') continue;
      if (!insidePolygon(poly, x + 0.5, y + 0.5)) continue;
      state.snow[i] = 0;
      delete state.player.clearProgress[String(i)];
      tiles.push({ x, y });
    }
  }
  if (tiles.length > 0) ctx.emit({ type: 'SnowRoped', tiles });
  // During the pack attack a card for every wolf would keep stopping the fight.
  const caught = catchWolves(state, ctx, (x, y) => insidePolygon(poly, x, y));
  if (state.weather.stage !== 'finale') for (let n = caught; n > 0; n--) earnUpgrade(state, level);
  return tiles.length;
}

/** Runs after snow clearing and before reveals, so anything dug out by a loop appears this step. */
export const stepRope: SimSystem = (state, ctx) => {
  if (!ctx.level.rope) return;
  const p = state.player;
  if (p.collapsed) {
    delete p.rope;
    return;
  }
  const { camp } = ctx.level;
  if (Math.hypot(p.pos.x - camp.x, p.pos.y - camp.y) <= campRadius(state, ctx.balance)) {
    // Home again: the lap from camp and back closes through the camp centre.
    if (p.rope && p.rope.trail.length >= 6) ripOut(state, ctx, [...p.rope.trail, round(p.pos.x), round(p.pos.y), camp.x, camp.y]);
    delete p.rope;
    return;
  }
  const rope = (p.rope ??= { trail: [] });
  const t = rope.trail;
  const x = round(p.pos.x);
  const y = round(p.pos.y);
  if (t.length >= 2 && Math.hypot(x - t[t.length - 2]!, y - t[t.length - 1]!) < ROPE_SAMPLE) return;
  t.push(x, y);
  if (t.length > ROPE_MAX_POINTS * 2) t.splice(0, t.length - ROPE_MAX_POINTS * 2);
  // Oldest part first, so crossing the rope closes the largest loop. Walking back along the same
  // path encloses nothing and simply reels the rope in.
  const n = t.length / 2;
  for (let i = 0; i < n; i++) {
    if ((n - 1 - i) * ROPE_SAMPLE < ROPE_MIN_LOOP) break;
    if (Math.hypot(x - t[i * 2]!, y - t[i * 2 + 1]!) > ROPE_CLOSE) continue;
    ripOut(state, ctx, t.slice(i * 2));
    t.length = (i + 1) * 2;
    break;
  }
};
