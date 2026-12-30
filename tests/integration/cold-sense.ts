// Shared by the scripted players: when to turn back to the fire, and which upgrade to take.
import type { SimSnapshot, UpgradeId } from '../../src/contracts';

const TASTE: readonly UpgradeId[] = ['boots', 'coat', 'shovel', 'pack', 'embers', 'hands', 'crew'];
export const pickUpgrade = (offer: readonly UpgradeId[]): UpgradeId => TASTE.find((u) => offer.includes(u)) ?? offer[0]!;

/** Heads home while there is still enough warmth for the walk, and leaves again once warm. */
export class ColdSense {
  private warming = false;
  needsFire(snap: SimSnapshot): boolean {
    if (!snap.cold || snap.player.collapsed) return false;
    const { position: p, condition } = snap.player;
    const d = Math.hypot(p.x - snap.camp.position.x, p.y - snap.camp.position.y);
    if (snap.cold.losing && condition < 12 + d * 1.6) this.warming = true;
    else if (condition >= 90) this.warming = false;
    return this.warming;
  }
}

/** Coal to fetch while a plan step waits for a pad that coal is missing for. */
export const missingCoal = (snap: SimSnapshot, padId: string): SimSnapshot['resources'][number] | undefined => {
  const pad = snap.camp.pads.find((p) => p.id === padId);
  if (!snap.cold || pad?.state !== 'unaffordable' || snap.player.carried > 2) return undefined;
  if ((snap.camp.storage.coal ?? 0) + (snap.player.inventory.coal ?? 0) >= (pad.cost.coal ?? 0)) return undefined;
  return snap.resources.find((r) => r.resource === 'coal' && r.remaining > 0);
};

/** Supplies that turned up during play: a load dropped in a blackout, or coal the crew dug up. */
export const looseSupply = (snap: SimSnapshot): SimSnapshot['resources'][number] | undefined =>
  snap.player.carried >= snap.player.capacity
    ? undefined
    : snap.weather.stage === 'blizzard'
      ? // In the storm: run for the coal a gust threw out, one sack at a time, and bring it home.
        snap.player.carried > 0 || snap.player.condition < 60 ? undefined : snap.resources.find((r) => r.remaining > 0 && r.id.startsWith('storm-'))
      : snap.resources.find((r) => r.remaining > 0 && /^(drop|dug)-/.test(r.id));
