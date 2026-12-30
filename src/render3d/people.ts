// How the people you rescue behave between simulation steps: stuck in the snow, scrambling out, being
// warmed, saying thanks, keeping up, greeting each other. Pure (no three.js), so it is unit tested.
// The simulation decides where people are and what state they are in; this only decides how that looks.
import type { SurvivorStatus } from '../contracts';

/** The snow line on a buried person, measured up their body: over the chest, under the shoulders. */
export const CHEST = 0.62;
/** Someone walking through deep snow keeps at least this much under it. */
const WADE = 0.58;
/** People stand at least this far apart, and this far from the hero (tiles). */
const ELBOW_ROOM = 0.64;
const HERO_ROOM = 0.78;
/** While being warmed they stand this far to the side of the hero as seen by the camera, never behind. */
const BESIDE = 0.95;
/** ... and no further than this up or down the view. */
const ABREAST = 0.55;
/** Shares of that step to try in turn; -1 is the hero's other side. */
const STEPS = [1, 0.8, 0.6, 0.45, -1, 0.25] as const;
/** How far a person may lag behind their real place while they say thanks. */
const LAG = 1.1;
const TOP_SPEED = 7;
const STROLL = 3.4;

/** Poses that need nothing but a clock (seconds) and an amount 0..1. */
export type PeoplePose = 'buried' | 'scramble' | 'hug' | 'offer' | 'thanks' | 'greet' | 'huzzah';
export type Beat = 'greet' | 'cheer' | 'thanks' | 'scramble';
/** Moments the view dresses with snow puffs or a bubble. */
export type Cue = 'emerge' | 'slip' | 'land' | 'shake' | 'thanks';

const SECONDS: Readonly<Record<Beat, number>> = { greet: 1.3, cheer: 1.25, thanks: 1.15, scramble: 1.3 };
/** A beat is only replaced by one that matters at least as much. */
const RANK: Readonly<Record<Beat, number>> = { greet: 0, cheer: 0, thanks: 1, scramble: 2 };
const LAND = 0.5;
const SHAKE = 0.78;
const HOLD = 0.6;

const c01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const smooth = (a: number, b: number, v: number): number => {
  const k = c01((v - a) / (b - a));
  return k * k * (3 - 2 * k);
};
const toward = (cur: number, to: number, rate: number, dt: number): number => cur + (to - cur) * (1 - Math.exp(-rate * dt));
export const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** One heave against the snow: a slow push up, a quick slip back below the start, a rest. -0.4..1. */
export function heave(t: number): number {
  const u = (((t / 2.3) % 1) + 1) % 1;
  if (u < 0.56) return smooth(0, 0.56, u);
  if (u < 0.7) return mix(1, -0.4, smooth(0.56, 0.7, u));
  return mix(-0.4, 0, smooth(0.7, 1, u));
}

/** Height of the feet so the snow crosses the chest whatever the depth. Below ground in shallow snow. */
export const buriedFeet = (snowTop: number): number => snowTop - CHEST;

/** Where to turn: at the hero, but never so far round that the face is lost to the camera (`front`). */
export function turnToward(dx: number, dz: number, front: number, most: number): number {
  const off = wrap(Math.atan2(dx, dz) - front);
  return front + Math.max(-most, Math.min(most, off));
}

/** Step across the view (tiles) that brings someone out from behind, or in front of, the hero. `side` is where they are now. */
export const stepAside = (side: number): number => (Math.abs(side) >= BESIDE ? 0 : (side < 0 ? -BESIDE : BESIDE) - side);

/** A free place to warm up by the fire near the side they came from, but not behind the furnace (`front` faces the camera). */
export function fireSpot(cx: number, cz: number, x: number, z: number, front: number, taken: readonly { readonly x: number; readonly z: number }[], out: { x: number; z: number }): { x: number; z: number } {
  const base = Math.atan2(x - cx, z - cz);
  for (let i = 0; i < 21; i++) {
    const a = base + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.3;
    if (Math.abs(wrap(a - front)) > 2) continue;
    out.x = cx + Math.sin(a) * 1.5;
    out.z = cz + Math.cos(a) * 1.5;
    if (taken.every((q) => Math.hypot(q.x - out.x, q.z - out.z) > 0.7)) return out;
  }
  out.x = x;
  out.z = z;
  return out;
}

