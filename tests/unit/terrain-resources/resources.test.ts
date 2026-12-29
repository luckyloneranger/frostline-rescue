import { describe, expect, it } from 'vitest';
import { RESOURCE_TYPES, type DomainEvent, type ResourceBag } from '../../../src/contracts';
import {
  capacityForWorkshop,
  carriedTotal,
  depositInventory,
  effectiveCapacity,
  stepPickups,
} from '../../../src/sim/systems/resources';
import { stepMovement, stepReveal, stepSnowClearing } from '../../../src/sim/systems/terrain';
import { serializeState } from '../../../src/sim/serialization';
import type { GameState } from '../../../src/sim/state';
import { BAL, harness, makeLevel, setIntent } from './helpers';

const ofType = <T extends DomainEvent['type']>(events: DomainEvent[], t: T) =>
  events.filter((e): e is Extract<DomainEvent, { type: T }> => e.type === t);

const sum = (bag: ResourceBag) => RESOURCE_TYPES.reduce((t, r) => t + (bag[r] ?? 0), 0);
function totalUnits(s: GameState): number {
  return s.resources.reduce((t, n) => t + n.remaining, 0) + sum(s.player.inventory) + sum(s.camp.storage) + sum(s.camp.spent);
}

describe('pickup and capacity (spec 5.5, FR-04)', () => {
  it('partial pickup: takes only up to capacity, leaves the rest on the ground, no loss or duplication', () => {
    const h = harness(makeLevel({ entities: [{ kind: 'resource', id: 'w', x: 5, y: 5, resource: 'wood', amount: 10, mandatory: true }] }));
    const before = totalUnits(h.state);
    h.run([stepReveal, stepPickups], 5);
    expect(h.state.player.inventory.wood).toBe(8);
    expect(h.state.resources[0]!.remaining).toBe(2);
    expect(totalUnits(h.state)).toBe(before);
    const col = ofType(h.events, 'ResourceCollected');
    expect(col).toHaveLength(1);
    expect(col[0]).toMatchObject({ entityId: 'w', resource: 'wood', amount: 8, remaining: 2 });
    expect(ofType(h.events, 'InventoryFull')).toHaveLength(1);
  });

  it('does not pick up unrevealed resources', () => {
    const h = harness(
      makeLevel({
        snow: Array.from({ length: 10 }, () => '1111111111'),
        entities: [{ kind: 'resource', id: 'w', x: 5, y: 5, resource: 'wood', amount: 3, mandatory: true }],
      }),
    );
    h.run([stepPickups], 5);
    expect(carriedTotal(h.state.player.inventory)).toBe(0);
  });

  it('does not pick up out-of-reach resources', () => {
    const h = harness(makeLevel({ entities: [{ kind: 'resource', id: 'w', x: 8, y: 5, resource: 'wood', amount: 3, mandatory: true }] }));
    h.run([stepReveal, stepPickups], 5);
    expect(carriedTotal(h.state.player.inventory)).toBe(0);
    expect(h.state.resources[0]!.remaining).toBe(3);
  });

  it('walking over a resource collects it', () => {
    const h = harness(makeLevel({ playerSpawn: { x: 2.5, y: 5.5 }, entities: [{ kind: 'resource', id: 'c', x: 6, y: 5, resource: 'coal', amount: 3, mandatory: true }] }));
    setIntent(h.state, 1, 0);
    h.run([stepMovement, stepSnowClearing, stepReveal, stepPickups], 30);
    expect(h.state.player.inventory.coal).toBe(3);
    expect(h.state.resources[0]!.remaining).toBe(0);
    expect(ofType(h.events, 'InventoryFull')).toHaveLength(0);
  });

  it('collects overlapping nodes in id order until full', () => {
    const h = harness(
      makeLevel({
        entities: [
          { kind: 'resource', id: 'b-food', x: 5, y: 5, resource: 'food', amount: 6, mandatory: false },
          { kind: 'resource', id: 'a-scrap', x: 5, y: 5, resource: 'scrap', amount: 5, mandatory: false },
        ],
      }),
    );
    h.run([stepReveal, stepPickups], 3);
    expect(h.state.player.inventory).toEqual({ scrap: 5, food: 3 });
    expect(ofType(h.events, 'ResourceCollected').map((e) => e.entityId)).toEqual(['a-scrap', 'b-food']);
    expect(ofType(h.events, 'InventoryFull')).toHaveLength(1);
  });

  it('does nothing while full and does not re-announce full every tick', () => {
    const h = harness(makeLevel({ entities: [{ kind: 'resource', id: 'w', x: 5, y: 5, resource: 'wood', amount: 20, mandatory: true }] }));
    h.run([stepReveal, stepPickups], 20);
    expect(ofType(h.events, 'ResourceCollected')).toHaveLength(1);
    expect(ofType(h.events, 'InventoryFull')).toHaveLength(1);
  });

  it('a collapsed player does not pick up', () => {
    const h = harness(makeLevel({ entities: [{ kind: 'resource', id: 'w', x: 5, y: 5, resource: 'wood', amount: 3, mandatory: true }] }));
    h.state.player.collapsed = true;
    h.run([stepReveal, stepPickups], 3);
    expect(carriedTotal(h.state.player.inventory)).toBe(0);
  });

  it('capacity follows the workshop table (start 8, Workshop 2 => 12)', () => {
    expect(capacityForWorkshop(BAL, 0)).toBe(8);
    expect(capacityForWorkshop(BAL, 1)).toBe(8);
    expect(capacityForWorkshop(BAL, 2)).toBe(12);
    expect(capacityForWorkshop(BAL, 99)).toBe(12);
    const h = harness(makeLevel({ entities: [{ kind: 'resource', id: 'w', x: 5, y: 5, resource: 'wood', amount: 20, mandatory: true }] }));
    h.state.camp.buildings.workshop = 2;
    expect(effectiveCapacity(h.state, BAL)).toBe(12);
    h.run([stepReveal, stepPickups], 2);
    expect(h.state.player.capacity).toBe(12);
    expect(h.state.player.inventory.wood).toBe(12);
  });
});

