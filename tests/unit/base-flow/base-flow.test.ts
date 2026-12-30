import { describe, expect, it, vi } from 'vitest';
import { LEVEL_SCHEMA_VERSION, type DomainEvent, type GameAction, type LevelData } from '../../../src/contracts';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import type { EventPayload, SimSystem, SystemContext } from '../../../src/sim/context';
import { bindRng } from '../../../src/sim/rng';
import { deserializeState, hashString, serializeState } from '../../../src/sim/serialization';
import { createInitialState, type GameState } from '../../../src/sim/state';
import { stepDepositsAndBuild, stepWorkerJobs, stepWorkerNavigation } from '../../../src/sim/systems/base';
import { stepObjectives } from '../../../src/sim/systems/flow';

type Script = (state: GameState, tick: number) => void;
const hoisted = vi.hoisted(() => ({ script: ((): void => {}) as Script }));

// Integration: wire only this module's systems (plus a test script) into the real sim core.
vi.mock('../../../src/sim/systems', async () => {
  const base = await import('../../../src/sim/systems/base');
  const flow = await import('../../../src/sim/systems/flow');
  const scripted: SimSystem = (state) => hoisted.script(state, state.tick);
  return {
    SYSTEM_ORDER: [
      { name: 'script', run: scripted },
      { name: 'nav', run: base.stepWorkerNavigation },
      { name: 'build', run: base.stepDepositsAndBuild },
      { name: 'jobs', run: base.stepWorkerJobs },
      { name: 'objectives', run: flow.stepObjectives },
    ],
  };
});
const { createSim } = await import('../../../src/sim/sim');

const W = 10;
const H = 10;
const LEVEL: LevelData = {
  schemaVersion: LEVEL_SCHEMA_VERSION,
  id: 'bf-test',
  nameKey: 'x',
  width: W,
  height: H,
  collision: Array.from({ length: H }, () => '.'.repeat(W)),
  snow: Array.from({ length: H }, () => '0'.repeat(W)),
  playerSpawn: { x: 5, y: 5 },
  camp: { x: 5, y: 5 },
  entities: [{ kind: 'survivor', id: 'surv-1', x: 6, y: 5, condition: 50, mandatory: true }],
  pads: [
    { id: 'pad-furnace', building: 'furnace', level: 1, x: 5, y: 5, cost: { wood: 4, coal: 2 }, requires: [] },
    { id: 'pad-workshop', building: 'workshop', level: 1, x: 5.5, y: 5, cost: { wood: 5, scrap: 2 }, requires: ['pad-furnace'] },
    { id: 'pad-shelter', building: 'shelter', level: 1, x: 4.5, y: 5, cost: { wood: 6 }, requires: ['pad-furnace'] },
  ],
  objectives: [
    { id: 'o-furnace', type: 'building', building: 'furnace', level: 1, prerequisites: [], labelKey: 'a' },
    { id: 'o-rescue', type: 'rescue', count: 1, prerequisites: ['o-furnace'], labelKey: 'b' },
    { id: 'o-coal', type: 'storage', resource: 'coal', amount: 3, prerequisites: ['o-furnace'], labelKey: 'c' },
    { id: 'o-shelter', type: 'building', building: 'shelter', level: 1, prerequisites: ['o-furnace'], labelKey: 'd' },
    { id: 'o-stoker', type: 'assign', role: 'stoker', prerequisites: ['o-rescue'], labelKey: 'e' },
    { id: 'o-survive', type: 'survive-blizzard', prerequisites: ['o-stoker'], labelKey: 'f' },
  ],
  completionObjectives: ['o-furnace', 'o-rescue', 'o-coal', 'o-shelter', 'o-survive'],
  weather: {
    forecastAfterObjectives: ['o-furnace', 'o-rescue', 'o-coal', 'o-shelter', 'o-stoker'],
    forecastSec: 5,
    blizzardSec: 30,
    severity: 'severe',
    driftTiles: [{ x: 2, y: 2 }, { x: 3, y: 2 }],
  },
  tutorials: [],
  cameraBounds: { x: 0, y: 0, width: W, height: H },
  rngSeed: 7,
};

