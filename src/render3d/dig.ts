// The shovel stroke, and its timing. The simulation breaks snow layer by layer on its own schedule;
// this follows the same sums ahead of time, so the blade can come down exactly when the snow gives way.
import type { LevelData, SimSnapshot } from '../contracts';
import { DEFAULT_BALANCE } from '../content/balance';
import { clearMilliPerStep, isSolidTile, MILLI, tilesInClearArc } from '../sim/systems/terrain';
import { clamp01 } from './kit';

const TICK = 0.05;
/** Fewest simulation steps between two strikes: a stroke needs half a second to read. */
const REST = 10;
/** Fastest full stroke (seconds). */
const QUICK = 0.36;
/** Where the stroke waits, blade raised, while no snow is about to break. */
const COCKED = 0.8;

export interface NextBreak {
  readonly tile: number;
  /** Simulation step at which the layer goes. */
  readonly tick: number;
}

/** Foresees when each layer of snow in front of the shovel will break. */
export class DigRhythm {
  private readonly done: Int32Array;
  private last = -1;
  private readonly at = { x: 0, y: 0 };

  constructor(private readonly level: LevelData) {
    this.done = new Int32Array(level.width * level.height);
  }

  /** Follow one simulation step. */
  step(s: SimSnapshot): void {
    if (s.tick < this.last || s.tick > this.last + 40) this.done.fill(0);
    if (s.tick === this.last) return;
    this.last = s.tick;
    if (s.player.collapsed) return;
    const { power, layer } = this.rates(s);
    for (const i of tilesInClearArc(this.level, DEFAULT_BALANCE, s.player.position, s.player.facing)) {
      let had = (this.done[i] ?? 0) + power;
      while (had >= layer) had -= layer;
      this.done[i] = (s.snow[i] ?? 0) > 0 ? had : 0;
    }
    // Any drift from the real sums (a restored checkpoint) is put right by the next break.
    for (const e of s.events) if (e.type === 'SnowDepthReduced') this.done[e.y * s.width + e.x] = 0;
  }

  /** The break to aim for: the first one at least `wait` steps away, sooner if it lies straight ahead. */
  next(s: SimSnapshot, vx: number, vz: number, wait: number): NextBreak | null {
    if (s.player.collapsed) return null;
    const { power, layer } = this.rates(s);
    const p = s.player.position;
    const f = s.player.facing;
    let best: NextBreak | null = null;
    let cost = Infinity;
    for (const i of tilesInClearArc(this.level, DEFAULT_BALANCE, p, f)) {
      const depth = isSolidTile(this.level, i % s.width, Math.floor(i / s.width)) ? 0 : (s.snow[i] ?? 0);
      const x = (i % s.width) + 0.5;
      const z = Math.floor(i / s.width) + 0.5;
      for (let d = 0; d < depth; d++) {
        const n = Math.ceil(((d + 1) * layer - (this.done[i] ?? 0)) / power);
        if (n < wait) continue;
        // Not worth it when the hero will have walked past by then.
        this.at.x = p.x + vx * n * TICK;
        this.at.y = p.y + vz * n * TICK;
        const ahead = (x - this.at.x) * f.x + (z - this.at.y) * f.y;
        if ((ahead > 0 ? n : n + 5) < cost && tilesInClearArc(this.level, DEFAULT_BALANCE, this.at, f).includes(i)) {
          best = { tile: i, tick: s.tick + n };
          cost = ahead > 0 ? n : n + 5;
        }
        break;
      }
    }
    return best;
  }

  private rates(s: SimSnapshot): { readonly power: number; readonly layer: number } {
    return {
      power: Math.max(1, clearMilliPerStep(DEFAULT_BALANCE, s.player.shovelLevel, TICK)),
      layer: Math.max(1, Math.round(DEFAULT_BALANCE.player.snowPointsPerLayer * MILLI)),
    };
  }
}

/** Runs the stroke 0..1 (0 = the blade strikes) faster or slower, so the next strike meets the next break. */
export class DigStroke {
  u = COCKED;
  target: NextBreak | null = null;
  /** Seconds since the last strike. */
  since = 9;

  constructor(private readonly rhythm: DigRhythm) {}

