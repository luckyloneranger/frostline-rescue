// Active blizzard (levels with `LevelData.gusts`). Every few seconds a gust blows the furnace down and
// drops a coal sack out in the snow, so the finale is won by running for coal, not by waiting. Each
// sack holds a little more than the gust took. Deterministic: positions come from the sim's own RNG.
import type { SimSystem, SystemContext } from './context';
import { coveredTiles, solidsOf } from './footprints';
import { campRadius } from './snapshot';
import type { GameState } from './state';

const ticks = (sec: number, dt: number): number => Math.round(sec / dt);

/** Open ground the player can walk to from camp without a long detour, outside the fire's reach. */
function landing(state: GameState, ctx: SystemContext): { x: number; y: number } | null {
  const { level } = ctx;
  const near = campRadius(state, ctx.balance) + 1;
  const W = level.width;
  const start = Math.floor(level.camp.y) * W + Math.floor(level.camp.x);
  const steps = new Map<number, number>([[start, 0]]);
  const queue = [start];
  const spots: number[] = [];
  const covered = coveredTiles(solidsOf(state, level), W);
  const ice = new Set((level.fragileIce ?? []).map((i) => Math.floor(i.y) * W + Math.floor(i.x)));
  for (let q = 0; q < queue.length; q++) {
    const c = queue[q]!;
    const n = steps.get(c)!;
    const x = c % W;
    const y = Math.floor(c / W);
    const d = Math.hypot(x + 0.5 - level.camp.x, y + 0.5 - level.camp.y);
    if (d > near && d < near + 4 && !covered.has(c) && !state.resources.some((r) => r.remaining > 0 && Math.hypot(r.pos.x - x - 0.5, r.pos.y - y - 0.5) < 1)) spots.push(c);
    if (n > near + 7) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const k = (y + dy) * W + x + dx;
      if (steps.has(k) || ice.has(k) || level.collision[y + dy]?.[x + dx] !== '.') continue;
      steps.set(k, n + 1);
      queue.push(k);
    }
  }
  if (spots.length === 0) return null;
  const pick = spots[ctx.rng.int(0, spots.length)]!;
  return { x: (pick % W) + 0.5, y: Math.floor(pick / W) + 0.5 };
}

export const stepGusts: SimSystem = (state, ctx) => {
  const t = ctx.balance.gusts;
  if (!ctx.level.gusts || !t || state.weather.stage !== 'blizzard') return;
  const furnace = ctx.balance.furnace.levels[state.camp.buildings.furnace];
  if (!furnace || furnace.maxFuel <= 0) return;
  const elapsed = ticks(ctx.level.weather.blizzardSec, ctx.dt) - state.weather.ticksRemaining;
  const since = elapsed - ticks(t.firstSec, ctx.dt);
  if (since < 0 || since % ticks(t.everySec, ctx.dt) !== 0 || state.weather.ticksRemaining < ticks(t.quietEndSec, ctx.dt)) return;
  const loss = furnace.maxFuel * t.fuelLoss;
  state.camp.fuel = Math.max(0, state.camp.fuel - loss);
  const at = landing(state, ctx);
  const id = `storm-${state.tick}-coal`;
  if (at) {
    state.snow[Math.floor(at.y) * ctx.level.width + Math.floor(at.x)] = 0;
    state.resources.push({ id, pos: at, resource: 'coal', remaining: Math.ceil(loss) + 1, revealed: true });
  }
  ctx.emit({ type: 'GustHit', entityId: at ? id : null, x: at?.x ?? ctx.level.camp.x, y: at?.y ?? ctx.level.camp.y });
};
