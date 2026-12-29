// OWNER: cosmetics (P2-7). The cosmetic catalogue: player outfits, sled skins and camp decorations.
// Cosmetics are presentation only. This module (and everything in src/cosmetics) is never imported by
// src/sim or src/contracts; tests/unit/cosmetics enforces that and checks the sim hash is unchanged
// with every item equipped. No imports here, so any layer can use the catalogue.

export const COSMETIC_SLOTS = ['outfit', 'sled', 'camp'] as const;
export type CosmeticSlot = (typeof COSMETIC_SLOTS)[number];

export interface CosmeticItem {
  /** Stable id, also the file name under public/assets/cosmetics/. Never change an id once shipped. */
  readonly id: string;
  readonly slot: CosmeticSlot;
  /** Provider-neutral product id sent to a PurchaseProvider; null for free items. */
  readonly productId: string | null;
  /** Abstract price tier shown in the test store (no currency; real prices belong to a live provider). */
  readonly tier: 0 | 1 | 2;
  /** Phaser texture key (loaded by the scene from `url`). */
  readonly texture: string;
  /** URL under public/ (same origin). */
  readonly url: string;
}

const item = (id: string, slot: CosmeticSlot, tier: 0 | 1 | 2): CosmeticItem => ({
  id,
  slot,
  productId: tier === 0 ? null : `frostline.cosmetic.${id}`,
  tier,
  texture: `cos-${id}`,
  url: `assets/cosmetics/${id}.svg`,
});

export const COSMETIC_CATALOGUE: readonly CosmeticItem[] = [
  item('outfit-glacier', 'outfit', 0),
  item('outfit-aurora', 'outfit', 1),
  item('outfit-midnight', 'outfit', 2),
  item('sled-frost', 'sled', 0),
  item('sled-ember', 'sled', 1),
  item('sled-aurora', 'sled', 2),
  item('camp-lanterns', 'camp', 0),
  item('camp-snowman', 'camp', 1),
  item('camp-pennants', 'camp', 2),
];

const BY_ID = new Map(COSMETIC_CATALOGUE.map((i) => [i.id, i]));
const BY_PRODUCT = new Map(COSMETIC_CATALOGUE.flatMap((i) => (i.productId ? [[i.productId, i] as const] : [])));

export const getCosmetic = (id: string): CosmeticItem | undefined => BY_ID.get(id);
export const cosmeticByProduct = (productId: string): CosmeticItem | undefined => BY_PRODUCT.get(productId);
export const isFree = (i: CosmeticItem): boolean => i.productId === null;
export const itemsForSlot = (slot: CosmeticSlot): readonly CosmeticItem[] => COSMETIC_CATALOGUE.filter((i) => i.slot === slot);
