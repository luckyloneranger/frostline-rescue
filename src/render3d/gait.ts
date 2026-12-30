// How people walk: feet are planted in the world and stay there while the body passes over them, then
// swing to the next spot. The stride is paced by the distance covered, never by a clock, so feet hold
// the ground at any speed. Pure maths without three.js, so it is unit tested.
import { clamp01, ease } from './kit';

/** Hip height, thigh length, and knee to the middle of the sole (down and forward), all in figure units. */
export const HIP = 0.42;
export const KNEE = 0.19;
const SOLE_Y = 0.225;
const SOLE_Z = 0.04;
const SHIN = Math.hypot(SOLE_Y, SOLE_Z);
const SHIN_LEAN = Math.atan2(SOLE_Z, SOLE_Y);
/** Half a boot: a tilted boot rolls over its toe or heel instead of sinking in. */
const BOOT = 0.12;
const HIP_X = 0.098;
/** Seconds for a small step on the spot, and how far (figure units) a foot may be off before it takes one. */
const SHUFFLE = 0.17;
const OFF = 0.12;
/** A planted foot this far (figure units) from under the body has to let go. */
const REACH = 0.5;

export const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** A damped spring: lags behind its target, overshoots a little and settles. */
export class Spring {
  x = 0;
  v = 0;
  constructor(private readonly stiff: number, private readonly damp: number) {}
  step(target: number, dt: number): number {
    // Long frames are cut up, so a slow phone never makes it explode.
    const n = Math.max(1, Math.ceil(dt / 0.02));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += ((target - this.x) * this.stiff - this.v * this.damp) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
  reset(): void {
    this.x = this.v = 0;
  }
}

/** Ground covered in one full cycle (two steps), in tiles: longer strides when faster, about 4 steps a second flat out. */
export const strideLength = (speed: number): number => 0.6 + 0.34 * speed;
/** Share of the cycle a foot is on the ground. Under half, there is a moment of flight. */
export const dutyFactor = (speed: number): number => Math.min(0.66, Math.max(0.42, 0.68 - 0.08 * speed));

export interface Foot {
  /** Middle of the sole relative to the figure, in figure units, turned with it. */
  x: number;
  y: number;
  z: number;
  planted: boolean;
  /** Where it is in the world (tiles). */
  wx: number;
  wz: number;
  /** Swing: progress, where it left the ground, and where it is heading. */
  t: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  high: number;
}

const foot = (): Foot => ({ x: 0, y: 0, z: 0, planted: true, wx: 0, wz: 0, t: 0, ax: 0, az: 0, bx: 0, bz: 0, high: 0 });

export class Gait {
  /** Left (x < 0) and right. */
  readonly feet: readonly [Foot, Foot] = [foot(), foot()];
  phase = 0;
  /** Smoothed speed of the body over the ground (tiles/s), and its change along and across the way it faces. */
  speed = 0;
  surge = 0;
  swerve = 0;
  /** 1 while travelling, 0 at rest, blended. */
  go = 0;
  /** -1..1: how far the left foot is ahead of the right. Arms swing against it. */
  scissor = 0;
  /** Bounce of the hips: 1 at the lowest point, over the planted foot. */
  weight = 0;
  private x = 0;
  private z = 0;
  private vx = 0;
  private vz = 0;
  private lagX = 0;
  private lagZ = 0;
  private moving = false;
  private started = false;
  private lead = 0;

  /** Stand still here, both feet under the body. */
  place(x: number, z: number, yaw: number, scale: number): void {
    this.x = x;
    this.z = z;
    this.vx = this.vz = this.lagX = this.lagZ = this.speed = this.surge = this.swerve = this.go = 0;
    this.moving = false;
    this.started = true;
    for (const i of [0, 1] as const) {
      const f = this.feet[i];
      f.wx = x + Math.cos(yaw) * (i ? 1 : -1) * HIP_X * scale;
      f.wz = z - Math.sin(yaw) * (i ? 1 : -1) * HIP_X * scale;
      f.planted = true;
      f.y = 0;
    }
    this.toLocal(yaw, scale);
  }

  /** Lift one foot and put it down again on the spot (stamping when cold). */
  stamp(): void {
    if (this.moving || !this.feet[0].planted || !this.feet[1].planted) return;
    this.lead = 1 - this.lead;
    this.lift(this.feet[this.lead as 0 | 1], 0.15);
  }

  /** `effort` 0..1: wading through snow lifts the feet higher. */
  update(dt: number, x: number, z: number, yaw: number, scale: number, effort: number): void {
    if (!this.started || Math.hypot(x - this.x, z - this.z) > 1.2) this.place(x, z, yaw, scale);
    if (dt > 0) this.advance(dt, x, z, yaw, scale, effort);
    this.toLocal(yaw, scale);
  }

