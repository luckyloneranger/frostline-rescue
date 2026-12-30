// Constant cold, blackouts, freezing survivors, the coal safety net and the upgrade choice.
import { describe, expect, it } from 'vitest';
import type { DomainEvent, GameAction, LevelData, Sim } from '../../../src/contracts';
import { UPGRADE_IDS } from '../../../src/contracts';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { LEVEL_1 } from '../../../src/data/level1';
import { createSim } from '../../../src/sim';
import { hashString } from '../../../src/sim/serialization';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = Record<string, any>;
const make = (level: LevelData = LEVEL_1): Sim => createSim({ level, balance: DEFAULT_BALANCE });
function edit(sim: Sim, fn: (s: Raw) => void): void {
  const cp = sim.checkpoint();
  const raw = JSON.parse(cp.data) as Raw;
  fn(raw);
  const data = JSON.stringify(raw);
  sim.restore({ ...cp, data, hash: hashString(data) });
}
function run(sim: Sim, sec: number, first: GameAction[] = []): DomainEvent[] {
  const out: DomainEvent[] = [];
  for (let i = 0; i < Math.round(sec * 20); i++) out.push(...sim.step(i === 0 ? first : []).events);
  return out;
}
const FAR = { x: 9.5, y: 14.5 };
const COLD = DEFAULT_BALANCE.exposure!;
const awayAt = (sim: Sim, more: (s: Raw) => void = () => {}): void => edit(sim, (s) => { s.player.pos = { ...FAR }; more(s); });

describe('body heat', () => {
  it('drains away from the fire in calm weather and comes back beside it', () => {
    const sim = make();
    awayAt(sim);
    run(sim, 4);
    expect(sim.snapshot().player.condition).toBeCloseTo(100 - COLD.playerLossPerSec * LEVEL_1.exposure! * 4, 3);
    expect(sim.snapshot().cold).toEqual({ losing: true, danger: false });
    edit(sim, (s) => { s.player.pos = { x: LEVEL_1.camp.x, y: LEVEL_1.camp.y + 1 }; });
    run(sim, 4);
    expect(sim.snapshot().player.condition).toBe(100);
    expect(sim.snapshot().cold?.losing).toBe(false);
  });

  it('never drains on a level that does not ask for it', () => {
    const { exposure: _e, upgrades: _u, ...plain } = LEVEL_1;
    const sim = make(plain);
    awayAt(sim);
    run(sim, 10);
    expect(sim.snapshot().player.condition).toBe(100);
    expect(sim.snapshot()).not.toHaveProperty('cold');
    expect(sim.snapshot()).not.toHaveProperty('upgrades');
    expect(sim.snapshot().survivors.every((s) => s.freeze === undefined)).toBe(true);
  });

  it('still warms at a furnace that ran out of coal in calm weather', () => {
    const sim = make();
    edit(sim, (s) => {
      s.camp.buildings.furnace = 1;
      s.camp.pads[0].built = true;
      s.camp.fuelOutTicks = 9999;
      s.player.condition = 20;
      s.player.pos = { x: LEVEL_1.camp.x, y: LEVEL_1.camp.y + 1 };
    });
    run(sim, 2);
    expect(sim.snapshot().player.condition).toBeGreaterThan(30);
  });

  it('a blackout brings the player home and leaves the load where they fell, with nothing lost', () => {
    const sim = make();
    awayAt(sim, (s) => { s.player.condition = 1; s.player.inventory = { wood: 3, coal: 2 }; });
    const ev = run(sim, 1 + COLD.blackoutSec + 0.2);
    expect(ev.map((e) => e.type)).toEqual(expect.arrayContaining(['PlayerCollapsed', 'PlayerCarriedHome']));
    const s = sim.snapshot();
    expect(s.player.collapsed).toBe(false);
    expect(s.player.carried).toBe(0);
    expect(Math.hypot(s.player.position.x - LEVEL_1.camp.x, s.player.position.y - LEVEL_1.camp.y)).toBeLessThan(1.5);
    const dropped = s.resources.filter((r) => r.id.startsWith('drop-'));
    expect(dropped.map((r) => [r.resource, r.remaining])).toEqual([['wood', 3], ['coal', 2]]);
    // Walking back over it picks everything up again.
    awayAt(sim);
    run(sim, 0.2);
    expect(sim.snapshot().player.inventory).toMatchObject({ wood: 3, coal: 2 });
  });

  it('nobody can go out in the storm, so a blackout there lasts', () => {
    const sim = make();
    awayAt(sim, (s) => { s.player.condition = 1; s.phase = 'blizzard'; s.weather = { stage: 'blizzard', ticksRemaining: 600 }; });
    const types = run(sim, 6).map((e) => e.type);
    expect(types).toContain('PlayerCollapsed');
    expect(types).not.toContain('PlayerCarriedHome');
  });
});

