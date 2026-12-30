import { describe, expect, it } from 'vitest';
import type { SurvivorStatus } from '../../../src/contracts';
import { buriedFeet, CHEST, fireSpot, heave, peoplePose, PersonMotion, turnToward, wrap, type Cue, type PersonInput } from '../../../src/render3d/people';
import { HEIGHT } from '../../../src/render3d/snowfield';

const DT = 1 / 60;
const input = (o: Partial<PersonInput> = {}): PersonInput => ({
  dt: DT, status: 'hidden', x: 5, z: 5, snowTop: HEIGHT[2], heroX: 20, heroZ: 20, shown: true, frozen: false, riding: false, motion: true, front: 0.3, open: () => true, shallow: () => true, ...o,
});
/** Run for a while and return every cue on the way. */
function run(p: PersonMotion, i: PersonInput, sec: number, each: (t: number) => void = () => undefined): Cue[] {
  const cues: Cue[] = [];
  for (let t = 0; t < sec; t += DT) {
    p.step(i);
    if (p.cue) cues.push(p.cue);
    each(t);
  }
  return cues;
}
const become = (i: PersonInput, status: SurvivorStatus, snowTop = 0): PersonInput => Object.assign(i, { status, snowTop });

describe('people stuck in the snow', () => {
  it('keeps the snow line on the torso at every depth, struggling included', () => {
    for (const depth of [1, 2, 3] as const) {
      const p = new PersonMotion(depth);
      const i = input({ snowTop: HEIGHT[depth] });
      let low = Infinity;
      let high = -Infinity;
      run(p, i, 8, () => {
        low = Math.min(low, HEIGHT[depth] - p.y);
        high = Math.max(high, HEIGHT[depth] - p.y);
      });
      // Above the coat's hem (0.3), so no boots; below the chin (0.85), so the face and arms stay free.
      expect(low).toBeGreaterThan(0.45);
      expect(high).toBeLessThan(0.72);
      expect(high - low).toBeGreaterThan(0.1);
      expect(p.line).toBe(HEIGHT[depth]);
    }
  });

  it('holds still in the ice and with reduced motion', () => {
    for (const o of [{ frozen: true }, { motion: false }]) {
      const p = new PersonMotion(1);
      const seen = new Set<number>();
      run(p, input(o), 4, () => seen.add(Math.round(p.y * 1e4)));
      expect(seen.size).toBe(1);
      expect(HEIGHT[2] - p.y).toBeCloseTo(CHEST, 6);
    }
  });

  it('breaks through from below at the first call for help', () => {
    const p = new PersonMotion();
    const i = input({ shown: false });
    p.step(i);
    i.shown = true;
    p.step(i);
    expect(p.cue).toBe('emerge');
    expect(p.y).toBeLessThan(buriedFeet(HEIGHT[2]) - 0.4);
    run(p, i, 1.5);
    expect(HEIGHT[2] - p.y).toBeLessThan(0.72);
  });

  it('notices the hero coming near', () => {
    const p = new PersonMotion();
    const i = input();
    run(p, i, 1);
    expect(p.near).toBeLessThan(0.01);
    i.heroX = 6;
    i.heroZ = 6;
    run(p, i, 1.5);
    expect(p.near).toBeGreaterThan(0.9);
  });

  it('heaves up slowly and slips back quickly', () => {
    expect(heave(0)).toBe(0);
    expect(heave(2.3 * 0.56)).toBeCloseTo(1);
    expect(heave(2.3 * 0.7)).toBeCloseTo(-0.4);
  });
});

