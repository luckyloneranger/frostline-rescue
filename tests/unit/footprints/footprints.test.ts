// Buildings are solid: footprints match the drawn models, never close off a map, and never trap anyone.
import { describe, expect, it } from 'vitest';
import type { GameAction, LevelData, SimSnapshot, Vec2 } from '../../../src/contracts';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { LEVELS } from '../../../src/content/levels';
import { createSim } from '../../../src/sim';
import { hashString } from '../../../src/sim/serialization';
import { clearance, LANE, slide, circle, solidsSeen, solidsWith, touches, type Solid } from '../../../src/sim/footprints';

type Sim = ReturnType<typeof createSim>;
const R = DEFAULT_BALANCE.player.collisionRadius;
const L1 = LEVELS[0]!;
const L4 = LEVELS[3]!;

/** Distance from a point to the nearest tile that is not open ground. */
function wall(level: LevelData, p: Vec2): number {
  let best = Infinity;
  for (let y = Math.floor(p.y) - 1; y <= Math.floor(p.y) + 1; y++) for (let x = Math.floor(p.x) - 1; x <= Math.floor(p.x) + 1; x++) {
    if (level.collision[y]?.[x] === '.') continue;
    best = Math.min(best, Math.hypot(p.x - Math.max(x, Math.min(p.x, x + 1)), p.y - Math.max(y, Math.min(p.y, y + 1))));
  }
  return best;
}

/** A sim with some state changed, as if loaded from a save. */
function simWith(level: LevelData, change: (raw: Record<string, any>) => void): Sim {
  const sim = createSim({ level, balance: DEFAULT_BALANCE });
  const cp = sim.checkpoint();
  const raw = JSON.parse(cp.data);
  change(raw);
  const data = JSON.stringify(raw);
  sim.restore({ ...cp, data, hash: hashString(data) });
  return sim;
}
const built = (raw: Record<string, any>, ...ids: string[]): void => {
  for (const p of raw.camp.pads) if (ids.includes(p.id)) p.built = true;
};
const furnace = (raw: Record<string, any>, level = 1): void => {
  raw.camp.buildings.furnace = level;
  raw.camp.fuel = 5;
  built(raw, 'pad-furnace-1');
};
const run = (sim: Sim, n: number, act: (s: SimSnapshot) => GameAction[] = () => []): SimSnapshot => {
  let s = sim.snapshot();
  for (let i = 0; i < n; i++) s = sim.step(act(s));
  return s;
};

describe('footprints on every level', () => {
  const stages = (l: LevelData): (readonly Solid[])[] => [
    solidsWith(l, () => false, 0),
    ...l.pads.map((p) => solidsWith(l, (id) => id === p.id, 2)),
    solidsWith(l, () => true, 9),
  ];

  it.each(LEVELS.map((l) => [l.id, l] as const))('%s: everything stays reachable, with a lane at every wall', (_id, level) => {
    const open = level.pads.flatMap((p) => p.opensTiles ?? []);
    const bridged = { ...level, collision: level.collision.map((row, y) => [...row].map((c, x) => (open.some((t) => t.x === x && t.y === y) ? '.' : c)).join('')) };
    for (const solids of stages(level)) {
      for (const s of solids) for (let a = 0; a < 64; a++) {
        // Walk out from the middle to the outline, then look for a wall.
        const [c, n] = [Math.cos((a / 32) * Math.PI), Math.sin((a / 32) * Math.PI)];
        let k = 0;
        while (clearance([s], { x: s.x + c * k, y: s.y + n * k }) < 0) k += 0.01;
        expect(wall(level, { x: s.x + c * k, y: s.y + n * k }), `${s.id} leaves room`).toBeGreaterThan(LANE - 0.03);
      }
      // Flood the places the middle of the player can be, ten to a tile.
      const N = 10;
      const W = level.width * N;
      const at = (i: number): Vec2 => ({ x: ((i % W) + 0.5) / N, y: (Math.floor(i / W) + 0.5) / N });
      const flood = (list: readonly Solid[]): Uint8Array => {
        const seen = new Uint8Array(W * level.height * N);
        // From where the level starts, or beside what has been built there since.
        let y = level.playerSpawn.y;
        while (clearance(list, { x: level.playerSpawn.x, y }) < R) y += 1 / N;
        const start = Math.floor(y * N) * W + Math.floor(level.playerSpawn.x * N);
        seen[start] = 1;
        const queue = [start];
        for (let q = 0; q < queue.length; q++) for (const d of [1, -1, W, -W]) {
          const i = queue[q]! + d;
          if (seen[i] !== 0) continue;
          const p = at(i);
          if (wall(bridged, p) < R || clearance(list, p) < R) continue;
          seen[i] = 1;
          queue.push(i);
        }
        return seen;
      };
      const before = flood([]);
      const after = flood(solids);
      for (let i = 0; i < before.length; i++) if (before[i] && !after[i]) expect(clearance(solids, at(i)), `cut off at ${JSON.stringify(at(i))}`).toBeLessThan(R + 0.35);
      const near = (test: (p: Vec2) => boolean): boolean => after.some((v, i) => v === 1 && test(at(i)));
      for (const p of level.pads) expect(near((q) => Math.hypot(q.x - p.x, q.y - p.y) <= 1 || touches(solids, p, q, R)), p.id).toBe(true);
      for (const e of level.entities) {
        if (e.kind === 'resource') expect(near((q) => Math.max(Math.abs(q.x - e.x), Math.abs(q.y - e.y)) <= 0.8), e.id).toBe(true);
        if (e.kind === 'survivor') expect(near((q) => Math.hypot(q.x - e.x, q.y - e.y) <= 1), e.id).toBe(true);
      }
      if (level.sled) expect(near((q) => Math.hypot(q.x - level.sled!.x, q.y - level.sled!.y) <= 0.7)).toBe(true);
    }
  });

  it('shrinks to leave a lane, and is left out where there is no room at all', () => {
    const tight = (w: number): LevelData => ({ ...L1, width: w, height: 9, collision: ['#'.repeat(w), ...Array.from({ length: 7 }, () => `#${'.'.repeat(w - 2)}#`), '#'.repeat(w)], camp: { x: w / 2, y: 4.5 }, pads: [{ ...L1.pads[0]!, x: w / 2, y: 4.5 }], entities: [] });
    const on = (l: LevelData): Solid | undefined => solidsWith(l, () => true, 0).find((s) => s.id === l.pads[0]!.id);
    expect(on(tight(9))!.r).toBeCloseTo(0.89);
    expect(on(tight(5))!.r).toBeCloseTo(1.5 - LANE);
    expect(on(tight(3))).toBeUndefined();
  });
});

