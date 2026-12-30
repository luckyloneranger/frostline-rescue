// Endings other than the storm (levels with `LevelData.finale`). The forecast counts down as usual, then
// the weather stage becomes 'finale' and one of these runs until it is won or lost:
//   wolves: packs jump at the fire (see raid.ts); rope every one of them.
//   rescue: a lost party calls for help; bring them all home before the storm lands.
//   sled:   an avalanche sweeps up the valley; drive to the gate ahead of it, picking up
//           the people along the road.
// The retry checkpoint is taken just before it starts, so each one must be winnable from any state the
// player can bring into it. Deterministic: no clock, no RNG. State exists only while a finale runs.
import type { BalanceConfig, FailureReason, FinaleSnapshot, LevelData } from '../contracts';
import type { SystemContext, SimSystem } from './context';
import { escaping } from './exposure';
import { sendPack, stepRaid } from './raid';
import { campRadius } from './snapshot';
import type { GameState, SurvivorState } from './state';

const HOME = new Set<SurvivorState['status']>(['resting', 'worker']);
const PARTY = 'finale-';
/** The gate is reached within this distance (tiles). */
const GATE_REACH = 1.3;
/** People along the road jump on when the sled passes this near (tiles). */
const JUMP_ON = 1.6;
/** The avalanche starts this far below the map. */
const FRONT_BELOW = 3;
/** Where it stands when the head start is over: just below the fire. */
const FRONT_AT_CAMP = 2.6;

const party = (state: GameState): SurvivorState[] => state.survivors.filter((s) => s.id.startsWith(PARTY));
const atCamp = (state: GameState, level: LevelData, balance: BalanceConfig): boolean =>
  !state.player.collapsed && Math.hypot(state.player.pos.x - level.camp.x, state.player.pos.y - level.camp.y) <= campRadius(state, balance);

/** The sled leaves from the fire, so the countdown holds at its end until the player is there. */
export function finaleWaits(state: GameState, ctx: SystemContext): boolean {
  return ctx.level.finale?.kind === 'sled' && !atCamp(state, ctx.level, ctx.balance);
}

/** Lost people appear where the level says, buried if there is snow. */
function placeParty(state: GameState, ctx: SystemContext, people: readonly { x: number; y: number }[]): void {
  people.forEach((p, i) => {
    const buried = (state.snow[Math.floor(p.y) * ctx.level.width + Math.floor(p.x)] ?? 0) > 0;
    state.survivors.push({ id: `${PARTY}${i + 1}`, pos: { x: p.x, y: p.y }, status: buried ? 'hidden' : 'stranded', condition: ctx.balance.player.conditionMax, role: null, timerTicks: 0 });
  });
}

export function startFinale(state: GameState, ctx: SystemContext): void {
  const { level, balance } = ctx;
  const def = level.finale;
  const t = balance.finale;
  if (!def || !t) return;
  state.weather.stage = 'finale';
  state.weather.ticksRemaining = 0;
  state.phase = 'blizzard';
  state.finale = { ticks: 0, packs: 0, since: 0, early: (state.wolves ?? []).filter((w) => w.mode === 'caught').length };
  ctx.emit({ type: 'FinaleStarted', kind: def.kind });
  if (def.kind === 'wolves') {
    const full = balance.furnace.levels[state.camp.buildings.furnace]?.maxFuel ?? 0;
    state.camp.fuel = Math.max(state.camp.fuel, full * t.startFuel);
    state.camp.fuelOutTicks = 0;
    // Wolves still loose on the map join in.
    for (const w of state.wolves ?? []) if (w.mode !== 'caught') Object.assign(w, { mode: 'stalk', ticks: 0 });
    sendPack(state, ctx);
  } else if (def.kind === 'rescue') placeParty(state, ctx, def.people);
  else {
    placeParty(state, ctx, def.people);
    state.player.sled = { attached: true, headingRad: -Math.PI / 2 };
    for (const w of state.wolves ?? []) if (w.mode !== 'caught') Object.assign(w, { mode: 'home', ticks: 0 });
    for (const s of state.survivors) if (s.status === 'resting') s.status = 'worker';
    seat(state);
  }
}

/** Everyone rides on the sled behind the player. */
function seat(state: GameState): void {
  const a = state.player.sled?.headingRad ?? 0;
  state.survivors.forEach((s, i) => {
    if (!HOME.has(s.status)) return;
    const back = 0.9 + Math.floor(i / 2) * 0.42;
    const side = (i % 2 === 0 ? -1 : 1) * 0.2;
    s.pos = { x: state.player.pos.x - Math.cos(a) * back - Math.sin(a) * side, y: state.player.pos.y - Math.sin(a) * back + Math.cos(a) * side };
  });
}

/** The edge of the avalanche: up to the camp during the head start, then at a steady pace to the gate. */
export function avalancheFront(state: GameState, level: LevelData, balance: BalanceConfig): number | null {
  const def = level.finale;
  const t = balance.finale;
  if (def?.kind !== 'sled' || !t || !state.finale) return null;
  const sec = state.finale.ticks / 20;
  const from = level.height + FRONT_BELOW;
  const camp = level.camp.y + FRONT_AT_CAMP;
  if (sec <= t.headStartSec) return from + (camp - from) * (sec / t.headStartSec);
  return Math.max(-1, camp + ((def.exit.y - camp) * (sec - t.headStartSec)) / Math.max(1, def.seconds - t.headStartSec));
}

