// OWNER: hud-ui-leveldata
// HUD regions in the logical 390x844 portrait frame (docs/visual-direction.md "HUD layout").
export const HUD_FRAME = { width: 390, height: 844 } as const;

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export const PALETTE = {
  panel: 'rgba(29, 49, 66, 0.8)', // #1D3142 @ 80%
  text: '#FFFFFF',
  warm: '#FFD27A',
  warmStrong: '#FFB347',
  fire: '#FF7A2E',
  wood: '#B7773C',
  success: '#8EF0C0',
  cold: '#3FB7B0',
  danger: '#FF5A4E',
  snowShadow: '#C9D6EE',
} as const;

export const RESOURCE_COLORS = {
  wood: '#B7773C',
  coal: '#3A3F47',
  food: '#E8A04A',
  scrap: '#8FA3B5',
} as const;

/** Single-letter glyphs so resources never rely on colour alone. */
export const RESOURCE_GLYPHS = { wood: 'W', coal: 'C', food: 'F', scrap: 'S' } as const;

export interface HudLayout {
  readonly objective: Rect;
  readonly forecast: Rect;
  readonly counters: Rect;
  readonly capacity: Rect;
  readonly contextAction: Rect;
  readonly pause: Rect;
  readonly condition: Rect;
  /** Warmth bar, in the same row as the condition pill it replaces on levels with the constant cold. */
  readonly warmth: Rect;
  /** P1 sled chip, centred above the condition pill; clear of the workers toggle and action button. */
  readonly sled: Rect;
  /** P2 portable heater chip, stacked directly above the sled chip (never overlaps it). */
  readonly heater: Rect;
  /** P2 hazard warning chip, above the heater chip and below the player-safe region. */
  readonly hazard: Rect;
  /** Centre region kept free of HUD so the player stays visible. */
  readonly playerSafe: Rect;
}

export function computeLayout(opts: { forecastVisible: boolean; objectiveHasProgress: boolean; fuelHint?: boolean; counterRows?: number }): HudLayout {
  // Usability fix: the low-fuel refuel hint wraps to a second line, so the counters panel grows and pause moves down.
  const hint = opts.fuelHint === true;
  // Many different supplies wrap onto more rows; the panel and the pause button make room for them.
  const extra = Math.max(0, (opts.counterRows ?? 1) - 1) * 26;
  const objectiveW = opts.forecastVisible ? 130 : 170;
  const objectiveH = opts.objectiveHasProgress ? 56 : 40;
  return {
    objective: { x: 12, y: 24, w: objectiveW, h: objectiveH },
    forecast: { x: 150, y: 24, w: 90, h: 32 },
    counters: { x: 250, y: 24, w: 128, h: (hint ? 76 : 56) + extra },
    // Visual spec gives capacity 95..295 and action 286..378, which overlap by 9 px; narrowed
    // both (still centred, tap target >= 44) so regions never collide.
    capacity: { x: 100, y: 788, w: 190, h: 24 },
    contextAction: { x: 294, y: 728, w: 84, h: 84 },
    pause: { x: 334, y: (hint ? 108 : 88) + extra, w: 44, h: 44 },
    condition: { x: 145, y: 752, w: 100, h: 28 },
    warmth: { x: 100, y: 752, w: 190, h: 30 },
    sled: { x: 100, y: 704, w: 190, h: 44 },
    heater: { x: 100, y: 652, w: 190, h: 44 },
    hazard: { x: 100, y: 596, w: 190, h: 48 },
    playerSafe: { x: 95, y: 272, w: 200, h: 300 },
  };
}

export function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** CSS percentage box so the HUD scales with the game parent. */
export function rectToCss(r: Rect): Record<string, string> {
  const pct = (v: number, of: number): string => `${((v / of) * 100).toFixed(4)}%`;
  return {
    left: pct(r.x, HUD_FRAME.width),
    top: pct(r.y, HUD_FRAME.height),
    width: pct(r.w, HUD_FRAME.width),
    height: pct(r.h, HUD_FRAME.height),
  };
}
