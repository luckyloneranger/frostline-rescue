// P2 FR-17 environmental hazards: fragile ice and avalanche zones. Stages, warning and avoidance,
// determinism, checkpoint round trip, validator rules, HUD text and hash protection (owner: product).
import { describe, expect, it } from 'vitest';
import { LEVEL_SCHEMA_VERSION, SIM_TICK_MS, type DomainEvent, type GameAction, type LevelData, type Sim } from '../../../src/contracts';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { LEVELS } from '../../../src/content/levels';
import { validateLevel } from '../../../src/content/validate-level';
import { createSim } from '../../../src/sim';
import { iceStage } from '../../../src/sim/hazards';
import { cuesForSnapshot } from '../../../src/game/effects';
import { SOUNDS, soundsForSnapshot } from '../../../src/audio/plan';
import { buildHudModel } from '../../../src/ui/hud-model';
import { computeLayout, intersects } from '../../../src/ui/layout';

const BAL = DEFAULT_BALANCE;
const HZ = BAL.hazards!;
const DT = SIM_TICK_MS / 1000;
const east: GameAction = { type: 'MOVE', x: 1, y: 0 };
const west: GameAction = { type: 'MOVE', x: -1, y: 0 };
const stop: GameAction = { type: 'STOP_MOVE' };

function field(extra: Partial<LevelData> = {}): LevelData {
  const W = 20;
  const H = 12;
  return {
    schemaVersion: LEVEL_SCHEMA_VERSION,
    id: 'hazard-field',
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
    fragileIce: [{ id: 'ice-1', x: 5, y: 5 }],
    avalancheZones: [{ id: 'av-1', x: 10, y: 3, width: 3, height: 4 }],
    ...extra,
  };
}

/** Walk until the player's x passes `x` in the given direction (max 400 steps). */
function walkTo(sim: Sim, x: number, events: DomainEvent[] = []): void {
  const dir = sim.snapshot().player.position.x < x ? east : west;
  for (let i = 0; i < 400; i++) {
    const cur = sim.snapshot().player.position.x;
    if (dir === east ? cur >= x : cur <= x) break;
    events.push(...sim.step([dir]).events);
  }
  sim.step([stop]);
}

function wait(sim: Sim, ticks: number, events: DomainEvent[] = []): void {
  for (let i = 0; i < ticks; i++) events.push(...sim.step().events);
}

const iceOf = (sim: Sim) => sim.snapshot().hazards!.ice[0]!;

describe('fragile ice (FR-17a)', () => {
  it('stage helper: intact, cracked, critical (one crossing left), broken', () => {
    expect([0, 1, 2, 3, 4].map((n) => iceStage(n, 3))).toEqual(['intact', 'cracked', 'critical', 'broken', 'broken']);
    expect([0, 1, 2].map((n) => iceStage(n, 2))).toEqual(['intact', 'critical', 'broken']);
  });

  it('cracks stage by stage over repeated crossings and then breaks, blocking the tile', () => {
    const sim = createSim({ level: field(), balance: BAL });
    const events: DomainEvent[] = [];
    walkTo(sim, 4.5, events);
    expect(iceOf(sim).stage).toBe('intact');
    walkTo(sim, 7.5, events); // crossing 1
    expect(iceOf(sim)).toMatchObject({ stage: 'cracked', crossings: 1, crossingsLeft: 2 });
    walkTo(sim, 3.5, events); // crossing 2
    expect(iceOf(sim)).toMatchObject({ stage: 'critical', crossingsLeft: 1 });
    walkTo(sim, 7.5, events); // crossing 3
    expect(iceOf(sim)).toMatchObject({ stage: 'broken', crossingsLeft: 0 });
    const stages = events.filter((e) => e.type === 'IceStageChanged').map((e) => (e as { stage: string }).stage);
    expect(stages).toEqual(['cracked', 'critical', 'broken']);
    // The broken tile is now water: walking back west is blocked on the east side.
    walkTo(sim, 2.5);
    expect(sim.snapshot().player.position.x).toBeGreaterThan(6);
  });

  it('standing on ice never breaks it under the player, and walking around the ice costs nothing', () => {
    const sim = createSim({ level: field(), balance: BAL });
    walkTo(sim, 5.5); // on the ice tile
    wait(sim, 100);
    expect(iceOf(sim).stage).toBe('intact');
    const around = createSim({ level: field({ avalancheZones: [] }), balance: BAL });
    for (let i = 0; i < 60; i++) around.step([{ type: 'MOVE', x: 0, y: -1 }]);
    walkTo(around, 8.5);
    expect(iceOf(around).crossings).toBe(0);
    expect(around.checkpoint().data).not.toContain('"hazards"');
  });

  it('telegraphs every stage with a cue that has sound and a warning visual', () => {
    const sim = createSim({ level: field(), balance: BAL });
    walkTo(sim, 4.5);
    let snap = sim.snapshot();
    const cues: string[] = [];
    const sounds: string[] = [];
    for (let i = 0; i < 200; i++) {
      snap = sim.step([east]);
      for (const c of cuesForSnapshot(snap, { reducedParticles: true })) {
        cues.push(c.kind);
        expect(c.warning).toBe(true);
        expect(c.sound).not.toBeNull();
      }
      sounds.push(...soundsForSnapshot(snap));
      if (snap.player.position.x > 7) break;
    }
    expect(cues).toContain('ice-crack');
    expect(sounds.some((s) => s.includes('ice-crack'))).toBe(true);
    for (const name of ['ice-crack', 'ice-break', 'avalanche-warning', 'avalanche-fall'] as const) expect(SOUNDS[name].length).toBeGreaterThan(0);
  });
});