export interface Joints {
  legs: number; kL: number; kR: number; sit: number;
  aLx: number; aRx: number; aLz: number; aRz: number; eL: number; eR: number;
  bodyY: number; lean: number; roll: number; headY: number;
}
const J: Joints = { legs: 0, kL: 0, kR: 0, sit: 0, aLx: 0, aRx: 0, aLz: 0, aRz: 0, eL: 0, eR: 0, bodyY: 0, lean: 0, roll: 0, headY: 0 };
const UP = Math.PI;

/** Joint angles for a pose. Returns one shared object: read it before the next call. */
export function peoplePose(pose: PeoplePose, t: number, k: number): Joints {
  J.legs = J.sit = J.bodyY = J.lean = J.roll = J.headY = 0;
  J.kL = J.kR = 0.08;
  J.aLx = J.aRx = 0;
  J.aLz = -0.16;
  J.aRz = 0.16;
  J.eL = J.eR = -0.3;
  switch (pose) {
    case 'buried': {
      // One arm waves while the other pushes at the snow; with help close, both arms go up. k: how close.
      const push = heave(t);
      const w = Math.sin(t * 7);
      J.aRx = UP - 0.25;
      J.aRz = 0.42 - w * 0.55;
      J.eR = -0.2 - Math.max(0, w) * 0.3;
      J.aLx = mix(-0.7 - push * 0.35, UP - 0.25, k);
      J.aLz = mix(-0.75, -0.42 - w * 0.55, k);
      J.eL = mix(-1.25 + push * 0.8, -0.2, k);
      J.lean = 0.1 - push * 0.16;
      J.roll = Math.sin(t * 3.5) * mix(0.1, 0.16, k);
      J.headY = Math.sin(t * 1.3) * 0.4 * (1 - k);
      break;
    }
    case 'scramble': {
      // Hands on the edge and heave, one knee up and over, stumble forward, shake off the snow.
      const out = smooth(0.1, 0.34, t);
      const trip = smooth(LAND - 0.06, LAND + 0.06, t) * (1 - smooth(0.68, 0.86, t));
      const shed = smooth(SHAKE, SHAKE + 0.1, t);
      J.aLx = J.aRx = mix(mix(-0.5, -1.9, out), -0.25, shed) + trip * 0.7;
      J.aLz = mix(-0.7, -0.75, shed) - trip * 0.55;
      J.aRz = -J.aLz;
      J.eL = J.eR = mix(mix(-1.6, -0.3, out), -0.9, shed);
      const climb = out * (1 - smooth(LAND - 0.1, LAND + 0.08, t));
      J.legs = -climb * 0.75 + trip * 0.7;
      J.kL = 0.1 + climb * 1.5 + trip * 0.25 + shed * 0.2;
      J.kR = 0.1 + climb * 0.7 + trip * 0.7 + shed * 0.2;
      J.lean = 0.12 + climb * 0.35 + trip * 0.42 + shed * 0.08;
      J.roll = trip * 0.18;
      break;
    }
    case 'hug': {
      // Arms wrapped round the body and shaking; as warmth returns (k) the hands come out to meet it.
      const open = smooth(0.35, 0.8, k);
      const cold = 1 - k;
      const jit = Math.sin(t * 44) * cold;
      J.aLx = mix(-0.95, -1.3, open) + jit * 0.08;
      J.aRx = mix(-1.1, -1.3, open) - jit * 0.08;
      J.aLz = mix(0.7, 0.12, open);
      J.aRz = mix(-0.7, -0.12, open);
      J.eL = J.eR = mix(-1.6, -0.5, open);
      J.kL = J.kR = 0.08 + cold * 0.35;
      J.bodyY = -cold * 0.03;
      J.lean = mix(0.24, 0.08, k);
      J.roll = jit * 0.09;
      break;
    }
    case 'offer': {
      // The hero leans in with both palms out.
      const b = Math.sin(t * 3);
      J.aLx = J.aRx = -1.4 + b * 0.06;
      J.aLz = 0.06;
      J.aRz = -0.06;
      J.eL = J.eR = -0.35 - b * 0.08;
      J.legs = 0.16;
      J.kL = 0.22;
      J.lean = 0.2 + b * 0.02;
      break;
    }
    case 'thanks': {
      // Jump for joy, then both hands to the heart with a bow.
      const bow = smooth(HOLD, HOLD + 0.14, t);
      const air = Math.sin(c01(t / 0.52) * Math.PI);
      J.aLx = mix(UP, -0.85, bow);
      J.aRx = mix(UP, -0.95, bow);
      J.aLz = mix(-0.5, 0.6, bow);
      J.aRz = -J.aLz;
      J.eL = J.eR = mix(-0.15, -1.75, bow);
      J.kL = 0.1 + air * 1.1;
      J.kR = 0.1 + air * 0.7;
      J.lean = mix(-0.08, 0.34, bow);
      break;
    }
    case 'greet': {
      const w = Math.sin(t * 13);
      J.aRx = UP - 0.2;
      J.aRz = 0.4 - w * 0.5;
      J.eR = -0.25;
      J.roll = -0.06 + w * 0.03;
      J.bodyY = Math.abs(w) * 0.03;
      break;
    }
    case 'huzzah': {
      // Sitting on the sled with both arms in the air.
      const w = Math.sin(t * 12);
      J.sit = 1.05;
      J.kL = J.kR = 1.15;
      J.aLx = J.aRx = UP;
      J.aLz = -0.4 - w * 0.25;
      J.aRz = 0.4 - w * 0.25;
      J.eL = J.eR = -0.15;
      J.bodyY = Math.abs(w) * 0.05;
      break;
    }
  }
  return J;
}

