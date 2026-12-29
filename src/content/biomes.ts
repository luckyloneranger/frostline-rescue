// P2 biomes (owner: product). A biome is presentation data only: palette, terrain tint variants and
// a weather look. It never changes simulation rules, so checkpoints and hashes do not depend on it.
// Levels pick one with the optional `LevelData.biome`; absent means the default tundra (Levels 1-3).
// Original art direction for Frostline Rescue; no third-party material.
import type { LevelData } from '../contracts';

export interface BiomeWeatherLook {
  /** Blizzard overlay colour; null keeps the view model's colour. */
  readonly overlayTint: number | null;
  /** Multiplier on the blizzard streak scroll speed (wind strength). */
  readonly windFactor: number;
  /** Vertical streak drift per frame relative to the default (negative = rises, sea spray). */
  readonly liftFactor: number;
  /** Multiplier on the falling-snow particle count (0..2). */
  readonly snowfallFactor: number;
}

export interface BiomeDef {
  readonly id: string;
  /** Tint over the ground tile sprite (0xffffff = untouched art). */
  readonly groundTint: number;
  /** Snow tint by depth 0..3. */
  readonly snowTints: readonly [number, number, number, number];
  /**
   * Terrain variants: extra tints picked per tile by a fixed hash, multiplied over the depth tint.
   * Depth stays readable from shape and shadow, so variants never carry meaning (never colour alone).
   */
  readonly terrainVariants: readonly { readonly id: string; readonly tint: number }[];
  readonly weather: BiomeWeatherLook;
}

export const DEFAULT_BIOME_ID = 'tundra';

const WHITE = 0xffffff;

export const BIOMES: readonly BiomeDef[] = [
  {
    id: DEFAULT_BIOME_ID,
    groundTint: WHITE,
    snowTints: [WHITE, WHITE, WHITE, WHITE],
    terrainVariants: [{ id: 'snowfield', tint: WHITE }],
    weather: { overlayTint: null, windFactor: 1, liftFactor: 1, snowfallFactor: 1 },
  },
  {
    // Frozen coast: grey-teal shingle under blue sea ice, salt-crusted drifts and a sideways sea wind.
    id: 'frozen-coast',
    groundTint: 0xa9c9cf,
    snowTints: [0xd4eef2, 0xe8f6fa, 0xdcebf4, 0xcfe0ee],
    terrainVariants: [
      { id: 'sea-ice', tint: 0xe6f7ff },
      { id: 'shingle', tint: 0xf2efe6 },
      { id: 'salt-drift', tint: WHITE },
    ],
    weather: { overlayTint: 0x9fc4d2, windFactor: 1.8, liftFactor: -0.4, snowfallFactor: 0.7 },
  },
];

export function getBiome(id: string | undefined): BiomeDef {
  return BIOMES.find((b) => b.id === id) ?? (BIOMES[0] as BiomeDef);
}

export function biomeForLevel(level: Pick<LevelData, 'biome'> | null | undefined): BiomeDef {
  return getBiome(level?.biome);
}

/** Fixed per-tile variant (no randomness, stable across runs and restarts). */
export function terrainVariantIndex(biome: BiomeDef, tileIndex: number): number {
  const n = biome.terrainVariants.length;
  if (n <= 1) return 0;
  const h = Math.imul(tileIndex ^ 0x5bd1, 0x27d4eb2d) >>> 0;
  return (h >>> 7) % n;
}

/** Multiply two 0xRRGGBB colours channel by channel. */
export function mulTint(a: number, b: number): number {
  const ch = (s: number): number => Math.round((((a >> s) & 0xff) * ((b >> s) & 0xff)) / 255);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** Snow sprite tint for a tile at `depth` in `biome` (the default biome returns plain white). */
export function biomeSnowTint(biome: BiomeDef, tileIndex: number, depth: number): number {
  const base = biome.snowTints[Math.max(0, Math.min(3, depth))] ?? WHITE;
  const variant = biome.terrainVariants[terrainVariantIndex(biome, tileIndex)]?.tint ?? WHITE;
  return mulTint(base, variant);
}