describe('freezing survivors', () => {
  const tomas = (sim: Sim) => sim.snapshot().survivors.find((s) => s.id === 'survivor-tomas')!;
  const mara = (sim: Sim) => sim.snapshot().survivors.find((s) => s.id === 'survivor-mara')!;

  it('starts when they call for help, not before', () => {
    const sim = make();
    run(sim, 5);
    expect(tomas(sim).freeze!.left).toBeLessThan(1);
    expect(mara(sim).condition).toBe(40); // silent until the furnace is lit
    expect(mara(sim).freeze).toBeUndefined();
  });

  it('a frozen survivor is saved by staying three times as long, and counts as reached too late', () => {
    const sim = make();
    edit(sim, (s) => { s.survivors.find((x: Raw) => x.id === 'survivor-tomas').condition = 0.01; });
    expect(run(sim, 0.2).some((e) => e.type === 'SurvivorFroze')).toBe(true);
    expect(tomas(sim).freeze).toEqual({ left: 0, frozen: true });
    edit(sim, (s) => { s.snow = { __u8: s.snow.__u8.replace(/./g, '0') }; s.player.pos = { x: 3.5, y: 15.2 }; });
    const hold = DEFAULT_BALANCE.rescue.warmHoldSec;
    run(sim, hold * 2);
    expect(tomas(sim).status).toBe('warming');
    run(sim, hold * COLD.frozenHoldFactor - hold * 2 + 0.3);
    expect(tomas(sim).status).toBe('following');
    expect(tomas(sim).reachedTooLate).toBe(true);
    expect(tomas(sim).freeze).toBeUndefined();
  });

  it('walking off mid-thaw leaves them frozen and waiting, not collapsed', () => {
    const sim = make();
    edit(sim, (s) => {
      Object.assign(s.survivors.find((x: Raw) => x.id === 'survivor-tomas'), { status: 'warming', froze: 'ice', condition: 0, timerTicks: 20 });
    });
    run(sim, 0.1);
    expect(tomas(sim).status).toBe('stranded');
  });
});

describe('coal safety net', () => {
  const lit = (sim: Sim, coal: number) => edit(sim, (s) => {
    s.camp.buildings.furnace = 1;
    s.camp.pads[0].built = true;
    s.camp.fuel = 5;
    s.camp.storage = { coal };
    for (const r of s.resources) if (r.resource === 'coal') r.remaining = 0;
  });
  it('digs up coal by the camp only once the map holds less than the level still needs', () => {
    const rich = make();
    lit(rich, 6);
    expect(run(rich, 1).some((e) => e.type === 'CoalDugUp')).toBe(false);
    const poor = make();
    lit(poor, 0);
    const dug = run(poor, 1).filter((e) => e.type === 'CoalDugUp');
    expect(dug).toHaveLength(1);
    expect(poor.snapshot().resources.filter((r) => r.id.startsWith('dug-') && r.revealed && r.remaining >= 4)).toHaveLength(1);
  });
});

describe('upgrade choice', () => {
  const offered = (): Sim => {
    const sim = make();
    edit(sim, (s) => { s.camp.storage = { wood: 4, coal: 2 }; s.player.pos = { x: 7.5, y: 20 }; });
    run(sim, 4);
    return sim;
  };

  it('holds the world until one of three is picked, then applies it', () => {
    const sim = offered();
    const offer = sim.snapshot().upgrades!.offer!;
    expect(new Set(offer).size).toBe(3);
    const tick = sim.snapshot().tick;
    run(sim, 2);
    expect(sim.snapshot().tick).toBe(tick);
    const other = UPGRADE_IDS.find((u) => !offer.includes(u))!;
    expect(sim.enqueue({ type: 'CHOOSE_UPGRADE', upgrade: other }).ok).toBe(false);
    run(sim, 0.1, [{ type: 'CHOOSE_UPGRADE', upgrade: offer[0]! }]);
    expect(sim.snapshot().tick).toBeGreaterThan(tick);
    expect(sim.snapshot().upgrades).toEqual({ owned: [offer[0]], offer: null });
  });

  it('every upgrade does what its card says', () => {
    const owned = (id: string): Sim => {
      const sim = make();
      edit(sim, (s) => { s.upgrades = { owned: [id], offer: [], pending: 0 }; s.player.pos = { ...FAR }; });
      return sim;
    };
    const coat = owned('coat');
    run(coat, 2);
    expect(100 - coat.snapshot().player.condition).toBeCloseTo(COLD.playerLossPerSec * 2 * 0.65, 3);
    const pack = owned('pack');
    run(pack, 0.1);
    expect(pack.snapshot().player.capacity).toBe(12);
    const walk = (sim: Sim): number => {
      run(sim, 0.1, [{ type: 'MOVE', x: 0, y: -1 }]);
      return FAR.y - sim.snapshot().player.position.y;
    };
    expect(walk(owned('boots'))).toBeGreaterThan(walk(owned('coat')));
  });

  it('survives a save, and a damaged save is refused', () => {
    const sim = offered();
    const other = make();
    other.restore(sim.checkpoint());
    expect(other.snapshot().upgrades).toEqual(sim.snapshot().upgrades);
    expect(() => edit(make(), (s) => { s.upgrades = { owned: ['jetpack'], offer: [], pending: 0 }; })).toThrow(/upgrades/);
  });
});