function harness(state: GameState, actions: GameAction[] = [], level: LevelData = LEVEL) {
  const events: DomainEvent[] = [];
  const flags = { checkpoint: false };
  const ctx: SystemContext = {
    level,
    balance: DEFAULT_BALANCE,
    rng: bindRng(state),
    dt: 0.05,
    actions,
    emit: (e: EventPayload) => events.push({ ...e, tick: state.tick } as DomainEvent),
    requestCheckpoint: () => {
      flags.checkpoint = true;
    },
  };
  return { ctx, events, flags };
}

function tick(state: GameState, actions: GameAction[] = []) {
  state.tick += 1;
  const h = harness(state, actions);
  for (const s of [stepWorkerNavigation, stepDepositsAndBuild, stepWorkerJobs, stepObjectives]) s(state, h.ctx);
  return h;
}

const fresh = () => createInitialState(LEVEL, 8, 100);

function runUntilBuilt(state: GameState, padId: string, maxTicks = 100): void {
  for (let i = 0; i < maxTicks && !state.camp.pads.find((p) => p.id === padId)?.built; i++) tick(state);
}

describe('deposits', () => {
  it('moves carried items into storage after 0.4 s in the inner zone only', () => {
    const s = fresh();
    s.player.inventory = { wood: 3 };
    for (let i = 0; i < 7; i++) tick(s);
    expect(s.player.inventory.wood).toBe(3);
    const h = tick(s);
    expect(s.player.inventory.wood ?? 0).toBe(0);
    expect(s.camp.storage.wood).toBe(3);
    expect(h.events.some((e) => e.type === 'ResourcesDeposited')).toBe(true);
  });
  it('does not deposit when outside the inner zone', () => {
    const s = fresh();
    s.player.pos = { x: 9, y: 9 };
    s.player.inventory = { wood: 3 };
    for (let i = 0; i < 30; i++) tick(s);
    expect(s.camp.storage.wood ?? 0).toBe(0);
  });
});

describe('build pads', () => {
  it('requires affordability, confirmation (0.8 s) then assembly, spending exactly the cost', () => {
    const s = fresh();
    s.camp.storage = { wood: 3, coal: 2 };
    for (let i = 0; i < 40; i++) tick(s);
    expect(s.camp.pads[0]?.built).toBe(false);
    expect(s.camp.storage.wood).toBe(3);
    s.camp.storage = { wood: 5, coal: 2 };
    const events: DomainEvent[] = [];
    for (let i = 0; i < 15; i++) events.push(...tick(s).events);
    expect(events.some((e) => e.type === 'BuildStarted')).toBe(false);
    for (let i = 0; i < 2; i++) events.push(...tick(s).events);
    expect(events.some((e) => e.type === 'BuildStarted')).toBe(true);
    expect(s.camp.storage).toMatchObject({ wood: 1, coal: 0 });
    runUntilBuilt(s, 'pad-furnace');
    expect(s.camp.buildings.furnace).toBe(1);
  });
  it('resets confirmation when the player leaves the pad', () => {
    const s = fresh();
    s.camp.storage = { wood: 4, coal: 2 };
    for (let i = 0; i < 10; i++) tick(s);
    expect(s.camp.pads[0]?.confirmTicks).toBeGreaterThan(0);
    s.player.pos = { x: 9, y: 9 };
    tick(s);
    expect(s.camp.pads[0]?.confirmTicks).toBe(0);
  });
  it('keeps locked pads locked until prerequisites are built', () => {
    const s = fresh();
    s.camp.storage = { wood: 20, scrap: 5 };
    for (let i = 0; i < 60; i++) tick(s);
    expect(s.camp.pads.find((p) => p.id === 'pad-shelter')?.built).toBe(false);
  });
  it('workshop upgrades the shovel and emits ShovelUpgraded', () => {
    const s = fresh();
    s.camp.storage = { wood: 4, coal: 2 };
    runUntilBuilt(s, 'pad-furnace');
    s.camp.storage = { wood: 5, scrap: 2 };
    const ev: DomainEvent[] = [];
    for (let i = 0; i < 100 && !s.camp.pads[1]?.built; i++) ev.push(...tick(s).events);
    expect(s.camp.pads[1]?.built).toBe(true);
    expect(s.player.shovelLevel).toBe(2);
    expect(ev.some((e) => e.type === 'ShovelUpgraded')).toBe(true);
  });
  it('explicit BUILD works for the keyboard path', () => {
    const s = fresh();
    s.camp.storage = { wood: 4, coal: 2 };
    s.player.pos = { x: 5, y: 7.5 };
    tick(s, [{ type: 'BUILD', padId: 'pad-furnace' }]);
    expect(s.camp.pads[0]?.assembleTicks).not.toBeNull();
  });
});