describe('found, warmed and rescued', () => {
  it('climbs out without a jump and ends on the ground', () => {
    const p = new PersonMotion(1);
    const i = input({ snowTop: HEIGHT[3] });
    run(p, i, 2);
    p.start('scramble');
    become(i, 'stranded');
    let last = p.y;
    let top = p.y;
    const cues = run(p, i, 2, () => {
      expect(Math.abs(p.y - last)).toBeLessThan(0.13);
      last = p.y;
      top = Math.max(top, p.y);
    });
    expect(cues).toEqual(['land', 'shake']);
    expect(top).toBeGreaterThan(buriedFeet(HEIGHT[3]) + 0.1);
    expect(p.y).toBeCloseTo(0, 3);
    expect(p.beat).toBeNull();
  });

  it('stands beside the hero to be warmed, not behind, and never inside a rock', () => {
    const c = Math.cos(0.3);
    const n = Math.sin(0.3);
    const side = (p: PersonMotion, i: PersonInput): number => (p.x - i.heroX) * c - (p.z - i.heroZ) * n;
    const p = new PersonMotion();
    const i = input({ status: 'warming', snowTop: 0, heroX: 5 + n * 0.9, heroZ: 5 + c * 0.9 });
    run(p, i, 1.5);
    expect(Math.abs(side(p, i))).toBeGreaterThan(0.7);
    // Rock or deep snow on one side: they use the ground that is free.
    const shallow = (x: number): boolean => x < 5.1;
    const q = new PersonMotion();
    const j = { ...i, shallow };
    run(q, j, 1.5);
    expect(shallow(q.x)).toBe(true);
    expect(Math.abs(side(q, j))).toBeGreaterThan(0.4);
  });

  it('says thanks once, then catches up, however far the hero ran', () => {
    const p = new PersonMotion();
    const i = input({ status: 'warming', snowTop: 0, heroX: 6, heroZ: 5 });
    run(p, i, 1);
    become(i, 'following');
    let far = 0;
    const cues = run(p, i, 3, () => {
      i.heroX += 4 * DT;
      i.x = Math.max(i.x, i.heroX - 0.8);
      far = Math.max(far, Math.hypot(p.x - i.x, p.z - i.z));
    });
    expect(cues).toEqual(['thanks']);
    expect(far).toBeLessThan(1.6);
    expect(Math.hypot(p.x - i.x, p.z - i.z)).toBeLessThan(0.7);
    expect(p.running).toBe(true);
    expect(p.speed).toBeCloseTo(4, 0);
  });

  it('keeps people apart without pushing them over water', () => {
    const a = new PersonMotion(1);
    const b = new PersonMotion(2);
    const i = input({ status: 'following', snowTop: 0 });
    for (let k = 0; k < 240; k++) {
      for (const [p, o] of [[a, b], [b, a]] as const) {
        p.step(i);
        p.push(p.x - o.x, p.z - o.z, undefined, DT);
      }
    }
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(0.5);
    const c = new PersonMotion(3);
    const shore = input({ status: 'following', snowTop: 0, open: (x) => x < 5.05 });
    for (let k = 0; k < 240; k++) {
      c.step(shore);
      c.push(1, 0, 2, DT);
    }
    expect(c.x).toBeLessThan(5.05);
  });

  it('a lesser beat never cuts short a greater one', () => {
    const p = new PersonMotion();
    p.start('scramble');
    p.start('greet');
    expect(p.beat).toBe('scramble');
    p.start('scramble');
    const q = new PersonMotion();
    q.start('cheer', 0.2);
    expect(q.acting).toBeNull();
    run(q, input({ status: 'worker', snowTop: 0 }), 0.3);
    expect(q.acting).toBe('cheer');
  });

  it('warms up by the fire until work calls', () => {
    const p = new PersonMotion();
    const i = input({ status: 'resting', snowTop: 0, x: 9, z: 5 });
    p.step(i);
    p.rest = fireSpot(5, 5, 9, 5, 0.3, [], { x: 0, z: 0 });
    run(p, i, 2.5);
    expect(Math.hypot(p.x - 5, p.z - 5)).toBeCloseTo(1.5, 1);
    become(i, 'worker');
    run(p, i, 1.5, () => (i.x = Math.max(3.8, i.x - 4 * DT)));
    expect(p.rest).toBeNull();
    run(p, i, 1);
    expect(p.x).toBeCloseTo(3.8, 1);
  });
});

describe('places and directions', () => {
  it('picks fire spots that are free and not hidden behind the furnace', () => {
    const taken: { x: number; z: number }[] = [];
    for (let k = 0; k < 5; k++) {
      const q = fireSpot(0, 0, 0, -4, 0, taken, { x: 0, z: 0 });
      expect(Math.abs(wrap(Math.atan2(q.x, q.z)))).toBeLessThanOrEqual(2);
      for (const o of taken) expect(Math.hypot(o.x - q.x, o.z - q.z)).toBeGreaterThan(0.7);
      taken.push(q);
    }
  });

  it('turns to the hero but keeps the face in view', () => {
    expect(turnToward(1, 0, 0, 1.9)).toBeCloseTo(Math.PI / 2);
    expect(turnToward(0.01, -1, 0, 1.3)).toBeCloseTo(1.3);
  });

  it('shivers less and reaches out more as warmth returns', () => {
    const shake = (k: number): number => Math.max(...Array.from({ length: 60 }, (_, n) => Math.abs(peoplePose('hug', n / 60, k).roll)));
    expect(shake(0)).toBeGreaterThan(0.08);
    expect(shake(0.5)).toBeLessThan(shake(0));
    expect(shake(1)).toBeCloseTo(0);
    const open = { ...peoplePose('hug', 0, 1) };
    expect(open.eL).toBeGreaterThan(peoplePose('hug', 0, 0).eL);
  });
});
