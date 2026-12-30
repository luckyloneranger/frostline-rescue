// The constant cold (levels with `LevelData.exposure`). Away from every warm zone the player loses
// warmth at any time, not only in the blizzard, and people waiting for rescue slowly freeze.
// Running out never ends the run: a player who blacks out wakes by the fire with their load left
// where they fell, and a frozen survivor just takes longer to warm up. Deterministic: no clock, no RNG.
import { RESOURCE_TYPES, type BalanceConfig, type ExposureBalance, type LevelData, type ResourceBag, type SimSnapshot, type SurvivorSnapshot } from '../contracts';
import type { SystemContext } from './context';
import { coveredTiles, solidsOf } from './footprints';
import { activePortableHeaters } from './portable-heater';
import { litHeaters, requirementMet, warmRadii } from './snapshot';
import type { GameState, SurvivorState } from './state';

/** Cold tuning scaled for the level, or null when the level has no constant cold. */
export function exposureOf(level: LevelData, balance: BalanceConfig): ExposureBalance | null {
  const e = balance.exposure;
  if (!e || !level.exposure) return null;
  return { ...e, playerLossPerSec: e.playerLossPerSec * level.exposure, strandedLossPerSec: e.strandedLossPerSec * level.exposure };
}

/** The player's warmth loss away from every fire. `stormLoss` is 0 outside a blizzard. */
export function playerLossPerSec(cold: ExposureBalance, stormLoss: number): number {
  return (stormLoss > 0 ? Math.max(stormLoss, cold.playerLossPerSec) * cold.stormFactor : cold.playerLossPerSec) * cold.playerLossFactor;
}

/** The sled run is on: everyone huddles under blankets, so the cold does not count. */
export const escaping = (state: GameState, level: LevelData): boolean => state.weather.stage === 'finale' && level.finale?.kind === 'sled';

/** Whether a survivor's authored signal prerequisite (if any) has been met. */
export function survivorSignalReady(state: GameState, level: LevelData, survivorId: string): boolean {
  for (const e of level.entities) {
    if (e.kind === 'survivor' && e.id === survivorId) return e.signalAfter === undefined || requirementMet(state, e.signalAfter);
  }
  return true;
}

/** In calm weather a furnace without coal still glows like the first campfire, so home always warms you. */
export function emberGlow(state: GameState, level: LevelData, balance: BalanceConfig, p: { x: number; y: number }): boolean {
  if (!level.exposure || state.weather.stage === 'blizzard') return false;
  return Math.hypot(p.x - level.camp.x, p.y - level.camp.y) <= (balance.furnace.levels[0]?.innerRadius ?? 0);
}

const waiting = (state: GameState, level: LevelData, s: SurvivorState): boolean =>
  s.status === 'stranded' || s.status === 'warming' || (s.status === 'hidden' && survivorSignalReady(state, level, s.id));

export function inWarmth(state: GameState, level: LevelData, balance: BalanceConfig, p: { x: number; y: number }): boolean {
  if (escaping(state, level)) return true;
  if (Math.hypot(p.x - level.camp.x, p.y - level.camp.y) <= warmRadii(state, balance).outer || emberGlow(state, level, balance, p)) return true;
  return [...litHeaters(state, level, balance), ...activePortableHeaters(state, level, balance)].some((h) => Math.hypot(p.x - h.x, p.y - h.y) <= h.outer);
}

/** Seconds the player must stay beside this survivor. */
export function warmHoldSec(balance: BalanceConfig, s: SurvivorState): number {
  return balance.rescue.warmHoldSec * (s.froze === 'ice' ? (balance.exposure?.frozenHoldFactor ?? 1) : 1);
}

/** People calling for help lose warmth until the player reaches them. */
export function stepFreezing(state: GameState, ctx: SystemContext, cold: ExposureBalance): void {
  for (const s of state.survivors) {
    if (s.status === 'warming' || s.froze || !waiting(state, ctx.level, s) || inWarmth(state, ctx.level, ctx.balance, s.pos)) continue;
    s.condition = Math.max(0, s.condition - cold.strandedLossPerSec * ctx.dt);
    if (s.condition > 0) continue;
    s.froze = 'ice';
    ctx.emit({ type: 'SurvivorFroze', survivorId: s.id });
  }
}

/** After a blackout the crew brings the player home. In the storm nobody can go out, so they stay down. */
export function stepBlackout(state: GameState, ctx: SystemContext, cold: ExposureBalance, inWarmth: boolean): void {
  const p = state.player;
  if (!p.collapsed || inWarmth || state.weather.stage === 'blizzard') {
    delete p.blackoutTicks;
    return;
  }
  p.blackoutTicks = (p.blackoutTicks ?? 0) + 1;
  if (p.blackoutTicks * ctx.dt < cold.blackoutSec) return;
  delete p.blackoutTicks;
  const dropped: ResourceBag = {};
  for (const r of RESOURCE_TYPES) {
    const n = p.inventory[r] ?? 0;
    if (n <= 0) continue;
    dropped[r] = n;
    state.resources.push({ id: `drop-${state.tick}-${r}`, pos: { x: p.pos.x, y: p.pos.y }, resource: r, remaining: n, revealed: true });
  }
  p.inventory = {};
  const { camp, collision } = ctx.level;
  const below = { x: camp.x, y: camp.y + 1.2 };
  const at = collision[Math.floor(below.y)]?.[Math.floor(below.x)] === '.' ? below : camp;
  p.pos = { x: at.x, y: at.y };
  p.condition = cold.wakeCondition;
  p.collapsed = false;
  ctx.emit({ type: 'PlayerCarriedHome', dropped });
}