describe('workers and furnace', () => {
  function withFurnaceAndWorker(): GameState {
    const s = fresh();
    s.camp.storage = { wood: 4, coal: 2 };
    runUntilBuilt(s, 'pad-furnace');
    const sv = s.survivors[0]!;
    sv.status = 'resting';
    sv.pos = { x: 5.5, y: 5 };
    for (let i = 0; i < 80 && sv.status === 'resting'; i++) tick(s);
    return s;
  }
  it('resting survivor becomes a worker after the recovery period', () => {
    const s = withFurnaceAndWorker();
    expect(s.survivors[0]?.status).toBe('worker');
  });
  it('ASSIGN_WORKER sets the stoker role immediately; stoker feeds the furnace', () => {
    const s = withFurnaceAndWorker();
    s.camp.storage = { coal: 4 };
    const h = tick(s, [{ type: 'ASSIGN_WORKER', survivorId: 'surv-1', role: 'stoker' }]);
    expect(s.survivors[0]?.role).toBe('stoker');
    expect(h.events.some((e) => e.type === 'WorkerAssigned')).toBe(true);
    for (let i = 0; i < 85; i++) tick(s);
    expect(s.camp.fuel).toBeGreaterThanOrEqual(2);
    // New furnaces start with 2 seeded fuel (integration decision), so fuel + coal = 4 stored + 2 seeded.
    expect(s.camp.fuel + (s.camp.storage.coal ?? 0)).toBe(6);
  });
  it('player feeds furnace via CONTEXT_ACTION on the furnace pad, capped at max fuel', () => {
    const s = withFurnaceAndWorker();
    s.camp.storage = { coal: 50 };
    const before = Math.floor(s.camp.fuel);
    tick(s, [{ type: 'CONTEXT_ACTION', targetId: 'pad-furnace' }]);
    expect(s.camp.fuel).toBe(DEFAULT_BALANCE.furnace.levels[1]!.maxFuel);
    expect(s.camp.storage.coal).toBe(50 - (DEFAULT_BALANCE.furnace.levels[1]!.maxFuel - before));
  });
  it('workers walk to camp posts', () => {
    const s = withFurnaceAndWorker();
    for (let i = 0; i < 60; i++) tick(s);
    const d = Math.hypot(s.survivors[0]!.pos.x - 5, s.survivors[0]!.pos.y - 5);
    expect(d).toBeCloseTo(1.25, 5);
  });
});

describe('objectives and timeline', () => {
  it('completes objectives in prerequisite order and latches them', () => {
    const s = fresh();
    s.camp.storage = { coal: 3 };
    const h = tick(s);
    expect(h.events.some((e) => e.type === 'ObjectiveCompleted')).toBe(false); // coal gated by furnace
    s.camp.buildings.furnace = 1;
    s.camp.fuel = 10; // a lit furnace, so auto-refuel at camp does not take the stored coal first
    const h2 = tick(s);
    const ids = h2.events.filter((e) => e.type === 'ObjectiveCompleted').map((e) => (e as { objectiveId: string }).objectiveId);
    expect(ids).toEqual(['o-furnace', 'o-coal']);
    s.camp.storage = {};
    tick(s);
    expect(s.objectives.find((o) => o.id === 'o-coal')?.complete).toBe(true);
  });
  it('does not start a forecast with objectives incomplete', () => {
    const s = fresh();
    for (let i = 0; i < 50; i++) tick(s);
    expect(s.weather.stage).toBe('calm');
  });
});