describe('deposit transfer (spec 5.7, FR-05)', () => {
  it('moves the whole inventory to camp storage and reconciles exactly', () => {
    const h = harness(makeLevel());
    h.state.player.inventory = { wood: 3, coal: 2, food: 0 };
    h.state.camp.storage = { wood: 1 };
    const before = totalUnits(h.state);
    const moved = depositInventory(h.state);
    expect(moved).toEqual({ wood: 3, coal: 2 });
    expect(h.state.player.inventory).toEqual({});
    expect(h.state.camp.storage).toEqual({ wood: 4, coal: 2 });
    expect(totalUnits(h.state)).toBe(before);
  });

  it('after a deposit the player can collect the remainder of a partially picked node', () => {
    const h = harness(makeLevel({ entities: [{ kind: 'resource', id: 'w', x: 5, y: 5, resource: 'wood', amount: 10, mandatory: true }] }));
    const before = totalUnits(h.state);
    h.run([stepReveal, stepPickups], 2);
    depositInventory(h.state);
    h.run([stepReveal, stepPickups], 2);
    expect(h.state.player.inventory.wood).toBe(2);
    expect(h.state.camp.storage.wood).toBe(8);
    expect(h.state.resources[0]!.remaining).toBe(0);
    expect(totalUnits(h.state)).toBe(before);
  });
});

describe('invariants and determinism', () => {
  const scenario = () =>
    makeLevel({
      width: 14,
      height: 8,
      collision: ['..............', '..............', '.....#........', '..............', '..............', '.........x....', '..............', '..............'],
      snow: ['33333333333333', '33332222222333', '33221111112233', '22111000011122', '22111000011122', '33221111112233', '33332222222333', '33333333333333'],
      playerSpawn: { x: 6.5, y: 3.5 },
      entities: [
        { kind: 'resource', id: 'wood-1', x: 2, y: 3, resource: 'wood', amount: 6, mandatory: true },
        { kind: 'resource', id: 'coal-1', x: 11, y: 4, resource: 'coal', amount: 4, mandatory: true },
        { kind: 'resource', id: 'food-1', x: 6, y: 1, resource: 'food', amount: 3, mandatory: true },
        { kind: 'survivor', id: 'surv-1', x: 12, y: 1, condition: 40, mandatory: true },
      ],
    });
  const script: [number, number, number][] = [
    [-1, 0, 80],
    [0, -1, 20],
    [1, 0.3, 60],
    [1, 0, 120],
    [0.4, -1, 60],
    [-0.7, 0.7, 40],
  ];
  const play = () => {
    const h = harness(scenario());
    const total = totalUnits(h.state);
    for (const [x, y, n] of script) {
      setIntent(h.state, x, y);
      for (let i = 0; i < n; i++) {
        h.run([stepMovement, stepSnowClearing, stepReveal, stepPickups], 1);
        expect(totalUnits(h.state)).toBe(total);
        expect(carriedTotal(h.state.player.inventory)).toBeLessThanOrEqual(h.state.player.capacity);
        expect(h.state.resources.every((r) => r.remaining >= 0)).toBe(true);
        expect([...h.state.snow].every((d) => d >= 0 && d <= 3)).toBe(true);
      }
    }
    return h;
  };

  it('conserves resources, respects capacity and depth bounds over a scripted run', () => {
    const h = play();
    expect(carriedTotal(h.state.player.inventory)).toBeGreaterThan(0);
  });

  it('identical inputs produce byte-identical state and events', () => {
    const a = play();
    const b = play();
    expect(serializeState(a.state)).toBe(serializeState(b.state));
    expect(JSON.stringify(a.events)).toBe(JSON.stringify(b.events));
  });
});
