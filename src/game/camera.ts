// OWNER: phaser-render-input
// Responsive follow camera (spec 5.1). Pure math over world pixels; the scene applies the result.
// - The player stays inside the central 40% of the view (hard dead-zone clamp).
// - Recentring uses exponential smoothing, which approaches the target monotonically and so
//   never overshoots, even with rapid direction changes.
// - Reduced camera movement: no recentring drift, only the dead-zone clamp.
import { DESIGN_TILES_ACROSS, MAX_ZOOM, MIN_ZOOM, TILE_PX } from './render-config';

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface CameraState {
  /** Top-left of the view in world px. */
  readonly scrollX: number;
  readonly scrollY: number;
}

export interface CameraOptions {
  /** Fraction of the view (each axis) the player must stay within. */
  readonly deadZoneFraction: number;
  /** Smoothing time constant in ms. */
  readonly smoothingMs: number;
  readonly reducedMotion: boolean;
}

export const DEFAULT_CAMERA: CameraOptions = { deadZoneFraction: 0.4, smoothingMs: 180, reducedMotion: false };

/** Zoom so roughly DESIGN_TILES_ACROSS tiles fit the narrower viewport axis. Pure presentation. */
export function zoomForViewport(width: number, height: number): number {
  const narrow = Math.min(width, height);
  const z = narrow / (DESIGN_TILES_ACROSS * TILE_PX);
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(z * 100) / 100));
}

function clampAxis(scroll: number, viewSize: number, boundsStart: number, boundsSize: number): number {
  if (boundsSize <= viewSize) return boundsStart + (boundsSize - viewSize) / 2; // centre a small world
  return Math.min(boundsStart + boundsSize - viewSize, Math.max(boundsStart, scroll));
}

/** Clamp scroll so `target` lies inside the central dead zone of the view. */
function deadZoneAxis(scroll: number, target: number, viewSize: number, fraction: number): number {
  const half = (viewSize * fraction) / 2;
  const centre = scroll + viewSize / 2;
  if (target < centre - half) return target + half - viewSize / 2;
  if (target > centre + half) return target - half - viewSize / 2;
  return scroll;
}

/** Camera centred on the target, clamped to bounds. Used on first frame and after restore/restart. */
export function snapCamera(targetX: number, targetY: number, viewW: number, viewH: number, bounds: Rect): CameraState {
  return {
    scrollX: clampAxis(targetX - viewW / 2, viewW, bounds.x, bounds.width),
    scrollY: clampAxis(targetY - viewH / 2, viewH, bounds.y, bounds.height),
  };
}

/**
 * Advance the camera one rendered frame toward the target (world px). viewW/viewH are the
 * visible world size (screen size / zoom). Deterministic for identical inputs.
 */
export function stepCamera(
  cam: CameraState,
  targetX: number,
  targetY: number,
  viewW: number,
  viewH: number,
  bounds: Rect,
  dtMs: number,
  opts: CameraOptions = DEFAULT_CAMERA,
): CameraState {
  let sx = cam.scrollX;
  let sy = cam.scrollY;
  if (!opts.reducedMotion && dtMs > 0 && opts.smoothingMs > 0) {
    const k = 1 - Math.exp(-dtMs / opts.smoothingMs); // in (0,1): never overshoots
    sx += (targetX - viewW / 2 - sx) * k;
    sy += (targetY - viewH / 2 - sy) * k;
  }
  sx = deadZoneAxis(sx, targetX, viewW, opts.deadZoneFraction);
  sy = deadZoneAxis(sy, targetY, viewH, opts.deadZoneFraction);
  return { scrollX: clampAxis(sx, viewW, bounds.x, bounds.width), scrollY: clampAxis(sy, viewH, bounds.y, bounds.height) };
}

/** World-pixel camera bounds from LevelData/cameraBounds (tile units). */
export function boundsToPx(b: Rect): Rect {
  return { x: b.x * TILE_PX, y: b.y * TILE_PX, width: b.width * TILE_PX, height: b.height * TILE_PX };
}
