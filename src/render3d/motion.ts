// Smooth motion helpers for the 3D view: blending between simulation steps, and choosing a quality
// level the device can draw at full speed. Pure, so both are unit tested.

interface Ticked { readonly tick: number }

/** The last two simulation steps. Frames often run several steps, so every step must pass through here. */
export class StepBlend<T extends Ticked> {
  prev: T | null = null;
  curr: T | null = null;

  /** Returns true when the run jumped (first step, restart, restored checkpoint) and must not be blended. */
  push(s: T): boolean {
    const was = this.curr;
    if (s === was) return false;
    this.curr = s;
    if (was === null || s.tick < was.tick || s.tick > was.tick + 40) {
      this.prev = null;
      return true;
    }
    if (s.tick !== was.tick) this.prev = was;
    return false;
  }

  /** Position between the two steps. Jumps of more than two tiles are not blended. */
  at(a: number | undefined, b: number, alpha: number): number {
    if (a === undefined || Math.abs(b - a) > 2) return b;
    return a + (b - a) * Math.min(1, Math.max(0, alpha));
  }
}

/** Frames per decision, and frames ignored after a change. */
const WINDOW = 45;
const SETTLE = 12;
/** A struggling device should not have to wait 45 long frames: this much time (ms) is enough to judge. */
const PATIENCE = 1500;
const FEWEST = 6;
/** Median frame times (ms) above which the first two, and the last two, steps are taken. */
const TARGET = 19;
const ROUGH = 26;
export const LOWEST_QUALITY = 4;

/**
 * Picks the quality level from frame times: 0 is full quality. It steps down while frames are slow.
 * When two steps bring no gain, something else sets the pace (such as a phone's battery saver capping
 * the screen at 30 frames a second), so full quality comes back and stays.
 */
export class QualityPicker {
  level: number;
  private readonly start: number;
  private times: number[] = [];
  private skip = SETTLE;
  private spent = 0;
  private first = 0;
  private locked = false;

  constructor(start = 0) {
    this.level = this.start = start;
  }

  /** Feed one frame time. Returns true when `level` changed. */
  frame(ms: number): boolean {
    if (this.locked || this.level >= LOWEST_QUALITY) return false;
    if (this.skip > 0) {
      this.skip -= Math.max(1, Math.floor(ms / 50));
      return false;
    }
    this.times.push(ms);
    this.spent += ms;
    if (this.times.length < WINDOW && (this.times.length < FEWEST || this.spent < PATIENCE)) return false;
    const mid = this.times.sort((a, b) => a - b)[this.times.length >> 1]!;
    this.times = [];
    this.spent = 0;
    if (this.first > 0 && this.level - this.start === 2 && mid > this.first * 0.92) {
      this.locked = true;
      if (mid > 45) return this.set(LOWEST_QUALITY); // far too slow for a frame cap: draw as little as possible
      return this.set(this.start);
    }
    if (mid <= (this.level < 2 ? TARGET : ROUGH)) return false;
    if (this.level === this.start) this.first = mid;
    return this.set(this.level + 1);
  }

  private set(level: number): boolean {
    this.level = level;
    this.skip = SETTLE;
    return true;
  }
}
