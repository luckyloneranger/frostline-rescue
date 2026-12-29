import { describe, expect, it } from 'vitest';
import type { DomainEvent } from '../../../src/contracts';
import {
  integrateMovement,
  penetration,
  snowSpeedFactor,
  stepMovement,
  stepReveal,
  stepSnowClearing,
  tilesInClearArc,
} from '../../../src/sim/systems/terrain';
import { serializeState } from '../../../src/sim/serialization';
import { BAL, DT, harness, makeLevel, setIntent } from './helpers';

const rows = (h: number, w: number, ch: string) => Array.from({ length: h }, () => ch.repeat(w));
const ofType = <T extends DomainEvent['type']>(events: DomainEvent[], t: T) =>
  events.filter((e): e is Extract<DomainEvent, { type: T }> => e.type === t);

describe('movement (spec 5.3, FR-02)', () => {
  it('moves at base speed on cleared ground (within 5%)', () => {
    const h = harness(makeLevel({ width: 20, playerSpawn: { x: 2.5, y: 5.5 }, collision: rows(10, 20, '.'), snow: rows(10, 20, '0') }));
    setIntent(h.state, 1, 0);
    h.run([stepMovement], 20); // 1 second
    expect(Math.abs(h.state.player.pos.x - 2.5 - BAL.player.moveSpeed)).toBeLessThan(BAL.player.moveSpeed * 0.05);
    expect(h.state.player.pos.y).toBe(5.5);
  });

  it('deep snow (depth 3) slows to 35% = 1.05 tiles/sec (within 5%)', () => {
    const h = harness(makeLevel({ width: 20, playerSpawn: { x: 2.5, y: 5.5 }, collision: rows(10, 20, '.'), snow: rows(10, 20, '3') }));
    setIntent(h.state, 1, 0);
    h.run([stepMovement], 20);
    const moved = h.state.player.pos.x - 2.5;
    expect(Math.abs(moved - 1.05)).toBeLessThan(1.05 * 0.05);
  });

  it('snow speed factor is monotonic from 1.0 (depth 0) to 0.35 (depth 3)', () => {
    expect(snowSpeedFactor(0, BAL)).toBe(1);
    expect(snowSpeedFactor(3, BAL)).toBeCloseTo(0.35, 10);
    expect(snowSpeedFactor(1, BAL)).toBeGreaterThan(snowSpeedFactor(2, BAL));
    expect(snowSpeedFactor(2, BAL)).toBeGreaterThan(snowSpeedFactor(3, BAL));
  });

  it('applies the 10% warm-path bonus on cleared ground inside the warm zone', () => {
    const h = harness(makeLevel({ width: 20, playerSpawn: { x: 5, y: 5.5 }, camp: { x: 6, y: 5.5 }, collision: rows(10, 20, '.'), snow: rows(10, 20, '0') }));
    setIntent(h.state, 1, 0);
    h.run([stepMovement], 1);
    expect(h.state.player.pos.x - 5).toBeCloseTo(BAL.player.moveSpeed * (1 + BAL.player.warmPathBonus) * DT, 10);
  });

  it('normalises intent magnitude above 1', () => {
    const h = harness(makeLevel());
    h.state.player.intent = { x: 3, y: 4 };
    const next = integrateMovement(h.state, h.level, BAL, DT);
    expect(Math.hypot(next.x - 5.5, next.y - 5.5)).toBeCloseTo(BAL.player.moveSpeed * DT, 10);
  });

  for (const ch of ['#', '~', 'x'] as const) {
    it(`'${ch}' tiles block movement`, () => {
      const collision = rows(10, 10, '.').map((r) => r.slice(0, 7) + ch + r.slice(8));
      const h = harness(makeLevel({ collision }));
      setIntent(h.state, 1, 0);
      h.run([stepMovement], 60);
      expect(h.state.player.pos.x).toBeLessThanOrEqual(7 - BAL.player.collisionRadius + 1e-9);
      expect(h.state.player.pos.x).toBeGreaterThan(6.5);
      expect(penetration(h.level, h.state.player.pos, BAL.player.collisionRadius)).toBe(0);
    });
  }

  it('slides along a wall when moving diagonally into it', () => {
    const collision = rows(10, 10, '.').map((r) => r.slice(0, 7) + '#' + r.slice(8));
    const h = harness(makeLevel({ collision, playerSpawn: { x: 6.6, y: 2.5 } }));
    setIntent(h.state, 1, 1);
    h.run([stepMovement], 20);
    expect(h.state.player.pos.y).toBeGreaterThan(4);
    expect(h.state.player.pos.x).toBeLessThanOrEqual(7 - BAL.player.collisionRadius + 1e-9);
  });

  it('cannot leave the map bounds', () => {
    const h = harness(makeLevel({ playerSpawn: { x: 0.5, y: 0.5 } }));
    setIntent(h.state, -1, -1);
    h.run([stepMovement], 40);
    expect(h.state.player.pos.x).toBeGreaterThanOrEqual(BAL.player.collisionRadius - 1e-9);
    expect(h.state.player.pos.y).toBeGreaterThanOrEqual(BAL.player.collisionRadius - 1e-9);
  });

  it('never traps a player that starts overlapping a collider (can escape, cannot go deeper)', () => {
    // Narrow 1-tile corridor between rocks, player overlapping the right rock.
    const collision = rows(10, 10, '.').map((r) => r.slice(0, 4) + '#.#' + r.slice(7));
    const h = harness(makeLevel({ collision, playerSpawn: { x: 5.85, y: 5.5 } }));
    const startPen = penetration(h.level, h.state.player.pos, BAL.player.collisionRadius);
    expect(startPen).toBeGreaterThan(0);
    setIntent(h.state, 1, 0);
    h.run([stepMovement], 5);
    expect(h.state.player.pos.x).toBe(5.85); // deeper is refused
    setIntent(h.state, 0, 1);
    h.run([stepMovement], 20); // along the corridor is allowed
    expect(h.state.player.pos.y).toBeGreaterThan(6.5);
    setIntent(h.state, -1, 0);
    h.run([stepMovement], 5);
    expect(penetration(h.level, h.state.player.pos, BAL.player.collisionRadius)).toBe(0);
  });

  it('a collapsed player does not move', () => {
    const h = harness(makeLevel());
    h.state.player.collapsed = true;
    setIntent(h.state, 1, 0);
    h.run([stepMovement], 10);
    expect(h.state.player.pos).toEqual({ x: 5.5, y: 5.5 });
  });
});

