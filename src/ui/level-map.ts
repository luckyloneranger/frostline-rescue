// The trek map behind Level select: where each level stands, in map tiles. Two drawings of the same
// journey, one tall (phones) and one wide (tablets on their side, desktops). The pictures in
// src/ui/level-art/ are rendered from these numbers with the game's own 3D models by
// `node tools/art/level-map/render.mjs`; run it again after moving a stop or adding a level.
export interface TrekMap {
  readonly id: 'tall' | 'wide';
  /** Tiles across, and tiles from the back edge to the front edge. */
  readonly width: number;
  readonly depth: number;
  /** One [x, z] per level, in play order. */
  readonly stops: readonly (readonly [x: number, z: number])[];
}

/** The map is seen from this far above the horizon (radians), like the game. */
export const MAP_PITCH = 0.94;

export const TREK_MAPS: readonly TrekMap[] = [
  {
    id: 'tall',
    width: 12,
    depth: 58,
    stops: [[6, 53.4], [2.9, 49.6], [6.6, 46], [9.2, 42.2], [5.6, 38.8], [2.6, 35], [6, 31.2], [9.2, 27.4], [6, 23.8], [2.7, 20.2], [6.2, 16.6], [9.2, 12.8], [5.6, 9.4], [6.2, 4.9]],
  },
  {
    id: 'wide',
    width: 32,
    depth: 34,
    stops: [[4.5, 28.6], [11.5, 30], [18.6, 28.4], [25.8, 29.6], [27.6, 22.2], [20.4, 21], [13, 22], [5.4, 20.2], [5.8, 12.9], [13.2, 13.8], [20.2, 12.4], [27.2, 13], [23.6, 5.8], [14.6, 5.4]],
  },
];

/** Height of the drawn map for a width of 1. */
export const mapAspect = (m: TrekMap): number => (m.depth * Math.sin(MAP_PITCH)) / m.width;

/** The walked line through the stops, as cubic curves that pass through every one (Catmull-Rom). */
export function trail(stops: TrekMap['stops']): readonly (readonly [number, number, number, number, number, number, number, number])[] {
  const at = (i: number): readonly [number, number] => stops[Math.min(stops.length - 1, Math.max(0, i))]!;
  return stops.slice(1).map((_, i) => {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const k = 1 / 5;
    return [b[0], b[1], b[0] + (c[0] - a[0]) * k, b[1] + (c[1] - a[1]) * k, c[0] - (d[0] - b[0]) * k, c[1] - (d[1] - b[1]) * k, c[0], c[1]] as const;
  });
}