/** What the view knows about a person this frame. One object is filled again for each person. */
export interface PersonInput {
  dt: number;
  status: SurvivorStatus;
  /** Where the simulation has them. */
  x: number;
  z: number;
  /** Snow surface on their tile, in tiles above the ground. */
  snowTop: number;
  heroX: number;
  heroZ: number;
  /** Hidden people only show once they call for help. */
  shown: boolean;
  frozen: boolean;
  /** Riding the sled: seated by the view, so nothing here moves them. */
  riding: boolean;
  motion: boolean;
  /** Direction that faces the camera (radians). */
  readonly front: number;
  /** Whether a spot is open ground. */
  readonly open: (x: number, z: number) => boolean;
  /** Whether it is open ground with snow no deeper than the waist. */
  readonly shallow: (x: number, z: number) => boolean;
}

export class PersonMotion {
  x = 0;
  z = 0;
  /** Height of the feet, hops and struggling included. */
  y = 0;
  /** The snow line round a buried person, or null when they are free. */
  line: number | null = null;
  /** 0..1 heave of the moment, for the snow that gives way round them. */
  strain = 0;
  /** Speed as drawn, so feet match the ground. */
  speed = 0;
  running = false;
  /** Direction of the last step taken. */
  headX = 0;
  headZ = 1;
  /** 0 far away .. 1 with the hero right here. */
  near = 0;
  clock: number;
  /** Quick turn of the whole body while shaking off snow. */
  twist = 0;
  beat: Beat | null = null;
  t = 0;
  cue: Cue | null = null;
  /** Seconds left of looking up at a passing hero. */
  glance = 0;
  /** Where they warm up by the fire, once the view has picked a place. */
  rest: { x: number; z: number } | null = null;
  private wait = 0;
  private base = 0;
  private from = 0;
  private sideX = 0;
  private sideZ = 0;
  private hopT = 1;
  private skip = 0;
  private was: SurvivorStatus | null = null;
  private wasShown = false;
  private close = false;
  private fresh = true;
  private simX = 0;
  private simZ = 0;

  /** `seed` keeps a group from moving as one. */
  constructor(seed = 0) {
    this.clock = seed * 0.83;
  }

  /** Forget everything: the run jumped, so the next step must not animate from the old state. */
  reset(): void {
    this.fresh = true;
    this.beat = this.rest = this.cue = null;
    this.glance = 0;
  }

  start(beat: Beat, delay = 0): void {
    if (this.beat && RANK[beat] < RANK[this.beat]) return;
    this.beat = beat;
    this.t = 0;
    this.wait = delay;
    if (beat === 'scramble') this.from = this.base;
  }