describe('snow clearing (spec 5.4, FR-03)', () => {
  const deep = () => makeLevel({ snow: rows(10, 10, '3'), playerSpawn: { x: 5.5, y: 5.5 } });

  it('clears the facing tile 3 -> 0 at 10 pts/sec, 5 pts/layer (0.5 s per layer)', () => {
    const h = harness(deep());
    h.state.player.facing = { x: 0, y: 1 };
    const ahead = 6 * 10 + 5;
    h.run([stepSnowClearing], 9);
    expect(h.state.snow[ahead]).toBe(3);
    h.run([stepSnowClearing], 1);
    expect(h.state.snow[ahead]).toBe(2);
    h.run([stepSnowClearing], 20);
    expect(h.state.snow[ahead]).toBe(0);
    const reduced = ofType(h.events, 'SnowDepthReduced').filter((e) => e.x === 5 && e.y === 6);
    expect(reduced.map((e) => e.depth)).toEqual([2, 1, 0]);
    expect(h.state.player.clearProgress[String(ahead)]).toBeUndefined();
  });

  it('uses a forward arc: own tile, ahead and forward diagonals; not behind, sides or 2 ahead', () => {
    const lvl = deep();
    const tiles = tilesInClearArc(lvl, BAL, { x: 5.5, y: 5.5 }, { x: 0, y: 1 }).sort((a, b) => a - b);
    expect(tiles).toEqual([55, 64, 65, 66]);
  });

  it('arc follows facing direction', () => {
    const lvl = deep();
    const left = tilesInClearArc(lvl, BAL, { x: 5.5, y: 5.5 }, { x: -1, y: 0 }).sort((a, b) => a - b);
    expect(left).toEqual([44, 54, 55, 64]);
  });

  it('higher shovel level clears faster', () => {
    const a = harness(deep());
    const b = harness(deep());
    b.state.player.shovelLevel = 2;
    a.run([stepSnowClearing], 30);
    b.run([stepSnowClearing], 30);
    expect(a.state.snow[65]).toBe(0);
    const ta = ofType(a.events, 'SnowDepthReduced').find((e) => e.x === 5 && e.y === 6 && e.depth === 0)!.tick;
    const tb = ofType(b.events, 'SnowDepthReduced').find((e) => e.x === 5 && e.y === 6 && e.depth === 0)!.tick;
    expect(tb).toBeLessThan(ta);
  });

  it('does not clear solid tiles', () => {
    const collision = rows(10, 10, '.').map((r, y) => (y === 6 ? r.slice(0, 5) + '#' + r.slice(6) : r));
    const h = harness(makeLevel({ collision, snow: rows(10, 10, '3') }));
    h.run([stepSnowClearing], 40);
    expect(h.state.snow[65]).toBe(3);
  });

  it('a collapsed player does not clear', () => {
    const h = harness(deep());
    h.state.player.collapsed = true;
    h.run([stepSnowClearing], 40);
    expect([...h.state.snow].every((d) => d === 3)).toBe(true);
  });

  it('walking a deep-snow row and back takes every tile deterministically from 3 to 0, depth stays 0..3', () => {
    const run = () => {
      const h = harness(makeLevel({ width: 16, snow: rows(10, 16, '3'), collision: rows(10, 16, '.'), playerSpawn: { x: 1.5, y: 5.5 } }));
      let prev = Uint8Array.from(h.state.snow);
      for (let i = 0; i < 600; i++) {
        // First pass leaves a shallow trail; the return pass finishes it.
        if (i === 0) setIntent(h.state, 1, 0);
        if (i === 200) setIntent(h.state, -1, 0);
        h.run([stepMovement, stepSnowClearing, stepReveal], 1);
        if (i === 199) for (let x = 2; x <= 13; x++) expect(h.state.snow[5 * 16 + x]).toBeLessThan(3);
        for (let k = 0; k < prev.length; k++) {
          const d = h.state.snow[k]!;
          expect(d).toBeGreaterThanOrEqual(0);
          expect(d).toBeLessThanOrEqual(3);
          expect(d).toBeLessThanOrEqual(prev[k]!); // never increases while clearing
        }
        prev = Uint8Array.from(h.state.snow);
      }
      return h;
    };
    const h = run();
    for (let x = 2; x <= 13; x++) expect(h.state.snow[5 * 16 + x]).toBe(0);
    for (let x = 2; x <= 13; x++) {
      const seq = ofType(h.events, 'SnowDepthReduced').filter((e) => e.x === x && e.y === 5).map((e) => e.depth);
      expect(seq).toEqual([2, 1, 0]);
    }
    expect(serializeState(run().state)).toBe(serializeState(h.state));
  });
});

