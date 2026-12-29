// OWNER: phaser-render-input
// World label layout (P2 stage B): keep a world label (pad cost, LOCKED, BUILD, survivor label)
// fully inside the visible camera view so it is never clipped at the screen edge on a phone.
// Pure presentation math in world px; no simulation state is read or written.

export interface LabelView {
  /** Top-left of the visible view in world px. */
  readonly scrollX: number;
  readonly scrollY: number;
  /** Visible world size (screen size / zoom). */
  readonly width: number;
  readonly height: number;
}

/** Screen-px gap kept between a label and the view edge. */
export const LABEL_EDGE_MARGIN_PX = 6;

/**
 * Clamp a label anchored at its bottom centre (Phaser origin 0.5, 1) so its box
 * [x - w/2, x + w/2] x [y - h, y] lies inside the view inset by `margin` (world px).
 * A label wider or taller than the inset view is centred on that axis instead.
 * A label whose box does not touch the view at all (its entity is well off screen) is left
 * where it is, so distant pads are never pinned to the screen edge; a partly visible one is
 * pulled fully inside, so no label is ever drawn cut off.
 */
export function clampLabelAnchor(
  x: number,
  y: number,
  w: number,
  h: number,
  view: LabelView,
  margin = 0,
): { x: number; y: number } {
  const offScreen = x + w / 2 <= view.scrollX || x - w / 2 >= view.scrollX + view.width || y <= view.scrollY || y - h >= view.scrollY + view.height;
  if (offScreen) return { x, y };
  const clampAxis = (v: number, lo: number, hi: number): number => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  const left = view.scrollX + margin;
  const right = view.scrollX + view.width - margin;
  const top = view.scrollY + margin;
  const bottom = view.scrollY + view.height - margin;
  return {
    x: clampAxis(x, left + w / 2, right - w / 2),
    y: clampAxis(y, top + h, bottom),
  };
}