/** Speed of the sled during the escape, or null outside it. */
export function sledRunSpeed(state: GameState, level: LevelData, balance: BalanceConfig): number | null {
  if (!escaping(state, level) || !balance.finale) return null;
  const { x, y } = state.player.pos;
  return (state.snow[Math.floor(y) * level.width + Math.floor(x)] ?? 0) > 0 ? balance.finale.sledSnowSpeed : balance.finale.sledSpeed;
}

/** The loaded sled breaks through snow of any depth, but only once it is on it. */
export function plough(state: GameState, ctx: SystemContext): void {
  const { level, balance } = ctx;
  if (!escaping(state, level) || !balance.finale) return;
  const { x, y } = state.player.pos;
  const r = balance.finale.ploughRadius;
  const a = state.player.sled?.headingRad ?? 0;
  for (let ty = Math.floor(y - r); ty <= Math.floor(y + r); ty++) {
    for (let tx = Math.floor(x - r); tx <= Math.floor(x + r); tx++) {
      const dx = tx + 0.5 - x;
      const dy = ty + 0.5 - y;
      // Only what is under and behind the sled, so fresh snow ahead still slows it down.
      if (level.collision[ty]?.[tx] !== '.' || Math.hypot(dx, dy) > r || dx * Math.cos(a) + dy * Math.sin(a) > 0.2) continue;
      const i = ty * level.width + tx;
      if ((state.snow[i] ?? 0) === 0) continue;
      state.snow[i] = 0;
      delete state.player.clearProgress[String(i)];
      ctx.emit({ type: 'SnowDepthReduced', x: tx, y: ty, depth: 0 });
    }
  }
}

function win(state: GameState, ctx: SystemContext): void {
  const kind = ctx.level.finale!.kind;
  state.weather.stage = 'cleared';
  state.phase = 'playing';
  ctx.emit({ type: 'FinaleWon', kind });
}

export const stepFinale: SimSystem = (state, ctx) => {
  const def = ctx.level.finale;
  const f = state.finale;
  if (!def || !f || state.weather.stage !== 'finale') return;
  f.ticks += 1;
  if (def.kind === 'wolves') {
    f.since += 1;
    if (stepRaid(state, ctx)) win(state, ctx);
  } else if (def.kind === 'rescue') {
    const people = party(state);
    // Their warmth is the clock: it runs out as the storm lands.
    const left = Math.max(0, 1 - (f.ticks * ctx.dt) / def.seconds);
    for (const s of people) if (s.status === 'hidden' || s.status === 'stranded') s.condition = ctx.balance.player.conditionMax * left;
    if (people.every((s) => HOME.has(s.status))) win(state, ctx);
  } else {
    const p = state.player.pos;
    const people = party(state);
    for (const s of people) {
      if (HOME.has(s.status) || Math.hypot(s.pos.x - p.x, s.pos.y - p.y) > JUMP_ON) continue;
      s.status = 'worker';
      s.timerTicks = 0;
      ctx.emit({ type: 'SurvivorRescued', survivorId: s.id });
    }
    seat(state);
    if (people.every((s) => HOME.has(s.status)) && Math.hypot(p.x - def.exit.x, p.y - def.exit.y) <= GATE_REACH) win(state, ctx);
  }
};

export function finaleFailure(state: GameState, ctx: SystemContext): FailureReason | null {
  const def = ctx.level.finale;
  const f = state.finale;
  if (!def || !f) return null;
  if (def.kind === 'wolves') return state.camp.fuel <= 0 && state.camp.fuelOutTicks * ctx.dt >= ctx.balance.furnace.outGraceSec ? 'pack-won' : null;
  if (def.kind === 'rescue') return f.ticks * ctx.dt >= def.seconds ? 'left-behind' : null;
  const front = avalancheFront(state, ctx.level, ctx.balance) ?? Infinity;
  if (state.player.pos.y > front - 0.2) return 'swept';
  return party(state).some((s) => !HOME.has(s.status) && s.pos.y > front) ? 'left-behind' : null;
}

export function finaleView(state: GameState, level: LevelData, balance: BalanceConfig): FinaleSnapshot | undefined {
  const def = level.finale;
  if (!def || !balance.finale) return undefined;
  const on = state.finale !== undefined;
  const w = state.weather;
  const wolves = state.wolves ?? [];
  const people = party(state);
  const coming = def.kind === 'wolves' && on ? def.packs.slice(state.finale!.packs).reduce((a, b) => a + b, 0) : 0;
  // Wolves roped before the attack are not part of it.
  const early = state.finale?.early ?? 0;
  return {
    kind: def.kind,
    active: w.stage === 'finale',
    waiting: def.kind === 'sled' && w.stage === 'forecast' && w.ticksRemaining <= 2 && !atCamp(state, level, balance),
    total: !on ? 0 : def.kind === 'wolves' ? wolves.length - early + coming : people.length,
    done: !on ? 0 : def.kind === 'wolves' ? wolves.filter((q) => q.mode === 'caught').length - early : people.filter((s) => HOME.has(s.status)).length,
    secondsLeft: def.kind === 'rescue' && on ? Math.max(0, def.seconds - state.finale!.ticks / 20) : null,
    seconds: def.kind === 'rescue' ? def.seconds : null,
    exit: def.kind === 'sled' ? { ...def.exit } : null,
    front: avalancheFront(state, level, balance),
  };
}

/** The same level ending in the plain storm (daily challenges change the storm itself). */
export function withStorm(level: LevelData): LevelData {
  const { finale: _finale, ...rest } = level;
  return rest;
}
