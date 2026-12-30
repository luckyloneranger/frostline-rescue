// P1-6 sled mechanic: capacity, turning speed, speed factor, determinism, save compatibility and
// level solvability without the sled (owner: product).
import { describe, expect, it } from 'vitest';
import { LEVEL_SCHEMA_VERSION, SIM_TICK_MS, type GameAction, type LevelData, type SimSnapshot } from '../../../src/contracts';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { LEVELS } from '../../../src/content/levels';
import { validateLevel } from '../../../src/content/validate-level';
import { LEVEL_3_STRINGS } from '../../../src/content/level3';
import { LEVEL_4_STRINGS } from '../../../src/content/level4';
import { TREK_STRINGS } from '../../../src/data/trek';
import { STRINGS_EN } from '../../../src/ui/strings';
import { LEVEL_2 } from '../../../src/data/level2';
import { LEVEL_3 } from '../../../src/data/level3';
import { createSim, deserializeState, hashString } from '../../../src/sim';
import { SLED_ATTACH_REACH, SLED_MIN_TURN_SPEED, turnSpeedScale, turnToward, wrapAngle } from '../../../src/sim/sled';
import { Level2Bot } from '../../integration/level2-bot';
import { Level3Autoplay } from '../../integration/level3-autoplay';

const DT = SIM_TICK_MS / 1000;
const BAL = DEFAULT_BALANCE;
const TUNE = BAL.sled!;

/** Open 14x12 test field: spawn west, sled one tile east of spawn, a big wood pile further east. */
function field(withSled = true, requires: string[] = []): LevelData {
  const W = 14;
  const H = 12;
  return {
    schemaVersion: LEVEL_SCHEMA_VERSION,
    id: 'field-test',
    nameKey: 'level1.name',
    width: W,
    height: H,
    collision: Array.from({ length: H }, () => '.'.repeat(W)),
    snow: Array.from({ length: H }, () => '0'.repeat(W)),
    playerSpawn: { x: 2.5, y: 5.5 },
    camp: { x: 100, y: 100 },
    entities: [{ kind: 'resource', id: 'wood-pile', x: 7.5, y: 5.5, resource: 'wood', amount: 30, mandatory: true }],
    pads: [],
    // An objective nothing completes, so the field never auto-wins.
    objectives: [{ id: 'obj-never', type: 'building', building: 'kitchen', level: 3, prerequisites: [], labelKey: 'obj.survive' }],
    completionObjectives: ['obj-never'],
    weather: { forecastAfterObjectives: ['obj-never'], forecastSec: 5, blizzardSec: 30, severity: 'mild', driftTiles: [] },
    tutorials: [],
    cameraBounds: { x: 0, y: 0, width: W, height: H },
    rngSeed: 11,
    ...(withSled ? { sled: { id: 'sled-test', x: 3.5, y: 5.5, requires } } : {}),
  };
}

const east: GameAction = { type: 'MOVE', x: 1, y: 0 };
const west: GameAction = { type: 'MOVE', x: -1, y: 0 };

function stepUntil(sim: ReturnType<typeof createSim>, act: GameAction, done: (s: SimSnapshot) => boolean, max = 400): SimSnapshot {
  let s = sim.snapshot();
  for (let i = 0; i < max && !done(s); i++) s = sim.step([act]);
  return s;
}

function attachedSim(): ReturnType<typeof createSim> {
  const sim = createSim({ level: field(), balance: BAL });
  const s = stepUntil(sim, east, (x) => x.sled?.attached === true, 40);
  expect(s.sled?.attached).toBe(true);
  return sim;
}

