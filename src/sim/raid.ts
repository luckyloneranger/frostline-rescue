// The wolf pack finale. Wolves run in from the edge of the map, circle just outside the camp, and one
// after another jump at the fire. Each that gets there scatters burning coal, then stands winded for a
// moment. A rope loop round a wolf takes it out for good. Near the player they leap at them instead.
import type { SystemContext } from './context';
import { coveredTiles, slide, solidsOf } from './footprints';
import { campRadius } from './snapshot';
import type { GameState, WolfState } from './state';
import { BITE_REACH, LEAP_FROM, setMode, WOLF } from './wolves';

/** A leaping wolf this near the fire has reached it (tiles). */
const FIRE_REACH = 1.5;

/** Walking steps to the fire from every tile the wolves can use, by tile index, round everything built. */
function pathField(ctx: SystemContext, covered: ReadonlySet<number>): Map<number, number> {
  const { level } = ctx;
  const W = level.width;
  const start = Math.floor(level.camp.y) * W + Math.floor(level.camp.x);
  const steps = new Map([[start, 0]]);
  const queue = [start];
  for (let q = 0; q < queue.length; q++) {
    const c = queue[q]!;
    for (const d of [1, -1, W, -W]) {
      const n = c + d;
      if (steps.has(n) || level.collision[Math.floor(n / W)]?.[n % W] !== '.') continue;
      // The furnace itself is where they are going.
      if (covered.has(n) && Math.hypot((n % W) + 0.5 - level.camp.x, Math.floor(n / W) + 0.5 - level.camp.y) > 1.6) continue;
      steps.set(n, steps.get(c)! + 1);
      queue.push(n);
    }
  }
  return steps;
}

export function sendPack(state: GameState, ctx: SystemContext): void {
  const def = ctx.level.finale;
  const f = state.finale;
  const size = def?.kind === 'wolves' && f ? def.packs[f.packs] : undefined;
  if (def?.kind !== 'wolves' || !f || size === undefined) return;
  const wolves = (state.wolves ??= []);
  for (let i = 0; i < size; i++) {
    const at = def.from[(f.packs * 2 + i) % def.from.length]!;
    wolves.push({ id: `raider-${f.packs + 1}-${i + 1}`, x: at.x, y: at.y, face: { x: 0, y: 1 }, mode: 'stalk', ticks: 0 });
  }
  f.packs += 1;
  f.since = 0;
  ctx.emit({ type: 'WolfPackArrived', count: size });
}