describe('sliding', () => {
  const hut = solidsWith(L1, (id) => id === 'pad-workshop-1', 0).filter((s) => s.id === 'pad-workshop-1');
  const c = hut[0]!;

  it('never lets anyone in, and keeps moving at any slant', () => {
    for (let a = 0; a < 40; a++) for (const slant of [0.15, 0.4, 0.8, 1.2]) for (const side of [-1, 1]) {
      const from = (a / 20) * Math.PI;
      let p: Vec2 = { x: c.x + Math.cos(from) * 2, y: c.y + Math.sin(from) * 2 };
      const dir = from + Math.PI + side * slant * 0.6;
      const [dx, dy] = [Math.cos(dir) * 0.15, Math.sin(dir) * 0.15];
      const start = p;
      for (let i = 0; i < 60; i++) {
        p = slide(hut, p, { x: p.x + dx, y: p.y + dy }, circle(R));
        expect(clearance(hut, p)).toBeGreaterThan(R - 1e-4);
      }
      // Straight at a flat wall stops there; any real slant gets past within three seconds.
      if (slant >= 0.8) expect((p.x - start.x) * Math.cos(dir) + (p.y - start.y) * Math.sin(dir)).toBeGreaterThan(4);
    }
  });
  it('does not jitter while leaning on a wall', () => {
    let p: Vec2 = { x: c.x + 0.05, y: c.y + 2 };
    for (let i = 0; i < 40; i++) p = slide(hut, p, { x: p.x, y: p.y - 0.15 }, circle(R));
    let turns = 0;
    let last = 0;
    for (let i = 0; i < 40; i++) {
      const q = slide(hut, p, { x: p.x, y: p.y - 0.15 }, circle(R));
      const d = q.x - p.x;
      if (d * last < -1e-9) turns += 1;
      last = d;
      p = q;
    }
    expect(turns).toBe(0);
  });
  it('people with somewhere to go find their way to the far side', () => {
    for (let a = 0; a < 24; a++) {
      const t = (a / 12) * Math.PI;
      let p: Vec2 = { x: c.x + Math.cos(t) * 1.8, y: c.y + Math.sin(t) * 1.8 };
      const goal = { x: c.x - Math.cos(t) * 1.8, y: c.y - Math.sin(t) * 1.8 };
      for (let i = 0; i < 60; i++) {
        const d = Math.hypot(goal.x - p.x, goal.y - p.y);
        if (d < 0.15) break;
        p = slide(hut, p, { x: p.x + ((goal.x - p.x) / d) * 0.15, y: p.y + ((goal.y - p.y) / d) * 0.15 }, circle(0.22), goal);
      }
      expect(Math.hypot(goal.x - p.x, goal.y - p.y)).toBeLessThan(0.2);
    }
  });
});

