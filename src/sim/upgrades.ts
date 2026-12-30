// Upgrade choice (levels with `LevelData.upgrades`): every finished building earns a pick of one from
// three. Upgrades are plain changes to the balance table, so every system honours them unchanged.
// The offer is drawn from the sim's own seeded RNG, so runs stay reproducible.
import { UPGRADE_IDS, type BalanceConfig, type LevelData, type UpgradeId } from '../contracts';
import type { SystemContext } from './context';
import type { GameState } from './state';

export const OFFER_SIZE = 3;

const CHANGES: Readonly<Record<UpgradeId, (b: BalanceConfig) => BalanceConfig>> = {
  coat: (b) => (b.exposure ? { ...b, exposure: { ...b.exposure, playerLossFactor: b.exposure.playerLossFactor * 0.65 } } : b),
  pack: (b) => ({ ...b, player: { ...b.player, startCapacity: b.player.startCapacity + 4, capacityByWorkshop: b.player.capacityByWorkshop.map((c) => c + 4) } }),
  boots: (b) => ({ ...b, player: { ...b.player, deepSnowSpeedFactor: Math.min(1, b.player.deepSnowSpeedFactor + 0.25) } }),
  shovel: (b) => ({ ...b, player: { ...b.player, clearPowerPerSec: b.player.clearPowerPerSec.map((c) => c * 1.5) } }),
  hands: (b) => ({ ...b, rescue: { ...b.rescue, warmHoldSec: b.rescue.warmHoldSec * 0.5 } }),
  embers: (b) => ({ ...b, furnace: { ...b.furnace, levels: b.furnace.levels.map((l) => ({ ...l, burnPerSec: l.burnPerSec * 0.65 })) } }),
  crew: (b) => ({
    ...b,
    workers: { stokerCoalPerSec: b.workers.stokerCoalPerSec * 1.5, cookMealSec: b.workers.cookMealSec / 1.5, gathererTripSec: b.workers.gathererTripSec / 1.5 },
  }),
};

const cache = new WeakMap<BalanceConfig, Map<string, BalanceConfig>>();

/** The balance with every owned upgrade applied (the same object when there are none). */
export function upgradedBalance(base: BalanceConfig, state: GameState): BalanceConfig {
  const owned = state.upgrades?.owned;
  if (!owned || owned.length === 0) return base;
  const byKey = cache.get(base) ?? new Map<string, BalanceConfig>();
  cache.set(base, byKey);
  const key = owned.join();
  const hit = byKey.get(key) ?? owned.reduce((b, id) => CHANGES[id](b), base);
  byKey.set(key, hit);
  return hit;
}

/** A finished building earns one choice. */
export function earnUpgrade(state: GameState, level: LevelData): void {
  if (!level.upgrades) return;
  (state.upgrades ??= { owned: [], offer: [], pending: 0 }).pending += 1;
}

/** Runs after every system: turns an earned choice into three options, while any are left. */
export function offerUpgrade(state: GameState, ctx: SystemContext): void {
  const u = state.upgrades;
  if (!u || u.pending <= 0 || u.offer.length > 0 || state.phase === 'won' || state.phase === 'failed') return;
  u.pending -= 1;
  const left = UPGRADE_IDS.filter((id) => !u.owned.includes(id));
  while (left.length > 0 && u.offer.length < OFFER_SIZE) u.offer.push(...left.splice(ctx.rng.int(0, left.length), 1));
  if (u.offer.length > 0) ctx.emit({ type: 'UpgradeOffered', options: [...u.offer] });
}

export function chooseUpgrade(state: GameState, id: UpgradeId): boolean {
  const u = state.upgrades;
  if (!u || !u.offer.includes(id)) return false;
  u.owned.push(id);
  u.offer = [];
  return true;
}