describe('reveal (spec 5.4)', () => {
  it('reveals a resource only at depth 0, emitting TileRevealed once', () => {
    const snow = rows(10, 10, '0').map((r, y) => (y === 6 ? r.slice(0, 5) + '2' + r.slice(6) : r));
    const h = harness(makeLevel({ snow, entities: [{ kind: 'resource', id: 'wood-a', x: 5, y: 6, resource: 'wood', amount: 3, mandatory: true }] }));
    h.state.player.facing = { x: 0, y: 1 };
    h.run([stepSnowClearing, stepReveal], 10);
    expect(h.state.resources[0]!.revealed).toBe(false);
    h.run([stepSnowClearing, stepReveal], 10);
    expect(h.state.resources[0]!.revealed).toBe(true);
    h.run([stepSnowClearing, stepReveal], 10);
    const rev = ofType(h.events, 'TileRevealed');
    expect(rev).toHaveLength(1);
    expect(rev[0]).toMatchObject({ x: 5, y: 6, entityIds: ['wood-a'] });
  });

  it('reveals entities on initially clear tiles on the first step', () => {
    const h = harness(makeLevel({ entities: [{ kind: 'resource', id: 'c1', x: 1, y: 1, resource: 'coal', amount: 2, mandatory: true }] }));
    h.run([stepReveal], 1);
    expect(h.state.resources[0]!.revealed).toBe(true);
    expect(ofType(h.events, 'TileRevealed')[0]!.tick).toBe(1);
  });

  it('a revealed survivor becomes stranded and emits SurvivorFound once', () => {
    const h = harness(makeLevel({ entities: [{ kind: 'survivor', id: 's1', x: 2, y: 2, condition: 40, mandatory: true }] }));
    h.run([stepReveal], 5);
    expect(h.state.survivors[0]!.status).toBe('stranded');
    expect(ofType(h.events, 'SurvivorFound')).toHaveLength(1);
  });

  it('defers a survivor with signalAfter until the prerequisite pad is built', () => {
    const h = harness(
      makeLevel({
        entities: [{ kind: 'survivor', id: 's1', x: 2, y: 2, condition: 40, mandatory: true, signalAfter: 'pad-f' }],
        pads: [{ id: 'pad-f', building: 'furnace', level: 1, x: 8, y: 8, cost: { wood: 4, coal: 2 }, requires: [] }],
      }),
    );
    h.run([stepReveal], 5);
    expect(h.state.survivors[0]!.status).toBe('hidden');
    h.state.camp.pads[0]!.built = true;
    h.run([stepReveal], 1);
    expect(h.state.survivors[0]!.status).toBe('stranded');
    expect(ofType(h.events, 'SurvivorFound')).toHaveLength(1);
  });

  it('does not change survivors that are already past hidden', () => {
    const h = harness(makeLevel({ entities: [{ kind: 'survivor', id: 's1', x: 2, y: 2, condition: 40, mandatory: true }] }));
    h.state.survivors[0]!.status = 'following';
    h.run([stepReveal], 3);
    expect(h.state.survivors[0]!.status).toBe('following');
    expect(h.events).toHaveLength(0);
  });
});
