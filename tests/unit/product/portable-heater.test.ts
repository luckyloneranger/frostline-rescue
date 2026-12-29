// P2 FR-16 portable heater: pickup, placement, warmth, fuel and duration expiry, determinism,
// checkpoint round trip and hash protection for levels that never use it (owner: product).
import { describe, expect, it } from 'vitest';
import { LEVEL_SCHEMA_VERSION, SIM_TICK_MS, type GameAction, type LevelData } from '../../../src/contracts';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { LEVELS } from '../../../src/content/levels';
import { validateLevel } from '../../../src/content/validate-level';
import { LEVEL_2 } from '../../../src/data/level2';
import { createSim, deserializeState, hashString } from '../../../src/sim';
import { zoneAt } from '../../../src/sim/systems/survival';
import { portableHeaterLifetimeSec } from '../../../src/sim/portable-heater';
import { buildHudModel, contextActionView } from '../../../src/ui/hud-model';
import { computeLayout, intersects } from '../../../src/ui/layout';

const BAL = DEFAULT_BALANCE;
const TUNE = BAL.portableHeater!;
const DT = SIM_TICK_MS / 1000;

function field(fuel?: number): LevelData {
  const W = 20;
  const H = 12;
  return {
    schemaVersion: LEVEL_SCHEMA_VERSION,
    id: 'heater-field',
    nameKey: 'level1.name',
    width: W,
    height: H,
    collision: Array.from({ length: H }, () => '.'.repeat(W)),
    snow: Array.from({ length: H }, () => '0'.repeat(W)),
    playerSpawn: { x: 2.5, y: 5.5 },
    camp: { x: 100, y: 100 },
    entities: [],
    pads: [],
    objectives: [{ id: 'obj-never', type: 'building', building: 'kitchen', level: 3, prerequisites: [], labelKey: 'obj.survive' }],
    completionObjectives: ['obj-never'],
    weather: { forecastAfterObjectives: ['obj-never'], forecastSec: 5, blizzardSec: 30, severity: 'mild', driftTiles: [] },
    tutorials: [],
    cameraBounds: { x: 0, y: 0, width: W, height: H },
    rngSeed: 5,
    portableHeaters: [{ id: 'ph-1', x: 3.5, y: 5.5, ...(fuel !== undefined ? { fuel } : {}) }],
  };
}

const east: GameAction = { type: 'MOVE', x: 1, y: 0 };
const stop: GameAction = { type: 'STOP_MOVE' };
const place: GameAction = { type: 'CONTEXT_ACTION', targetId: 'ph-1' };

function pickedSim(level = field()) {
  const sim = createSim({ level, balance: BAL });
  let s = sim.snapshot();
  for (let i = 0; i < 40 && s.portableHeaters?.[0]?.status !== 'carried'; i++) s = sim.step([east]);
  expect(s.portableHeaters?.[0]?.status).toBe('carried');
  sim.step([stop]);
  return sim;
}

function zone(sim: ReturnType<typeof createSim>, level: LevelData, pos: { x: number; y: number }) {
  const state = deserializeState(sim.checkpoint().data);
  return zoneAt(state, { level, balance: BAL } as never, pos);
}

describe('portable heater: pickup and placement', () => {
  it('is available before pickup and leaves state untouched', () => {
    const level = field();
    const sim = createSim({ level, balance: BAL });
    const s = sim.step();
    expect(s.portableHeaters?.[0]).toMatchObject({ status: 'available', durationSec: TUNE.durationSec });
    expect(sim.checkpoint().data).not.toContain('portableHeaters');
  });

  it('is picked up by walking onto it, emits an event, and follows the player', () => {
    const sim = createSim({ level: field(), balance: BAL });
    const events: string[] = [];
    let s = sim.snapshot();
    for (let i = 0; i < 40 && s.portableHeaters?.[0]?.status !== 'carried'; i++) {
      s = sim.step([east]);
      events.push(...s.events.map((e) => e.type));
    }
    expect(events).toContain('PortableHeaterPicked');
    expect(s.portableHeaters?.[0]?.position).toEqual(s.player.position);
  });

  it('places at the player position on CONTEXT_ACTION with its id', () => {
    const sim = pickedSim();
    const before = sim.snapshot().player.position;
    const s = sim.step([place]);
    expect(s.events.map((e) => e.type)).toContain('PortableHeaterPlaced');
    expect(s.portableHeaters?.[0]).toMatchObject({ status: 'placed', position: before });
  });

  it('rejects an unknown target and ignores a placement before pickup', () => {
    const sim = createSim({ level: field(), balance: BAL });
    expect(sim.step([{ type: 'CONTEXT_ACTION', targetId: 'nope' }]).events.some((e) => e.type === 'ActionRejected')).toBe(true);
    const s = sim.step([place]);
    expect(s.portableHeaters?.[0]?.status).toBe('available');
  });

  it('the HUD button places it while carried', () => {
    const sim = pickedSim();
    const snap = sim.snapshot();
    expect(contextActionView(snap)).toMatchObject({ id: 'place-heater', action: { type: 'CONTEXT_ACTION', targetId: 'ph-1' } });
    expect(buildHudModel(snap).heater?.state).toBe('carried');
  });
});