describe('avalanche zone (FR-17b)', () => {
  it('warns first, counts down and falls once after the warning time', () => {
    const sim = createSim({ level: field(), balance: BAL });
    const events: DomainEvent[] = [];
    expect(sim.snapshot().hazards!.avalanches[0]!.phase).toBe('idle');
    walkTo(sim, 5.5, events); // within the trigger radius
    expect(events.filter((e) => e.type === 'AvalancheWarning')).toHaveLength(1);
    const warn = sim.snapshot().hazards!.avalanches[0]!;
    expect(warn.phase).toBe('warning');
    expect(warn.remainingSec).toBeLessThanOrEqual(HZ.avalancheWarningSec);
    expect(warn.remainingSec).toBeGreaterThan(HZ.avalancheWarningSec - 3);
    expect(sim.snapshot().snow[4 * 20 + 11]).toBe(0); // nothing has fallen yet
    wait(sim, Math.round(HZ.avalancheWarningSec / DT) + 5, events);
    expect(events.filter((e) => e.type === 'AvalancheFell')).toHaveLength(1);
    const s = sim.snapshot();
    expect(s.hazards!.avalanches[0]!.phase).toBe('fallen');
    for (let y = 3; y < 7; y++) for (let x = 10; x < 13; x++) expect(s.snow[y * 20 + x]).toBe(HZ.avalancheSnowDepth);
    expect(s.snow[2 * 20 + 11]).toBe(0); // outside the zone is untouched
    wait(sim, 400, events);
    expect(events.filter((e) => e.type === 'AvalancheFell')).toHaveLength(1);
  });

  it('a player who stays outside is never hit; leaving during the warning avoids it', () => {
    const outside = createSim({ level: field(), balance: BAL });
    const e1: DomainEvent[] = [];
    walkTo(outside, 5.5, e1);
    wait(outside, 160, e1);
    expect(e1.find((e) => e.type === 'AvalancheFell')).toMatchObject({ buried: false });

    // Walk into the zone, then straight out the far side before the fall.
    const sim = createSim({ level: field(), balance: BAL });
    const e2: DomainEvent[] = [];
    walkTo(sim, 11.5, e2);
    const before = sim.snapshot().player.condition;
    expect(sim.snapshot().hazards!.avalanches[0]!.remainingSec).toBeGreaterThan(2);
    walkTo(sim, 14.5, e2);
    wait(sim, 160, e2);
    expect(e2.find((e) => e.type === 'AvalancheFell')).toMatchObject({ buried: false });
    expect(sim.snapshot().player.condition).toBeGreaterThanOrEqual(before);
  });

  it('a player who stays inside is buried: snow slows them and they lose condition but do not collapse', () => {
    const sim = createSim({ level: field(), balance: BAL });
    const events: DomainEvent[] = [];
    walkTo(sim, 11.5, events);
    let before = sim.snapshot().player.condition;
    for (let i = 0; i < 400 && !events.some((e) => e.type === 'AvalancheFell'); i++) {
      before = sim.snapshot().player.condition;
      events.push(...sim.step().events);
    }
    expect(events.find((e) => e.type === 'AvalancheFell')).toMatchObject({ buried: true });
    const after = sim.snapshot().player;
    expect(after.condition).toBeLessThan(before);
    expect(before - after.condition).toBeGreaterThanOrEqual(HZ.avalancheBuriedLoss - 1);
    expect(after.collapsed).toBe(false);
    expect(sim.snapshot().snow[4 * 20 + 11]).toBe(HZ.avalancheSnowDepth);
  });

  it('every warning cue has sound and a warning visual flag', () => {
    const sim = createSim({ level: field(), balance: BAL });
    const all: ReturnType<typeof cuesForSnapshot> = [];
    for (let i = 0; i < 400; i++) {
      const snap = sim.step(i < 30 ? [east] : [stop]);
      all.push(...cuesForSnapshot(snap, { reducedParticles: true }));
    }
    const kinds = all.map((c) => c.kind);
    expect(kinds).toContain('avalanche-warning');
    expect(kinds).toContain('avalanche-fall');
    for (const c of all) {
      expect(c.warning).toBe(true);
      expect(c.sound).not.toBeNull();
    }
  });
});