  /** The beat to show now, once its delay is over. */
  get acting(): Beat | null {
    return this.wait > 0 ? null : this.beat;
  }

  step(i: PersonInput): void {
    const { dt } = i;
    this.cue = null;
    const home = i.status === 'resting' || i.status === 'worker';
    const sunk = i.status === 'hidden' && i.snowTop > 0;
    if (this.fresh) {
      this.x = i.x;
      this.z = i.z;
      this.base = sunk ? buriedFeet(i.snowTop) : Math.max(0, i.snowTop - WADE);
      this.sideX = this.sideZ = this.speed = this.twist = 0;
      this.hopT = 1;
      this.running = false;
      this.was = i.status;
      this.wasShown = i.shown;
      this.simX = i.x;
      this.simZ = i.z;
      this.fresh = false;
    }
    if (this.was === 'warming' && i.status === 'following') this.start('thanks');
    if (i.status !== this.was && !home) this.rest = null;
    this.was = i.status;
    // The first call for help: they break through the surface from below.
    if (i.shown && !this.wasShown && sunk) {
      this.base = i.snowTop - (i.motion ? 1.35 : CHEST);
      this.cue = 'emerge';
    }
    this.wasShown = i.shown;

    const gap = Math.hypot(i.heroX - this.x, i.heroZ - this.z);
    this.near = toward(this.near, c01((4.6 - gap) / 2.2), 5, dt);
    const before = heave(this.clock);
    this.clock += dt * (1 + this.near * 0.45);
    const now = heave(this.clock);
    if (sunk && !this.cue && before > 0.35 && now <= 0.35 && now < before) this.cue = 'slip';

    if (this.beat) {
      if (this.wait > 0) this.wait -= dt;
      else {
        const t0 = this.t;
        this.t += dt;
        if (this.beat === 'thanks' && t0 === 0) this.cue = 'thanks';
        if (this.beat === 'scramble') this.cue = t0 < LAND && this.t >= LAND ? 'land' : t0 < SHAKE + 0.08 && this.t >= SHAKE + 0.08 ? 'shake' : this.cue;
        if (this.t >= SECONDS[this.beat]) this.beat = null;
      }
    }

    this.walk(i, home, gap);
    this.rise(i, sunk);

    // Look up when the hero comes by, once per visit.
    const by = gap < 2.1;
    if (by && !this.close) this.glance = 1.5;
    this.close = by || (this.close && gap < 2.8);
    if (this.glance > 0) this.glance -= dt;
  }