describe('sled: attach and capacity', () => {
  it('stays out of state until attached, then raises capacity by the tuned bonus', () => {
    const sim = createSim({ level: field(), balance: BAL });
    const first = sim.step();
    expect(first.sled).toMatchObject({ id: 'sled-test', attached: false, available: true, capacityBonus: TUNE.capacityBonus });
    expect(first.player.capacity).toBe(BAL.player.startCapacity);
    expect(sim.checkpoint().data).not.toContain('sled');

    let attachedEvents = 0;
    let s = first;
    for (let i = 0; i < 40 && !s.sled?.attached; i++) {
      s = sim.step([east]);
      attachedEvents += s.events.filter((e) => e.type === 'SledAttached').length;
    }
    expect(attachedEvents).toBe(1);
    expect(s.events.find((e) => e.type === 'SledAttached')).toMatchObject({ sledId: 'sled-test' });
    expect(Math.hypot(s.player.position.x - 3.5, s.player.position.y - 5.5)).toBeLessThanOrEqual(SLED_ATTACH_REACH + 1e-9);
    expect(s.player.capacity).toBe(BAL.player.startCapacity + TUNE.capacityBonus);
    expect(s.sled).toMatchObject({ attached: true, available: false });
    // The stored base capacity is unchanged; the bonus is applied on top (no compounding).
    const state = deserializeState(sim.checkpoint().data);
    expect(state.player.capacity).toBe(BAL.player.startCapacity);
    expect(state.player.sled).toMatchObject({ attached: true });
    for (let i = 0; i < 10; i++) s = sim.step();
    expect(s.player.capacity).toBe(BAL.player.startCapacity + TUNE.capacityBonus);
  });

  it('lets the player carry the bonus amount from one pile', () => {
    const carryFrom = (level: LevelData): number =>
      stepUntil(createSim({ level, balance: BAL }), east, (x) => x.player.position.x >= 7.2).player.carried;
    expect(carryFrom(field(false))).toBe(BAL.player.startCapacity);
    expect(carryFrom(field(true))).toBe(BAL.player.startCapacity + TUNE.capacityBonus);
  });

  it('stays parked until its requirements are met', () => {
    const sim = createSim({ level: field(true, ['obj-never']), balance: BAL });
    const s = stepUntil(sim, east, (x) => x.player.position.x >= 6);
    expect(s.sled).toMatchObject({ attached: false, available: false, position: { x: 3.5, y: 5.5 } });
    expect(s.player.capacity).toBe(BAL.player.startCapacity);
  });
});