  /** Pick or confirm the break to aim for. Call once per simulation step, after `rhythm.step`. */
  aim(s: SimSnapshot, vx: number, vz: number): void {
    const t = this.target;
    if (t && t.tick <= s.tick) return; // strikes on this frame
    const wait = Math.max(1, Math.min(REST, Math.ceil(REST - this.since / TICK)), Math.ceil(((1 - this.u) * QUICK) / TICK));
    // Keep going for the same layer unless the hero is leaving it behind.
    if (t && (s.snow[t.tile] ?? 0) > 0 && this.rhythm.next(s, vx, vz, Math.max(1, t.tick - s.tick))?.tick === t.tick) return;
    this.target = this.rhythm.next(s, vx, vz, wait);
  }

  /** Advance one frame. `now` is the drawn moment in simulation steps. Returns true when the blade strikes. */
  update(dt: number, tick: number, now: number): boolean {
    this.since += dt;
    if (this.target && tick >= this.target.tick) {
      this.target = null;
      this.u = 0;
      this.since = 0;
      return true;
    }
    const goal = this.target ? 0.995 : COCKED;
    const left = this.target ? Math.max(dt, (this.target.tick - now) * TICK) : 0.4;
    if (this.u < goal) this.u = Math.min(goal, this.u + (goal - this.u) * Math.min(1, dt / left));
    return false;
  }
}

/** One moment of the stroke. Front hand and angles are relative to the figure, not to its leaning body. */
export interface StrokePose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  lean: number;
  twist: number;
  drop: number;
  push: number;
  load: number;
}
const CHANNELS = ['x', 'y', 'z', 'yaw', 'pitch', 'roll', 'lean', 'twist', 'drop', 'push', 'load'] as const;
export const strokePose = (): StrokePose => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, lean: 0, twist: 0, drop: 0, push: 0, load: 0 });

/**
 * Driven in at the front left and raised high, because the camera looks down over the hero's back.
 * Key moments: [when, front hand x y z, yaw, pitch down, roll, body lean, twist, crouch, push forward, snow on the blade].
 */
const KEYS: readonly (readonly number[])[] = [
  /* strike  */ [0, -0.13, 0.5, 0.36, -0.8, 0.78, 0, 0.52, -0.28, 0.08, 0.08, 0],
  /* hold    */ [0.13, -0.13, 0.45, 0.37, -0.8, 0.7, 0, 0.6, -0.3, 0.1, 0.09, 0.6],
  /* scoop   */ [0.3, -0.14, 0.58, 0.37, -0.85, -0.05, 0, 0.3, -0.34, 0.06, 0.04, 1],
  /* throw   */ [0.46, -0.18, 0.88, 0.26, -1.3, -0.6, -0.5, 0, -0.55, -0.01, 0, 1],
  /* follow  */ [0.58, -0.2, 0.9, 0.18, -1.9, -0.35, -1.4, -0.02, -0.6, 0, -0.01, 0],
  /* cock    */ [0.8, 0.05, 0.9, 0.24, -0.45, -0.85, 0, -0.14, 0.3, -0.02, -0.06, 0],
  /* strike  */ [1, -0.13, 0.5, 0.36, -0.8, 0.78, 0, 0.52, -0.28, 0.08, 0.08, 0],
];
export const THROW_AT = 0.5;

/** The stroke at `u`, flowing through the key moments. The strike comes in at full speed and stops dead. */
export function strokeAt(u: number, out: StrokePose): StrokePose {
  let i = 0;
  while (i < KEYS.length - 2 && u >= KEYS[i + 1]![0]!) i++;
  const a = KEYS[i]!;
  const b = KEYS[i + 1]!;
  const span = b[0]! - a[0]!;
  const t = clamp01((u - a[0]!) / span);
  const before = KEYS[i - 1];
  const after = KEYS[i + 2];
  for (let c = 0; c < CHANNELS.length; c++) {
    const from = a[c + 1]!;
    const to = b[c + 1]!;
    // Turning points come to rest; everything else flows on.
    const m0 = before && (to - from) * (from - before[c + 1]!) > 0 ? ((to - before[c + 1]!) / (b[0]! - before[0]!)) * span : 0;
    const m1 = !after ? (to - from) * 2.2 : (after[c + 1]! - to) * (to - from) > 0 ? ((after[c + 1]! - from) / (after[0]! - a[0]!)) * span : 0;
    const t2 = t * t;
    const t3 = t2 * t;
    out[CHANNELS[c]!] = (2 * t3 - 3 * t2 + 1) * from + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * to + (t3 - t2) * m1;
  }
  out.load = clamp01(out.load);
  return out;
}