describe('portable heater: warmth, fuel and duration', () => {
  it('adds a warm zone only while placed, with the authored radii', () => {
    const level = field();
    const sim = pickedSim(level);
    const at = sim.snapshot().player.position;
    expect(zone(sim, level, at)).toBe('outside');
    sim.step([place]);
    expect(zone(sim, level, at)).toBe('inner');
    expect(zone(sim, level, { x: at.x + (TUNE.innerRadius + TUNE.outerRadius) / 2, y: at.y })).toBe('outer');
    expect(zone(sim, level, { x: at.x + TUNE.outerRadius + 0.5, y: at.y })).toBe('outside');
  });

  it('expires after its duration and stops warming', () => {
    const level = field();
    const sim = pickedSim(level);
    let s = sim.step([place]);
    const at = s.player.position;
    const ticks = Math.round(TUNE.durationSec / DT);
    let expired = false;
    for (let i = 0; i < ticks + 5 && !expired; i++) {
      s = sim.step();
      expired = s.events.some((e) => e.type === 'PortableHeaterExpired');
    }
    expect(expired).toBe(true);
    expect(s.portableHeaters?.[0]?.status).toBe('expired');
    expect(s.portableHeaters?.[0]?.remainingSec).toBe(0);
    expect(zone(sim, level, at)).toBe('outside');
  });

  it('burns out early when its own fuel is shorter than the duration', () => {
    const level = field(1);
    const life = portableHeaterLifetimeSec(level.portableHeaters![0]!, TUNE);
    expect(life).toBeCloseTo(1 / TUNE.burnPerSec, 6);
    expect(life).toBeLessThan(TUNE.durationSec);
    const sim = pickedSim(level);
    sim.step([place]);
    let s = sim.snapshot();
    let n = 0;
    while (s.portableHeaters?.[0]?.status === 'placed' && n < 1000) {
      s = sim.step();
      n++;
    }
    expect(Math.abs(n * DT - life)).toBeLessThanOrEqual(2 * DT);
  });

  it('counts down remaining seconds while placed', () => {
    const sim = pickedSim();
    const a = sim.step([place]).portableHeaters![0]!.remainingSec;
    for (let i = 0; i < 20; i++) sim.step();
    const b = sim.snapshot().portableHeaters![0]!.remainingSec;
    expect(a - b).toBeCloseTo(20 * DT, 6);
  });
});

describe('portable heater: determinism and checkpoints', () => {
  const script = (sim: ReturnType<typeof createSim>): void => {
    for (let i = 0; i < 40; i++) sim.step([east]);
    sim.step([stop]);
    sim.step([place]);
    for (let i = 0; i < 60; i++) sim.step();
  };

  it('two identical runs produce identical state hashes', () => {
    const a = createSim({ level: field(), balance: BAL });
    const b = createSim({ level: field(), balance: BAL });
    script(a);
    script(b);
    expect(hashString(a.checkpoint().data)).toBe(hashString(b.checkpoint().data));
    expect(a.checkpoint().data).toContain('portableHeaters');
  });

  it('round-trips through a checkpoint and continues identically', () => {
    const level = field();
    const a = createSim({ level, balance: BAL });
    script(a);
    const cp = a.checkpoint();
    const b = createSim({ level, balance: BAL });
    b.restore(cp);
    expect(b.checkpoint().data).toBe(cp.data);
    for (let i = 0; i < 100; i++) {
      a.step();
      b.step();
    }
    expect(b.checkpoint().data).toBe(a.checkpoint().data);
    expect(b.snapshot().portableHeaters).toEqual(a.snapshot().portableHeaters);
  });
});

describe('portable heater: hash protection and content', () => {
  it.each(LEVELS.map((l) => [l.id, l] as const))('%s state and checkpoint have no portable heater data', (_id, level) => {
    const sim = createSim({ level, balance: BAL });
    for (let i = 0; i < 40; i++) sim.step(i === 0 ? [east] : undefined);
    expect(sim.checkpoint().data).not.toContain('portableHeater');
    if (!level.portableHeaters) expect(sim.snapshot().portableHeaters).toBeUndefined();
  });

  it('a balance without portableHeater tuning keeps the snapshot and state clean', () => {
    const { portableHeater: _omit, ...rest } = BAL;
    const sim = createSim({ level: field(), balance: rest });
    for (let i = 0; i < 40; i++) sim.step([east]);
    expect(sim.snapshot().portableHeaters).toBeUndefined();
    expect(sim.checkpoint().data).not.toContain('portableHeaters');
  });

  it('validator accepts the field and rejects an unreachable or unknown-requires heater', () => {
    const ok: LevelData = { ...LEVEL_2, portableHeaters: [{ id: 'ph-ok', x: LEVEL_2.playerSpawn.x, y: LEVEL_2.playerSpawn.y, fuel: 2 }] };
    expect(validateLevel(ok)).toEqual([]);
    const bad: LevelData = { ...LEVEL_2, portableHeaters: [{ id: 'ph-x', x: 0.5, y: 0.5, requires: ['nope'] }] };
    expect(validateLevel(bad).map((i) => i.code)).toContain('missing-dependency');
  });

  it('heater chip slot does not overlap the other HUD regions', () => {
    const l = computeLayout({ forecastVisible: false, objectiveHasProgress: false });
    for (const k of ['sled', 'contextAction', 'condition', 'capacity', 'playerSafe'] as const) expect(intersects(l.heater, l[k])).toBe(false);
  });
});