/** Dug-up coal covers the shortfall plus this much, so refuelling on arrival cannot eat the storage goal. */
const DUG_SPARE = 3;
/** One armful, so a single trip brings it in. */
const DUG_MAX = 8;

/** Coal the level still asks for: unbuilt pads, the storage goal, and the storm itself. */
function coalStillNeeded(state: GameState, level: LevelData, balance: BalanceConfig): number {
  let n = 0;
  for (const p of level.pads) if (!requirementMet(state, p.id)) n += p.cost.coal ?? 0;
  for (const o of level.objectives) if (o.type === 'storage' && o.resource === 'coal' && !requirementMet(state, o.id)) n += o.amount;
  const furnace = balance.furnace.levels[state.camp.buildings.furnace];
  const storm = furnace ? Math.min(furnace.maxFuel, furnace.burnPerSec * balance.furnace.blizzardBurnMultiplier * level.weather.blizzardSec) : 0;
  return n + Math.max(0, storm - state.camp.fuel);
}

/**
 * Coal is finite and the furnace burns it all day, so a slow player could once run a level out of coal
 * for good. When the whole map holds less than the level still needs, more turns up by the camp.
 */
export function stepCoalSupply(state: GameState, ctx: SystemContext): void {
  const { level } = ctx;
  if (state.camp.buildings.furnace < 1 || state.weather.stage === 'blizzard' || state.weather.stage === 'finale' || state.weather.stage === 'cleared') return;
  let left = (state.camp.storage.coal ?? 0) + (state.player.inventory.coal ?? 0);
  // A buried optional cache the player never found does not count.
  const optional = new Set(level.entities.flatMap((e) => (e.kind === 'resource' && !e.mandatory ? [e.id] : [])));
  for (const r of state.resources) if (r.resource === 'coal' && (r.revealed || !optional.has(r.id))) left += r.remaining;
  const short = coalStillNeeded(state, level, ctx.balance) - left;
  if (short <= 0) return;
  const amount = Math.min(DUG_MAX, Math.ceil(short) + DUG_SPARE);
  const taken = [...level.pads, ...(level.heaters ?? []), ...(level.portableHeaters ?? []), ...(level.sled ? [level.sled] : [])];
  const covered = coveredTiles(solidsOf(state, level), level.width);
  let best: { x: number; y: number } | null = null;
  let bestD = Infinity;
  for (let y = 0; y < level.height; y++) {
    for (let x = 0; x < level.width; x++) {
      const at = { x: x + 0.5, y: y + 0.5 };
      const d = Math.hypot(at.x - level.camp.x, at.y - level.camp.y);
      if (d < 3 || d >= bestD || level.collision[y]?.[x] !== '.' || (state.snow[y * level.width + x] ?? 0) > 0) continue;
      if (covered.has(y * level.width + x) || taken.some((p) => Math.hypot(p.x - at.x, p.y - at.y) < 1.2) || state.resources.some((r) => r.remaining > 0 && Math.hypot(r.pos.x - at.x, r.pos.y - at.y) < 1)) continue;
      best = at;
      bestD = d;
    }
  }
  const at = best ?? { x: level.camp.x, y: level.camp.y };
  const id = `dug-${state.tick}-coal`;
  state.resources.push({ id, pos: { ...at }, resource: 'coal', remaining: amount, revealed: true });
  ctx.emit({ type: 'CoalDugUp', entityId: id, x: at.x, y: at.y, amount });
}

/** Snapshot part: how long someone waiting has left. Empty for levels without the constant cold. */
export function freezeView(state: GameState, level: LevelData, balance: BalanceConfig, s: SurvivorState): Pick<SurvivorSnapshot, 'freeze' | 'reachedTooLate'> {
  if (!exposureOf(level, balance)) return {};
  const full = level.entities.find((e) => e.kind === 'survivor' && e.id === s.id);
  const start = full?.kind === 'survivor' ? full.condition : balance.player.conditionMax;
  return {
    ...(waiting(state, level, s) ? { freeze: { left: s.froze === 'ice' ? 0 : Math.min(1, s.condition / Math.max(1, start)), frozen: s.froze === 'ice' } } : {}),
    ...(s.froze ? { reachedTooLate: true as const } : {}),
  };
}

export function playerExposed(state: GameState, level: LevelData, balance: BalanceConfig): SimSnapshot['cold'] {
  const cold = exposureOf(level, balance);
  if (!cold) return undefined;
  return { losing: !inWarmth(state, level, balance, state.player.pos), danger: state.player.condition < cold.chilledBelow };
}