  private walk(i: PersonInput, home: boolean, gap: number): void {
    const { dt } = i;
    const moved = Math.hypot(i.x - this.simX, i.z - this.simZ);
    this.simX = i.x;
    this.simZ = i.z;
    let tx = i.x;
    let tz = i.z;
    const settled = home && this.rest !== null && !i.riding;
    if (settled && this.rest) {
      // At the fire until work calls: a worker sets off once their real place has caught up with them.
      if (i.status === 'worker' && (Math.hypot(i.x - this.rest.x, i.z - this.rest.z) < 0.9 || (dt > 0 && moved === 0))) this.rest = null;
      else {
        tx = this.rest.x;
        tz = this.rest.z;
      }
    }
    const fixed = i.riding || i.frozen || i.status === 'hidden' || i.status === 'collapsed';
    const fade = Math.exp(-(fixed || i.status === 'worker' ? 5 : 0.9) * dt);
    this.sideX *= fade;
    this.sideZ *= fade;
    if (!fixed && i.status !== 'worker' && i.status !== 'warming') this.push(this.x - i.heroX, this.z - i.heroZ, HERO_ROOM, dt);
    if (i.status === 'warming' && !i.frozen) {
      // Beside the hero as the camera sees it, so the two of them can be seen facing each other.
      const c = Math.cos(i.front);
      const n = Math.sin(i.front);
      const side = (i.x - i.heroX) * c - (i.z - i.heroZ) * n;
      const along = (i.x - i.heroX) * n + (i.z - i.heroZ) * c;
      const up = Math.max(-ABREAST, Math.min(ABREAST, along)) - along;
      const by = stepAside(side);
      const flip = (by > 0 ? -BESIDE : BESIDE) - side;
      // Not back into snow they would vanish in: then a shorter step has to do.
      for (const k of STEPS) {
        const s = k < 0 ? flip : by * k;
        const u = up * Math.abs(k);
        const ox = c * s + n * u;
        const oz = c * u - n * s;
        if (!i.shallow(i.x + ox, i.z + oz)) continue;
        this.sideX = toward(this.sideX, ox, 6, dt);
        this.sideZ = toward(this.sideZ, oz, 6, dt);
        break;
      }
    }
    // Room is made on open ground only, never out over water or into a rock.
    if (i.open(tx + this.sideX, tz + this.sideZ)) {
      tx += this.sideX;
      tz += this.sideZ;
    }
    const dx = tx - this.x;
    const dz = tz - this.z;
    const d = Math.hypot(dx, dz);
    let go = 0;
    // Saying thanks holds them in place for a moment; then they run to catch up.
    const hold = i.status === 'following' && this.beat === 'thanks' && this.t < HOLD ? LAG : 0;
    if (fixed || d > 3.5 + (settled ? 6 : 0)) go = d;
    else if (d > hold && dt > 0) go = Math.min(d - hold, d * (1 - Math.exp(-13 * dt)), (settled ? STROLL : TOP_SPEED) * dt);
    if (d > 1e-6) {
      this.headX = dx / d;
      this.headZ = dz / d;
      this.x += (dx / d) * go;
      this.z += (dz / d) * go;
    }
    if (dt > 0) this.speed = toward(this.speed, fixed ? 0 : go / dt, 14, dt);
    this.running = this.speed > (this.running ? 0.3 : 0.55);
    // A skip in their step while they catch up.
    this.skip -= dt;
    if (i.motion && i.status === 'following' && this.running && !this.beat && gap > 1.9 && this.skip <= 0) {
      this.hopT = 0;
      this.skip = 1.05;
    }
  }

  private rise(i: PersonInput, sunk: boolean): void {
    const { dt } = i;
    const on = i.motion ? 1 : 0;
    let extra = 0;
    this.twist = 0;
    this.strain = 0;
    this.line = null;
    if (this.beat === 'scramble' && i.motion && !i.frozen) {
      // From wherever the snow held them, up over the edge and down to the ground.
      const k = c01((this.t - 0.1) / (LAND - 0.1));
      this.base = mix(this.from, 0, k * k);
      extra = Math.sin(k * Math.PI) * 0.42 - Math.sin(c01(this.t / 0.14) * Math.PI) * 0.07;
      const shed = c01((this.t - SHAKE) / 0.08) * (1 - c01((this.t - 1.08) / 0.2));
      this.twist = Math.sin((this.t - SHAKE) * 38) * 0.42 * shed;
    } else if (sunk) {
      this.base = toward(this.base, buriedFeet(i.snowTop), 7, dt);
      this.line = i.snowTop;
      if (!i.frozen) {
        this.strain = Math.max(0, heave(this.clock)) * on;
        extra = heave(this.clock) * mix(0.1, 0.15, this.near) * on;
        this.twist = Math.sin(this.clock * 40) * 0.035 * (1 - this.near * 0.5) * on;
      }
    } else {
      this.base = toward(this.base, i.riding ? 0 : Math.max(0, i.snowTop - WADE), 9, dt);
      if (this.beat === 'thanks' && this.wait <= 0) extra = Math.sin(c01((this.t - 0.05) / 0.47) * Math.PI) * 0.34 * on;
      if (this.hopT < 1) {
        this.hopT = Math.min(1, this.hopT + dt / 0.34);
        extra += Math.sin(this.hopT * Math.PI) * 0.17;
      }
    }
    this.y = this.base + extra;
  }

  /** Give way to someone at offset (dx, dz) pointing from them to this person. */
  push(dx: number, dz: number, room = ELBOW_ROOM, dt = 0): void {
    const d = Math.hypot(dx, dz);
    if (d >= room) return;
    const k = Math.min(1, dt * 7) * (room - d);
    // Exactly on top of each other: step to a side that differs per person.
    const a = this.clock;
    this.sideX += (d > 0.02 ? dx / d : Math.cos(a)) * k;
    this.sideZ += (d > 0.02 ? dz / d : Math.sin(a)) * k;
  }
}