describe('sled: turning speed and travel', () => {
  it('turns at most turnRate * dt per step, while the player alone turns instantly', () => {
    const free = createSim({ level: field(false), balance: BAL });
    free.step([east]);
    const x0 = free.snapshot().player.position.x;
    const f1 = free.step([west]);
    expect(f1.player.position.x).toBeLessThan(x0);
    expect(f1.player.facing.x).toBeCloseTo(-1, 9);

    const sim = attachedSim();
    const s0 = sim.snapshot();
    const h0 = s0.sled!.headingRad;
    expect(Math.abs(h0)).toBeLessThan(1e-9); // was heading east
    const s1 = sim.step([west]);
    const maxStep = TUNE.turnRateRadPerSec * DT;
    expect(Math.abs(wrapAngle(s1.sled!.headingRad - h0))).toBeCloseTo(maxStep, 9);
    // Still carried forward (east) on the first step of a U-turn: the turn is visibly slower.
    expect(s1.player.position.x).toBeGreaterThan(s0.player.position.x);
    expect(s1.player.facing.x).toBeCloseTo(Math.cos(s1.sled!.headingRad), 9);

    const stepsForUTurn = Math.ceil(Math.PI / maxStep - 1e-9);
    let s = s1;
    for (let i = 1; i < stepsForUTurn - 1; i++) s = sim.step([west]);
    expect(Math.abs(wrapAngle(s.sled!.headingRad - Math.PI))).toBeGreaterThan(1e-6); // not yet
    for (let i = 0; i < 2; i++) s = sim.step([west]);
    expect(Math.abs(wrapAngle(s.sled!.headingRad - Math.PI))).toBeLessThan(1e-9);
    expect(stepsForUTurn * DT).toBeGreaterThanOrEqual(0.5); // a U-turn takes at least half a second
  });

  it('never turns faster than the limit for any input sequence', () => {
    const sim = attachedSim();
    let prev = sim.snapshot().sled!.headingRad;
    const maxStep = TUNE.turnRateRadPerSec * DT;
    let seed = 12345;
    for (let i = 0; i < 300; i++) {
      seed = (seed * 1103515245 + 12345) >>> 0;
      const a = (seed / 2 ** 32) * Math.PI * 2;
      const s = sim.step([{ type: 'MOVE', x: Math.cos(a), y: Math.sin(a) }]);
      expect(Math.abs(wrapAngle(s.sled!.headingRad - prev))).toBeLessThanOrEqual(maxStep + 1e-9);
      prev = s.sled!.headingRad;
    }
  });

  it('moves at speedFactor of normal speed and trails behind the player', () => {
    const free = createSim({ level: field(false), balance: BAL });
    free.step([east]);
    const a = free.snapshot().player.position.x;
    const freeDx = free.step([east]).player.position.x - a;
    const sim = attachedSim();
    const b = sim.snapshot().player.position.x;
    const s = sim.step([east]);
    expect(s.player.position.x - b).toBeCloseTo(freeDx * TUNE.speedFactor, 9);
    expect(s.sled!.position.x).toBeLessThan(s.player.position.x);
  });

  it('slows to a pivot while swinging round, so a U-turn is tight rather than a wide loop', () => {
    expect(turnSpeedScale(0)).toBe(1);
    expect(turnSpeedScale(Math.PI / 2)).toBeCloseTo(SLED_MIN_TURN_SPEED, 12);
    expect(turnSpeedScale(Math.PI)).toBeCloseTo(SLED_MIN_TURN_SPEED, 12);
    const sim = attachedSim();
    const b = sim.snapshot().player.position;
    const s = sim.step([west]);
    const moved = Math.hypot(s.player.position.x - b.x, s.player.position.y - b.y);
    expect(moved).toBeLessThan(BAL.player.moveSpeed * TUNE.speedFactor * DT * 0.3);
    expect(moved).toBeGreaterThan(0);
  });

  it('turnToward takes the short way round and lands exactly on the target', () => {
    expect(turnToward(0, 0.1, 1)).toBeCloseTo(0.1, 12);
    expect(turnToward(3, -3, 0.1)).toBeCloseTo(3.1, 12); // across +PI, not back through 0
    expect(turnToward(-3, 3, 0.1)).toBeCloseTo(-3.1, 12);
  });
});

describe('sled: determinism and saves', () => {
  const script = (i: number): GameAction[] => [i < 30 ? east : i < 60 ? { type: 'MOVE', x: 0, y: 1 } : i < 90 ? west : { type: 'MOVE', x: 0.6, y: -0.8 }];

  it('same inputs give identical hashes', () => {
    const run = (): string[] => {
      const sim = createSim({ level: field(), balance: BAL });
      const out: string[] = [];
      for (let i = 0; i < 120; i++) {
        sim.step(script(i));
        out.push(sim.stateHash());
      }
      return out;
    };
    expect(run()).toEqual(run());
  });

  it('a checkpoint with an attached sled restores and continues identically', () => {
    const a = createSim({ level: field(), balance: BAL });
    for (let i = 0; i < 50; i++) a.step(script(i));
    const cp = a.checkpoint();
    expect(cp.data).toContain('"sled"');
    const b = createSim({ level: field(), balance: BAL });
    b.restore(cp);
    expect(b.snapshot().sled?.attached).toBe(true);
    for (let i = 50; i < 120; i++) {
      a.step(script(i));
      b.step(script(i));
    }
    expect(b.stateHash()).toBe(a.stateHash());
  });

  it.each([LEVEL_2, LEVEL_3].map((l) => [l.id, l] as const))('%s: a save without sled data (P0) still loads with the sled parked', (_id, level) => {
    const old = createSim({ level, balance: BAL });
    for (let i = 0; i < 20; i++) old.step([east]);
    const cp = old.checkpoint();
    expect(cp.data).not.toContain('sled');
    const sim = createSim({ level, balance: BAL });
    sim.restore(cp);
    expect(sim.snapshot().sled).toMatchObject({ attached: false, position: { x: level.sled!.x, y: level.sled!.y } });
    expect(sim.stateHash()).toBe(old.stateHash());
  });

  it('a balance without sled tuning hides the sled entirely', () => {
    const { sled: _omit, ...noSled } = BAL;
    const sim = createSim({ level: field(), balance: noSled });
    const s = stepUntil(sim, east, (x) => x.player.position.x >= 6);
    expect(s.sled).toBeUndefined();
    expect(s.player.capacity).toBe(BAL.player.startCapacity);
  });
});

