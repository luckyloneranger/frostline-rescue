// OWNER: phaser-render-input
// Movement-vector helpers shared by keyboard, joystick and pointer adapters.
// Pure: no DOM, no Phaser, no clock.

export interface MoveVector {
  readonly x: number;
  readonly y: number;
}

export const ZERO_VECTOR: MoveVector = { x: 0, y: 0 };

/** Grid the emitted vector is snapped to, so tiny jitter does not flood the sim queue. */
export const VECTOR_QUANTUM = 1000;

const snap = (n: number): number => {
  const v = Math.round(n * VECTOR_QUANTUM) / VECTOR_QUANTUM;
  return Object.is(v, -0) ? 0 : v;
};

/**
 * Clamp a raw vector to magnitude <= 1, snap it to a 0.001 grid and guarantee the result still
 * satisfies the MOVE contract (|x|,|y| <= 1 and hypot <= 1) after rounding.
 */
export function normalizeMove(x: number, y: number): MoveVector {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return ZERO_VECTOR;
  const len = Math.hypot(x, y);
  let nx = x;
  let ny = y;
  if (len > 1) {
    nx = x / len;
    ny = y / len;
  }
  let sx = snap(nx);
  let sy = snap(ny);
  // Rounding can push the length a hair above 1; shrink toward zero until it fits.
  while (Math.hypot(sx, sy) > 1) {
    sx = snap(sx - Math.sign(sx) / VECTOR_QUANTUM);
    sy = snap(sy - Math.sign(sy) / VECTOR_QUANTUM);
  }
  return { x: sx, y: sy };
}

export const isZero = (v: MoveVector): boolean => v.x === 0 && v.y === 0;

export const sameVector = (a: MoveVector, b: MoveVector): boolean => a.x === b.x && a.y === b.y;