// ---- Integration through the real sim core: forecast, finale, win, failure, retry ----
function readyCamp(state: GameState): void {
  state.camp.buildings.furnace = 1;
  state.camp.buildings.shelter = 1;
  state.camp.fuel = 10;
  state.camp.storage = { coal: 5 };
  const sv = state.survivors[0]!;
  sv.status = 'worker';
  sv.role = 'stoker';
  sv.pos = { x: 5.5, y: 5 };
}

describe('timeline through the sim core', () => {
  it('forecast -> 30 s finale -> won with checkpoint created exactly once at finale start', () => {
    hoisted.script = (st, t) => {
      if (t === 1) readyCamp(st);
      st.player.pos = { x: 5, y: 5 };
    };
    const sim = createSim({ level: LEVEL, balance: DEFAULT_BALANCE });
    const seen: string[] = [];
    let blizzardTicks = 0;
    let forecastTicks = 0;
    for (let i = 0; i < 1000 && sim.snapshot().phase !== 'won'; i++) {
      const snap = sim.step();
      for (const e of snap.events) seen.push(e.type);
      if (snap.weather.stage === 'forecast') forecastTicks++;
      if (snap.weather.stage === 'blizzard') blizzardTicks++;
    }
    const final = sim.snapshot();
    expect(final.phase).toBe('won');
    expect(forecastTicks).toBe(100); // 5 s forecast at 20 Hz
    expect(blizzardTicks).toBe(600); // 30 s finale at 20 Hz
    expect(seen.filter((t) => t === 'CheckpointCreated')).toHaveLength(1);
    expect(seen.indexOf('ForecastStarted')).toBeLessThan(seen.indexOf('BlizzardStarted'));
    expect(seen.indexOf('BlizzardStarted')).toBeLessThan(seen.indexOf('BlizzardEnded'));
    expect(seen.indexOf('BlizzardEnded')).toBeLessThan(seen.indexOf('LevelCompleted'));
    expect(final.objectives.every((o) => o.complete)).toBe(true);
    expect(final.snow[2 * W + 2]).toBe(1); // wind drift
  });

  it('furnace out for 15 s in the blizzard fails the level, then retry restores the checkpoint deterministically', () => {
    hoisted.script = (st, t) => {
      if (t === 1) readyCamp(st);
      st.player.pos = { x: 5, y: 5 };
      if (st.weather.stage === 'blizzard') {
        // survival owns fuel burn in the full game; emulate it here
        st.camp.fuel = 0;
        st.camp.storage.coal = 0;
        st.camp.fuelOutTicks += 1;
      }
    };
    const sim = createSim({ level: LEVEL, balance: DEFAULT_BALANCE });
    let hashAtCheckpoint = '';
    let snapAtCheckpoint = '';
    for (let i = 0; i < 2000 && sim.snapshot().phase !== 'failed'; i++) {
      const snap = sim.step();
      if (snap.events.some((e) => e.type === 'CheckpointCreated')) {
        hashAtCheckpoint = sim.stateHash();
        snapAtCheckpoint = JSON.stringify({ ...snap, events: [] });
      }
    }
    const failed = sim.snapshot();
    expect(failed.phase).toBe('failed');
    expect(failed.failure?.reason).toBe('furnace-out');
    expect(failed.checkpointAvailable).toBe(true);
    const frozenTick = failed.tick;
    expect(sim.step().tick).toBe(frozenTick); // frozen
    const restored = sim.step([{ type: 'RETRY_FROM_CHECKPOINT' }]);
    expect(restored.events.some((e) => e.type === 'CheckpointRestored')).toBe(true);
    expect(restored.phase).toBe('blizzard');
    expect(sim.stateHash()).toBe(hashAtCheckpoint);
    expect({ ...restored, events: [] }).toEqual(JSON.parse(snapAtCheckpoint));
    expect(restored.failure).toBeNull();
  });

  it('retry from the same checkpoint replays to an identical outcome', () => {
    hoisted.script = (st, t) => {
      if (t === 1) readyCamp(st);
      st.player.pos = { x: 5, y: 5 };
    };
    const sim = createSim({ level: LEVEL, balance: DEFAULT_BALANCE });
    let cpTick = 0;
    for (let i = 0; i < 1000 && cpTick === 0; i++) if (sim.step().events.some((e) => e.type === 'CheckpointCreated')) cpTick = sim.snapshot().tick;
    const cp = sim.checkpoint();
    const run = () => {
      for (let i = 0; i < 1000 && sim.snapshot().phase !== 'won'; i++) sim.step();
      return sim.stateHash();
    };
    const first = run();
    sim.restore(cp);
    expect(run()).toBe(first);
    expect(deserializeState(cp.data).tick).toBe(cpTick);
    expect(hashString(serializeState(deserializeState(cp.data)))).toBe(cp.hash);
  });

  it('all active characters collapsed outside the inner zone fails the level', () => {
    hoisted.script = (st, t) => {
      if (t === 1) {
        readyCamp(st);
        st.camp.fuel = 10;
        st.player.collapsed = true;
        st.player.pos = { x: 9, y: 9 };
        st.survivors[0]!.status = 'collapsed';
        st.survivors[0]!.pos = { x: 9, y: 8 };
      }
    };
    const sim = createSim({ level: LEVEL, balance: DEFAULT_BALANCE });
    const snap = sim.step();
    expect(snap.phase).toBe('failed');
    expect(snap.failure?.reason).toBe('all-collapsed');
    expect(snap.events.some((e) => e.type === 'LevelFailed')).toBe(true);
  });

  it('a collapsed player inside the inner zone is not a failure', () => {
    hoisted.script = (st, t) => {
      if (t === 1) {
        readyCamp(st);
        st.player.collapsed = true;
        st.survivors[0]!.status = 'collapsed';
      }
    };
    const sim = createSim({ level: LEVEL, balance: DEFAULT_BALANCE });
    expect(sim.step().phase).not.toBe('failed');
  });

  it('only the start-blizzard target starts the finale early during forecast', () => {
    hoisted.script = (st, t) => {
      if (t === 1) readyCamp(st);
      st.player.pos = { x: 5, y: 5 };
    };
    const sim = createSim({ level: LEVEL, balance: DEFAULT_BALANCE });
    for (let i = 0; i < 10; i++) sim.step();
    expect(sim.snapshot().weather.stage).toBe('forecast');
    expect(sim.step([{ type: 'CONTEXT_ACTION' }]).weather.stage).toBe('forecast');
    const snap = sim.step([{ type: 'CONTEXT_ACTION', targetId: 'start-blizzard' }]);
    expect(snap.weather.stage).toBe('blizzard');
    expect(snap.phase).toBe('blizzard');
  });

  it('pause freezes the forecast countdown', () => {
    hoisted.script = (st, t) => {
      if (t === 1) readyCamp(st);
    };
    const sim = createSim({ level: LEVEL, balance: DEFAULT_BALANCE });
    for (let i = 0; i < 5; i++) sim.step();
    sim.step([{ type: 'PAUSE' }]);
    const c = sim.snapshot().weather.countdownSec;
    for (let i = 0; i < 20; i++) sim.step();
    expect(sim.snapshot().weather.countdownSec).toBe(c);
  });

  it('is deterministic: same inputs give the same state hash', () => {
    hoisted.script = (st, t) => {
      if (t === 1) readyCamp(st);
      st.player.pos = { x: 5, y: 5 };
    };
    const hashes = [0, 1].map(() => {
      const sim = createSim({ level: LEVEL, balance: DEFAULT_BALANCE });
      for (let i = 0; i < 400; i++) sim.step();
      return sim.stateHash();
    });
    expect(hashes[0]).toBe(hashes[1]);
  });
});
