// OWNER: cosmetics (P2-7). Texture list the scene preloads, and the decoration placement.
import { COSMETIC_CATALOGUE } from './catalogue';

export const COSMETIC_TEXTURES: readonly { readonly key: string; readonly url: string }[] = COSMETIC_CATALOGUE.map((i) => ({ key: i.texture, url: i.url }));
/** Camp decoration offset from the camp position, in tiles (presentation only). */
export const CAMP_DECO_OFFSET = { x: -2.2, y: 1.6 } as const;
