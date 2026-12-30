// How big a rope loop feels. Sound and picture read the same scale, so they always agree.
export type RipSize = 'small' | 'big' | 'huge';

export const BIG_RIP_TILES = 10;
export const HUGE_RIP_TILES = 24;

export function ripSize(tiles: number): RipSize {
  return tiles >= HUGE_RIP_TILES ? 'huge' : tiles >= BIG_RIP_TILES ? 'big' : 'small';
}