describe('sled placement', () => {
  const withSled = LEVELS.filter((l) => l.sled);

  it('the hauling levels author a sled; Level 1 does not', () => {
    expect(withSled.map((l) => l.id)).toEqual(['level-2', 'level-3', 'level-6', 'level-8', 'level-10', 'level-12', 'level-14']);
  });

  it.each(withSled.map((l) => [l.id, l] as const))('%s: sled is valid, reachable and nothing mandatory depends on it', (_id, level) => {
    expect(validateLevel(level, { strings: { ...STRINGS_EN, ...LEVEL_3_STRINGS, ...LEVEL_4_STRINGS, ...TREK_STRINGS } })).toEqual([]);
    const id = level.sled!.id;
    const refs = [
      ...level.pads.flatMap((p) => p.requires),
      ...level.objectives.flatMap((o) => o.prerequisites),
      ...level.completionObjectives,
      ...level.weather.forecastAfterObjectives,
      ...(level.heaters ?? []).flatMap((h) => h.requires),
    ];
    expect(refs).not.toContain(id);
    const ch = level.collision[Math.floor(level.sled!.y)]?.[Math.floor(level.sled!.x)];
    expect(ch).toBe('.');
  });

  it('the validator rejects an unreachable sled or an unknown requirement', () => {
    const bad: LevelData = { ...LEVEL_2, sled: { id: 'sled-x', x: 0.5, y: 0.5, requires: ['nope'] } };
    const codes = validateLevel(bad).map((i) => i.code);
    expect(codes).toContain('blocked-tile');
    expect(codes).toContain('missing-dependency');
  });

  const bots = [
    ['level-2', LEVEL_2, () => new Level2Bot(LEVEL_2)],
    ['level-3', LEVEL_3, () => new Level3Autoplay(LEVEL_3)],
  ] as const;

  it.each(bots)('%s is completable without the sled (scripted run never attaches it)', (_id, level, makeBot) => {
    const sim = createSim({ level, balance: BAL });
    const bot = makeBot();
    let snap = sim.snapshot();
    let becameAvailable = false;
    for (let t = 0; t < 20 * 60 * 25 && snap.phase !== 'won' && snap.phase !== 'failed'; t++) {
      snap = sim.step(bot.act(snap));
      expect(snap.events.some((e) => e.type === 'SledAttached')).toBe(false);
      if (snap.sled?.available) becameAvailable = true;
    }
    expect(snap.phase).toBe('won');
    expect(snap.sled?.attached).toBe(false);
    expect(becameAvailable).toBe(true); // it was on offer, just never needed
    expect(sim.checkpoint().data).not.toContain('sled');
  });

  it.each(bots)('%s is still completable with the sled attached early', (_id, level, makeBot) => {
    // Attach the sled as soon as it becomes available by moving the player onto it in a saved
    // state, then let the scripted player finish. Proves the sled never blocks completion.
    const sim = createSim({ level, balance: BAL });
    const bot = makeBot();
    let snap = sim.snapshot();
    let attached = false;
    for (let t = 0; t < 20 * 60 * 25 && snap.phase !== 'won' && snap.phase !== 'failed'; t++) {
      if (!attached && snap.sled?.available) {
        const cp = sim.checkpoint();
        const raw = JSON.parse(cp.data) as { player: { facing: { x: number; y: number }; sled?: unknown } };
        raw.player.sled = { attached: true, headingRad: Math.atan2(raw.player.facing.y, raw.player.facing.x) };
        const data = JSON.stringify(raw);
        sim.restore({ ...cp, data, hash: hashString(data) });
        attached = true;
      }
      snap = sim.step(bot.act(snap));
    }
    expect(attached).toBe(true);
    expect(snap.sled?.attached).toBe(true);
    expect(snap.phase).toBe('won');
  });
});