describe('hazards: determinism, checkpoints, hash protection', () => {
  const script = (i: number): GameAction[] => (i < 40 ? [east] : i < 90 ? [west] : i < 140 ? [east] : []);

  it('same actions give identical hashes, events and snapshots', () => {
    const a = createSim({ level: field(), balance: BAL });
    const b = createSim({ level: field(), balance: BAL });
    for (let i = 0; i < 400; i++) {
      const sa = a.step(script(i));
      const sb = b.step(script(i));
      expect(sa.events).toEqual(sb.events);
      expect(sa.hazards).toEqual(sb.hazards);
    }
    expect(a.stateHash()).toBe(b.stateHash());
  });

  it('checkpoint round trip mid-warning restores hazards and keeps replay identical', () => {
    const a = createSim({ level: field(), balance: BAL });
    for (let i = 0; i < 100; i++) a.step(script(i));
    expect(a.snapshot().hazards!.avalanches[0]!.phase).toBe('warning');
    const cp = a.checkpoint();
    expect(cp.data).toContain('"hazards"');
    const b = createSim({ level: field(), balance: BAL });
    b.restore(cp);
    expect(b.stateHash()).toBe(a.stateHash());
    expect(b.snapshot().hazards).toEqual(a.snapshot().hazards);
    for (let i = 100; i < 400; i++) {
      a.step(script(i));
      b.step(script(i));
    }
    expect(b.stateHash()).toBe(a.stateHash());
    expect(b.snapshot().hazards!.avalanches[0]!.phase).toBe('fallen');
  });

  it('a checkpoint taken after the ice broke still has water there after restore', () => {
    const a = createSim({ level: field(), balance: BAL });
    walkTo(a, 7.5);
    walkTo(a, 3.5);
    walkTo(a, 7.5);
    expect(iceOf(a).stage).toBe('broken');
    const b = createSim({ level: field(), balance: BAL });
    b.restore(a.checkpoint());
    walkTo(b, 2.5);
    expect(b.snapshot().player.position.x).toBeGreaterThan(6);
  });

  it('retry from checkpoint rewinds ice and avalanche progress', () => {
    const sim = createSim({ level: field(), balance: BAL });
    walkTo(sim, 7.5);
    const cp = sim.checkpoint();
    sim.restore(cp, cp);
    walkTo(sim, 3.5);
    expect(iceOf(sim).crossings).toBe(2);
    sim.step([{ type: 'RETRY_FROM_CHECKPOINT' }]);
    expect(iceOf(sim).crossings).toBe(1);
  });

  it('levels without hazards, and unused hazards, add no state, snapshot keys or checkpoint data', () => {
    // Level 4 authors hazards (P2 biome level); its hash protection is the hazard state created on first use.
    for (const level of LEVELS.filter((l) => !l.fragileIce && !l.avalancheZones)) {
      const sim = createSim({ level, balance: BAL });
      for (let i = 0; i < 40; i++) sim.step(i === 0 ? [east] : undefined);
      expect(sim.checkpoint().data).not.toContain('hazards');
      expect(sim.snapshot().hazards).toBeUndefined();
    }
    const far = createSim({ level: field({ avalancheZones: [{ id: 'av-far', x: 16, y: 8, width: 3, height: 3 }] }), balance: BAL });
    for (let i = 0; i < 20; i++) far.step();
    expect(far.checkpoint().data).not.toContain('"hazards"');
    const { hazards: _omit, ...rest } = BAL;
    const untuned = createSim({ level: field(), balance: rest });
    for (let i = 0; i < 40; i++) untuned.step([east]);
    expect(untuned.snapshot().hazards).toBeUndefined();
    expect(untuned.checkpoint().data).not.toContain('"hazards"');
  });
});