  private advance(dt: number, x: number, z: number, yaw: number, scale: number, effort: number): void {
    const dx = x - this.x;
    const dz = z - this.z;
    this.x = x;
    this.z = z;
    this.vx = ease(this.vx, dx / dt, 30, dt);
    this.vz = ease(this.vz, dz / dt, 30, dt);
    this.lagX = ease(this.lagX, this.vx, 8, dt);
    this.lagZ = ease(this.lagZ, this.vz, 8, dt);
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    this.surge = (this.vx - this.lagX) * sin + (this.vz - this.lagZ) * cos;
    this.swerve = (this.vx - this.lagX) * cos - (this.vz - this.lagZ) * sin;
    const v = (this.speed = Math.hypot(this.vx, this.vz));
    const was = this.moving;
    this.moving = v > (was ? 0.35 : 0.5);
    this.go = ease(this.go, this.moving ? 1 : 0, 12, dt);
    const size = 0.5 + scale / 2.3;
    const cycle = strideLength(v) * size;
    const duty = dutyFactor(v);
    const hx = v > 1e-3 ? this.vx / v : sin;
    const hz = v > 1e-3 ? this.vz / v : cos;
    if (this.moving && !was) {
      // Set off with the foot that is behind, straight away.
      const behind = (f: Foot): number => (f.wx - x) * hx + (f.wz - z) * hz;
      const first = behind(this.feet[0]) < behind(this.feet[1]) - 0.02 ? 0 : behind(this.feet[1]) < behind(this.feet[0]) - 0.02 ? 1 : 1 - this.lead;
      this.lead = first;
      this.phase = first === 0 ? duty : duty + 0.5;
    }
    const gone = Math.hypot(dx, dz) / cycle;
    if (this.moving) this.phase = (this.phase + gone) % 1;
    for (const i of [0, 1] as const) {
      const f = this.feet[i];
      const other = this.feet[1 - i as 0 | 1];
      const side = (i ? 1 : -1) * scale * (HIP_X - 0.018 * this.go);
      const at = (this.phase + i * 0.5) % 1;
      // The neutral spot, under the hip.
      const nx = x + cos * side;
      const nz = z - sin * side;
      const off = Math.hypot(f.wx - nx, f.wz - nz);
      if (f.planted) {
        const due = this.moving ? at >= duty && at < duty + (1 - duty) * 0.6 : off > OFF * scale && (other.planted || other.t > 0.55);
        if (!due && off <= REACH * scale) continue;
        this.lift(f, this.moving ? Math.min(0.26, 0.07 + 0.052 * v) + effort * 0.05 : 0.09 + Math.min(0.07, off * 0.2));
        if (this.moving && due) f.t = (at - duty) / (1 - duty);
      }
      f.t = Math.min(1, f.t + (this.moving ? Math.max(gone / (1 - duty), dt * 1.5) : dt / SHUFFLE));
      // Ahead of the body by what is left of the swing plus half of the time it will stand. Coming to
      // a stop it lands a touch ahead, to brake on.
      const ahead = this.moving ? (1 - f.t) * (1 - duty) * cycle + (duty * cycle) / 2 : Math.min(0.09, v * 0.09);
      const bx = nx + hx * ahead;
      const bz = nz + hz * ahead;
      if (f.t > 0.3 && Math.hypot(bx - f.bx, bz - f.bz) > 0.3) {
        // Turned round in mid-step: swing over from where it is now.
        f.ax = f.wx;
        f.az = f.wz;
        f.t = 0.3;
      }
      f.bx = bx;
      f.bz = bz;
      const k = f.t * f.t * (3 - 2 * f.t);
      f.wx = f.ax + (bx - f.ax) * k;
      f.wz = f.az + (bz - f.az) * k;
      f.y = f.high * Math.sin(Math.PI * Math.pow(f.t, 0.8));
      if (f.t >= 1) {
        f.planted = true;
        f.y = 0;
      }
    }
    this.weight = Math.cos(4 * Math.PI * (this.phase - duty / 2)) * this.go;
  }

  private lift(f: Foot, high: number): void {
    f.planted = false;
    f.t = 0;
    f.ax = f.bx = f.wx;
    f.az = f.bz = f.wz;
    f.high = high;
  }

  private toLocal(yaw: number, scale: number): void {
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    for (const f of this.feet) {
      const dx = (f.wx - this.x) / scale;
      const dz = (f.wz - this.z) / scale;
      f.x = dx * cos - dz * sin;
      f.z = dx * sin + dz * cos;
    }
    this.scissor = Math.max(-1, Math.min(1, (this.feet[0].z - this.feet[1].z) / 0.55));
  }
}

export interface LegPose {
  /** Hip joint: how far it slides under the coat to follow the foot. */
  hipZ: number;
  side: number;
  thigh: number;
  knee: number;
}

/**
 * Bend a leg so the sole reaches the foot. `hipX`/`hipY`/`push` place the joint; `flat` 0..1
 * shifts it (hidden by the coat) so the boot stands level. Angles are for thigh and shin groups. */
export function solveLeg(f: Pick<Foot, 'x' | 'y' | 'z'>, hipX: number, hipY: number, push: number, flat: number, out: LegPose): LegPose {
  out.hipZ = push + Math.max(-0.12, Math.min(0.12, (f.z - push) * 0.36));
  if (flat > 0) {
    const rise = hipY - f.y - SOLE_Y;
    const level = f.z - SOLE_Z - Math.sqrt(Math.max(0, KNEE * KNEE - rise * rise));
    out.hipZ += (push + Math.max(-0.14, Math.min(0.14, level - push)) - out.hipZ) * flat;
  }
  const dx = f.x - hipX;
  let raise = 0;
  for (let i = 0; i < 2; i++) {
    const dy = f.y + raise - hipY;
    const y = -Math.hypot(dx, dy);
    const z = f.z - out.hipZ;
    const d = Math.min(KNEE + SHIN - 1e-4, Math.max(0.09, Math.hypot(y, z)));
    const bend = Math.acos(Math.max(-1, Math.min(1, (d * d - KNEE * KNEE - SHIN * SHIN) / (2 * KNEE * SHIN))));
    out.side = Math.atan2(dx, -dy);
    out.knee = bend + SHIN_LEAN;
    out.thigh = Math.atan2(-z, -y) - Math.atan2(SHIN * Math.sin(bend), KNEE + SHIN * Math.cos(bend));
    // A boot that tilts rolls over its toe or heel.
    raise = BOOT * Math.abs(Math.sin(out.thigh + out.knee));
  }
  return out;
}

/** Speed 0..1 of the lean and bounce that belong to running rather than walking. */
export const runShare = (speed: number): number => clamp01((speed - 0.8) / 1.8);
