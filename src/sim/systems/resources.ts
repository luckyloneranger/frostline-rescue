// OWNER: sim-terrain-resources
// Spec 5.5-5.7 and update-order step 5: automatic pickup of revealed resources up to carry
// capacity, capacity by workshop level, and the deposit transfer used by camp deposits.
// Every unit moves between exactly two places, so world + inventory + camp + spent is conserved.
// Contract types are reached through ../context and ../state: the purity check only allows
// single-level relative imports from src/sim (see docs/contract-requests/sim-terrain-resources.md).
import type { SimSystem, SystemContext } from '../context';
import { solidsOf, touches, type Solid } from '../footprints';
import { stepHazards } from '../hazards';
import { stepPortableHeaters } from '../portable-heater';
import { sledCapacityBonus, tryAttachSled } from '../sled';
import type { GameState, ResourceNodeState } from '../state';

type BalanceConfig = SystemContext['balance'];
type ResourceBag = GameState['player']['inventory'];
type ResourceType = ResourceNodeState['resource'];
/** Mirrors RESOURCE_TYPES in src/contracts/common.ts (same order). */
const RESOURCE_TYPES: readonly ResourceType[] = ['wood', 'coal', 'food', 'scrap'];

/** Units carried (every resource costs 1 capacity unit, spec 5.6). */
export function carriedTotal(inventory: ResourceBag): number {
  let t = 0;
  for (const r of RESOURCE_TYPES) t += inventory[r] ?? 0;
  return t;
}

/** Carry capacity for a workshop level (0 = no workshop); never below the starting capacity. */
export function capacityForWorkshop(balance: BalanceConfig, workshopLevel: number): number {
  const table = balance.player.capacityByWorkshop;
  const idx = Math.max(0, Math.min(table.length - 1, workshopLevel));
  return Math.max(balance.player.startCapacity, table[idx] ?? balance.player.startCapacity);
}

/** Capacity currently in force: the higher of stored capacity and the workshop table. */
export function effectiveCapacity(state: GameState, balance: BalanceConfig): number {
  return Math.max(state.player.capacity, capacityForWorkshop(balance, state.camp.buildings.workshop));
}

/** Pickup reach: player circle touching the resource's tile (walking over it). */
export function pickupReach(balance: BalanceConfig): number {
  return 0.5 + balance.player.collisionRadius;
}

/** Resource anchor: the centre of the tile it was authored on. */
export function resourceAnchor(node: ResourceNodeState): { x: number; y: number } {
  return { x: Math.floor(node.pos.x) + 0.5, y: Math.floor(node.pos.y) + 0.5 };
}

/** `solids`: a pile that a building or tent went up on is still picked up from beside it. */
export function isInPickupReach(state: GameState, balance: BalanceConfig, node: ResourceNodeState, solids: readonly Solid[] = []): boolean {
  const a = resourceAnchor(node);
  const p = state.player.pos;
  return Math.max(Math.abs(p.x - a.x), Math.abs(p.y - a.y)) <= pickupReach(balance) || touches(solids, a, p, balance.player.collisionRadius);
}

/**
 * Move up to `requested` units from a node into the inventory, bounded by free capacity.
 * Returns the amount actually moved. No units are created or lost.
 */
export function collectFromNode(state: GameState, node: ResourceNodeState, capacity: number): number {
  const free = Math.max(0, capacity - carriedTotal(state.player.inventory));
  const amount = Math.min(free, Math.max(0, node.remaining));
  if (amount <= 0) return 0;
  node.remaining -= amount;
  const r: ResourceType = node.resource;
  state.player.inventory[r] = (state.player.inventory[r] ?? 0) + amount;
  return amount;
}

/**
 * Transfer the whole inventory into camp storage (spec 5.7). Timing (0.4 s in the inner warm
 * zone) is owned by the deposit system; this is the exact, reconciling transfer.
 * Returns the deposited bag (only non-zero entries); inventory is emptied.
 */
export function depositInventory(state: GameState): ResourceBag {
  const moved: ResourceBag = {};
  for (const r of RESOURCE_TYPES) {
    const n = state.player.inventory[r] ?? 0;
    if (n <= 0) continue;
    moved[r] = n;
    state.camp.storage[r] = (state.camp.storage[r] ?? 0) + n;
  }
  state.player.inventory = {};
  return moved;
}

/** Capacity including the P1 sled bonus (equal to effectiveCapacity when no sled is attached). */
export function carryCapacity(state: GameState, balance: BalanceConfig): number {
  return effectiveCapacity(state, balance) + sledCapacityBonus(state, balance);
}

/**
 * Step 5: resolve pickups up to capacity. Nodes are processed in id order for determinism.
 * P1: the sled attaches here (walk onto it), so its capacity bonus applies on the same step.
 * `state.player.capacity` keeps the base capacity; the sled bonus is added on top.
 */
export const stepPickups: SimSystem = (state, ctx) => {
  const { balance } = ctx;
  if (tryAttachSled(state, ctx.level, balance)) ctx.emit({ type: 'SledAttached', sledId: ctx.level.sled?.id ?? 'sled' });
  stepPortableHeaters(state, ctx);
  stepHazards(state, ctx);
  state.player.capacity = effectiveCapacity(state, balance);
  const capacity = carryCapacity(state, balance);
  if (state.player.collapsed) return;
  const before = carriedTotal(state.player.inventory);
  if (before >= capacity) return;
  const solids = solidsOf(state, ctx.level);
  const nodes = state.resources
    .filter((n) => n.revealed && n.remaining > 0 && isInPickupReach(state, balance, n, solids))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const node of nodes) {
    const amount = collectFromNode(state, node, capacity);
    if (amount > 0) {
      ctx.emit({ type: 'ResourceCollected', entityId: node.id, resource: node.resource, amount, remaining: node.remaining });
    }
    if (carriedTotal(state.player.inventory) >= capacity) break;
  }
  if (carriedTotal(state.player.inventory) >= capacity) ctx.emit({ type: 'InventoryFull' });
};