describe('hazards: validator', () => {
  const corridor = (): LevelData => {
    const W = 20;
    const rows = ['#'.repeat(W), '#'.repeat(W), '.'.repeat(W), '#'.repeat(W), '#'.repeat(W)];
    return field({
      width: W,
      height: 5,
      collision: rows,
      snow: Array.from({ length: 5 }, () => '0'.repeat(W)),
      playerSpawn: { x: 1.5, y: 2.5 },
      camp: { x: 18.5, y: 2.5 },
      cameraBounds: { x: 0, y: 0, width: W, height: 5 },
      fragileIce: [{ id: 'ice-c', x: 10, y: 2 }],
      avalancheZones: [],
    });
  };
  const hazardMsgs = (l: LevelData): string[] => validateLevel(l).map((i) => i.message).filter((m) => /ice|avalanche/i.test(m));

  it('accepts the field level', () => {
    expect(hazardMsgs(field({ camp: { x: 18.5, y: 10.5 } }))).toEqual([]);
  });

  it('rejects a camp that is only reachable over fragile ice, and ice off the ground or on the spawn', () => {
    expect(hazardMsgs(corridor()).join('|')).toContain('camp is only reachable over fragile ice');
    expect(hazardMsgs(field({ fragileIce: [{ id: 'ice-s', x: 2, y: 5 }] })).join('|')).toContain('spawn');
    expect(validateLevel(field({ fragileIce: [{ id: 'ice-o', x: 40, y: 5 }] })).map((i) => i.code)).toContain('out-of-bounds');
  });

  it('rejects zones that hold the spawn, a pad or the camp, leave the map, or are too wide to escape', () => {
    expect(hazardMsgs(field({ avalancheZones: [{ id: 'av-s', x: 1, y: 4, width: 3, height: 3 }] })).join('|')).toContain('playerSpawn');
    expect(validateLevel(field({ avalancheZones: [{ id: 'av-o', x: 18, y: 10, width: 4, height: 4 }] })).map((i) => i.code)).toContain('out-of-bounds');
    expect(hazardMsgs(field({ avalancheZones: [{ id: 'av-w', x: 8, y: 0, width: 12, height: 12 }] })).join('|')).toContain('too wide');
    expect(validateLevel(field({ fragileIce: [{ id: 'dup', x: 5, y: 5 }], avalancheZones: [{ id: 'dup', x: 10, y: 3, width: 3, height: 4 }] })).map((i) => i.code)).toContain('duplicate-id');
  });
});

describe('hazards: HUD text and layout', () => {
  it('shows the avalanche countdown, then cracked and critical ice warnings with an icon-bearing chip', () => {
    const sim = createSim({ level: field(), balance: BAL });
    expect(buildHudModel(sim.snapshot()).hazard).toBeNull();
    walkTo(sim, 5.5);
    const warn = buildHudModel(sim.snapshot()).hazard!;
    expect(warn.state).toBe('avalanche');
    expect(warn.text).toMatch(/Avalanche in \d+s/);
    const ice = createSim({ level: field({ avalancheZones: [] }), balance: BAL });
    walkTo(ice, 7.5);
    walkTo(ice, 5.9);
    expect(buildHudModel(ice.snapshot()).hazard).toMatchObject({ state: 'ice-cracked' });
    walkTo(ice, 7.5);
    walkTo(ice, 6.5);
    const crit = buildHudModel(ice.snapshot()).hazard!;
    expect(crit.state).toBe('ice-critical');
    expect(crit.text).toBe('Ice about to break. Do not cross.');
  });

  it('announces the hazard events for screen readers', () => {
    const sim = createSim({ level: field(), balance: BAL });
    const all: string[] = [];
    for (let i = 0; i < 300; i++) all.push(...buildHudModel(sim.step(i < 50 ? [east] : [stop])).announcements);
    expect(all.join(' ')).toMatch(/Avalanche warning/);
    expect(all.join(' ')).toMatch(/avalanche fell|caught in the avalanche/i);
  });

  it('the hazard chip slot does not overlap the other HUD regions', () => {
    const l = computeLayout({ forecastVisible: true, objectiveHasProgress: true, fuelHint: true });
    for (const k of ['heater', 'sled', 'contextAction', 'condition', 'capacity', 'playerSafe', 'counters', 'pause', 'objective', 'forecast'] as const) {
      expect(intersects(l.hazard, l[k])).toBe(false);
    }
  });
});