/** One step of the attack. True once every wolf of every pack is roped. */
export function stepRaid(state: GameState, ctx: SystemContext): boolean {
  const { level, balance, dt } = ctx;
  const t = balance.finale!;
  const bite = balance.wolves;
  const f = state.finale!;
  if (level.finale?.kind !== 'wolves' || !bite) return true;
  const wolves = state.wolves ?? [];
  const loose = wolves.filter((w) => w.mode !== 'caught');
  if (f.packs < level.finale.packs.length) {
    if (loose.length === 0 || f.since * dt >= t.packGapSec) sendPack(state, ctx);
  } else if (loose.length === 0) return true;

  const solids = solidsOf(state, level);
  const covered = coveredTiles(solids, level.width);
  const field = pathField(ctx, covered);
  const W = level.width;
  const { camp } = level;
  const inner = campRadius(state, balance);
  const ring = inner + t.ringGap;
  const p = state.player;
  const prey = !p.collapsed && Math.hypot(p.pos.x - camp.x, p.pos.y - camp.y) > inner;
  const ground = (x: number, y: number): boolean => level.collision[Math.floor(y)]?.[Math.floor(x)] === '.';
  /** Step along (dx, dy), sliding along rock and round huts. `past` is how far ahead it is looking. */
  const go = (w: WolfState, dx: number, dy: number, speed: number, past = 4): boolean => {
    const nx = w.x + dx * speed * dt;
    const ny = w.y + dy * speed * dt;
    const to = { x: nx, y: ny };
    const at = slide(solids, w, to, WOLF, past > 0 ? { x: w.x + dx * past, y: w.y + dy * past } : undefined);
    if (at !== to) {
      const went = Math.hypot(at.x - w.x, at.y - w.y);
      if (!ground(at.x, at.y) || went < speed * dt * (past > 0 ? 0.1 : 0.6)) return false;
      Object.assign(w, { x: at.x, y: at.y });
      return true;
    }
    if (ground(nx, ny)) Object.assign(w, { x: nx, y: ny });
    else if (Math.abs(dx) > 0.2 && ground(nx, w.y)) w.x = nx;
    else if (Math.abs(dy) > 0.2 && ground(w.x, ny)) w.y = ny;
    else return false;
    return true;
  };

  wolves.forEach((w, i) => {
    if (w.mode === 'caught') return;
    w.ticks += 1;
    const sec = w.ticks * dt;
    const cx = camp.x - w.x;
    const cy = camp.y - w.y;
    const d = Math.max(1e-6, Math.hypot(cx, cy));
    const px = p.pos.x - w.x;
    const py = p.pos.y - w.y;
    const pd = Math.max(1e-6, Math.hypot(px, py));
    switch (w.mode) {
      case 'rest':
        setMode(w, 'stalk');
        break;
      case 'stalk': {
        if (prey && pd <= LEAP_FROM) {
          delete w.raid;
          setMode(w, 'crouch');
        } else if (d > ring + (w.ticks > 1 ? 1.5 : 0.5)) {
          // Run in along the shortest way round the rocks. The prowl starts on arrival, and a detour
          // round a hut does not end it.
          w.ticks = 0;
          const tx = Math.floor(w.x);
          const ty = Math.floor(w.y);
          let best = field.get(ty * W + tx) ?? Infinity;
          let to: { x: number; y: number } | null = null;
          for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
            const n = field.get((ty + oy) * W + tx + ox);
            if (n === undefined || n >= best || !ground(tx + ox + 0.5, w.y) || !ground(w.x, ty + oy + 0.5)) continue;
            best = n;
            to = { x: tx + ox + 0.5, y: ty + oy + 0.5 };
          }
          const dx = to ? to.x - w.x : cx;
          const dy = to ? to.y - w.y : cy;
          const m = Math.max(1e-6, Math.hypot(dx, dy));
          w.face = { x: dx / m, y: dy / m };
          go(w, dx / m, dy / m, t.runSpeed);
        } else if (sec >= t.prowlSec + (i % 4) * 1.1) {
          w.raid = true;
          setMode(w, 'crouch');
        } else {
          const spin = i % 2 === 0 ? 1 : -1;
          const pull = (d - ring) * 0.8;
          const dx = (-cy / d) * spin + (cx / d) * pull;
          const dy = (cx / d) * spin + (cy / d) * pull;
          w.face = { x: dx, y: dy };
          if (!go(w, dx, dy, t.prowlSpeed)) w.face = { x: cx / d, y: cy / d };
        }
        break;
      }
      case 'crouch':
        if (w.raid) w.dir = { x: cx / d, y: cy / d };
        else if (sec <= bite.crouchSec / 2 || !w.dir) w.dir = { x: px / pd, y: py / pd };
        w.face = { ...w.dir };
        if (sec >= bite.crouchSec) setMode(w, 'leap');
        break;
      case 'leap': {
        const dir = w.raid ? { x: cx / d, y: cy / d } : (w.dir ?? w.face);
        w.face = { ...dir };
        const moved = go(w, dir.x, dir.y, bite.leapSpeed, w.raid && d > 2.4 ? d : 0) || (w.raid === true && d < 2);
        if (w.raid) {
          if (d <= FIRE_REACH) {
            const full = balance.furnace.levels[state.camp.buildings.furnace]?.maxFuel ?? 0;
            state.camp.fuel = Math.max(0, state.camp.fuel - full * t.raidLoss);
            // Some of it lands out where the wolf came from, for whoever is quick enough.
            const landing = (far: number): { x: number; y: number } => ({ x: Math.floor(camp.x - dir.x * far) + 0.5, y: Math.floor(camp.y - dir.y * far) + 0.5 });
            const hidden = (q: { x: number; y: number }): boolean => covered.has(Math.floor(q.y) * W + Math.floor(q.x));
            let at = landing(ring);
            for (let far = ring + 0.5; far < ring + 2.5 && hidden(at); far += 0.5) at = landing(far); // not under a hut
            const lump = Math.round((full * t.raidLoss) / 2);
            if (lump > 0 && ground(at.x, at.y)) {
              state.snow[Math.floor(at.y) * W + Math.floor(at.x)] = 0;
              state.resources.push({ id: `storm-${state.tick}-${i}-coal`, pos: at, resource: 'coal', remaining: lump, revealed: true });
            }
            ctx.emit({ type: 'FireRaided', wolfId: w.id });
          }
          if (d <= FIRE_REACH || !moved || sec > 2) setMode(w, 'home');
        } else if (prey && pd <= BITE_REACH) {
          p.condition = Math.max(0, p.condition - bite.biteLoss);
          setMode(w, 'home');
          ctx.emit({ type: 'WolfBit', wolfId: w.id });
        } else if (!moved || sec * bite.leapSpeed >= bite.leapTiles) {
          setMode(w, 'dizzy');
          ctx.emit({ type: 'WolfDizzy', wolfId: w.id });
        }
        if ((w.mode as string) !== 'leap') {
          delete w.dir;
          delete w.raid;
        }
        break;
      }
      case 'home': {
        // Back out of the firelight, then it has to catch its breath.
        w.face = { x: -cx / d, y: -cy / d };
        const moved = go(w, -cx / d, -cy / d, t.runSpeed);
        if (d < ring && moved && sec < 4) break;
        setMode(w, 'dizzy');
        w.ticks = Math.max(0, Math.round((bite.dizzySec - t.windedSec) / dt));
        break;
      }
      case 'dizzy':
        if (sec >= bite.dizzySec) setMode(w, 'stalk');
        break;
    }
  });
  return false;
}