describe('the player and buildings', () => {
  it('is eased out when the building goes up where they stand, without a jump', () => {
    const { camp } = L1;
    const sim = simWith(L1, (raw) => {
      raw.camp.storage = { wood: 20, coal: 5 };
      raw.player.pos = { x: camp.x + 0.9, y: camp.y };
    });
    let was = sim.snapshot().player.position;
    let s = sim.snapshot();
    for (let i = 0; i < 60; i++) {
      s = sim.step([]);
      expect(Math.hypot(s.player.position.x - was.x, s.player.position.y - was.y)).toBeLessThan(0.13);
      was = s.player.position;
    }
    expect(s.camp.buildings.furnace).toBe(1);
    expect(clearance(solidsSeen(s, L1), was)).toBeGreaterThan(R - 1e-3);
  });
  it('an old save with the player inside the furnace lets them out, whatever they press', () => {
    for (let a = 0; a < 9; a++) for (const off of [0, 0.01, 0.5]) {
      const sim = simWith(L1, (raw) => {
        furnace(raw);
        raw.player.pos = { x: L1.camp.x + off, y: L1.camp.y };
      });
      const press: GameAction[] = a === 8 ? [] : [{ type: 'MOVE', x: Math.cos((a / 4) * Math.PI), y: Math.sin((a / 4) * Math.PI) }];
      const s = run(sim, 20, () => press);
      expect(clearance(solidsSeen(s, L1), s.player.position)).toBeGreaterThan(R - 1e-3);
    }
  });
  it('an upgrade on the same spot is confirmed from beside the furnace, on any side', () => {
    for (const [x, y] of [[0, 1.3], [0, -1.3], [1.3, 0], [-1.3, 0]] as const) {
      const sim = simWith(L4, (raw) => {
        furnace(raw);
        built(raw, 'pad-shelter-1');
        raw.camp.buildings.shelter = 1;
        for (const o of raw.objectives) o.complete = o.id !== 'obj-survive';
        raw.camp.storage = { wood: 30, coal: 30, scrap: 30, food: 9 };
        raw.player.pos = { x: L4.camp.x + x, y: L4.camp.y + y };
      });
      expect(run(sim, 60).camp.pads.find((p) => p.id === 'pad-furnace-2')!.state).toBe('built');
    }
  });
  it('feeding, depositing and warming work while leaning on the furnace', () => {
    const sim = simWith(L1, (raw) => {
      furnace(raw);
      raw.camp.storage = { coal: 3 };
      raw.player.inventory = { wood: 2 };
      raw.player.condition = 50;
      raw.player.pos = { x: L1.camp.x, y: L1.camp.y + 2 };
    });
    run(sim, 30, () => [{ type: 'MOVE', x: 0, y: -1 }]);
    const s = sim.step([{ type: 'CONTEXT_ACTION' }]);
    expect(s.camp.storage.wood).toBe(2);
    expect(s.camp.fuel).toBeGreaterThan(7);
    expect(s.player.condition).toBeGreaterThan(55);
  });
  it('someone led home to a cold furnace still arrives', () => {
    for (const lvl of [1, 2]) {
      const sim = simWith(L4, (raw) => {
        furnace(raw, lvl);
        if (lvl === 2) built(raw, 'pad-furnace-2');
        raw.camp.fuel = 0;
        raw.player.pos = { x: L4.camp.x, y: L4.camp.y + 1.35 };
        Object.assign(raw.survivors[0], { status: 'following', pos: { x: L4.camp.x, y: L4.camp.y + 3.4 } });
      });
      expect(run(sim, 30).survivors[0]!.status).toBe('resting');
    }
  });
  it('someone following walks round the furnace, and rests beside a building that goes up on them', () => {
    const sim = simWith(L1, (raw) => {
      furnace(raw);
      raw.camp.fuel = 0;
      raw.player.pos = { x: L1.camp.x, y: L1.camp.y + 3 };
      Object.assign(raw.survivors[0], { status: 'following', pos: { x: L1.camp.x, y: L1.camp.y - 2.6 } });
    });
    for (let i = 0; i < 60; i++) {
      const s = sim.step([]);
      expect(clearance(solidsSeen(s, L1), s.survivors[0]!.position)).toBeGreaterThan(0.21);
    }
    expect(sim.snapshot().survivors[0]!.status).toBe('resting');
  });
  it('a pile that a building went up on is picked up from beside it', () => {
    const sim = simWith(L1, (raw) => {
      furnace(raw);
      raw.resources.push({ id: 'drop-1-wood', pos: { ...L1.camp }, resource: 'wood', remaining: 3, revealed: true });
      raw.player.pos = { x: L1.camp.x, y: L1.camp.y + 1.3 };
    });
    expect(run(sim, 2).resources.find((r) => r.id === 'drop-1-wood')?.remaining ?? 0).toBe(0);
  });
  it('adds nothing to the saved state', () => {
    const keys = (v: unknown, at = ''): string[] => (v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v).flatMap(([k, q]) => [`${at}${k}`, ...keys(q, `${at}${k}.`)]) : []);
    const sim = createSim({ level: L1, balance: DEFAULT_BALANCE });
    const fresh = keys(JSON.parse(sim.checkpoint().data)).filter((k) => !k.includes('clearProgress'));
    run(sim, 40, () => [{ type: 'MOVE', x: 0, y: -1 }]);
    expect(keys(JSON.parse(sim.checkpoint().data)).filter((k) => !/clearProgress|rope/.test(k))).toEqual(fresh.filter((k) => !k.includes('rope')));
  });
});
