// Level data validator (spec 11.8): accepts the authored levels, rejects each class of defect.
import { describe, expect, it } from 'vitest';
import type { LevelData } from '../../src/contracts';
import { reachableTiles, resourceBudget, validateLevel, type LevelIssueCode } from '../../src/content/validate-level';
import { LEVEL_1 } from '../../src/data/level1';
import { LEVEL_2 } from '../../src/data/level2';

const codes = (l: LevelData): LevelIssueCode[] => validateLevel(l).map((i) => i.code);
const withEntities = (l: LevelData, f: (e: LevelData['entities']) => LevelData['entities']): LevelData => ({ ...l, entities: f(l.entities) });

describe('validateLevel accepts authored levels', () => {
  it('Level 1 has no issues', () => expect(validateLevel(LEVEL_1)).toEqual([]));
  it('Level 2 has no issues', () => expect(validateLevel(LEVEL_2)).toEqual([]));
});

describe('validateLevel rejects defects', () => {
  it('duplicate ids', () => {
    const l = withEntities(LEVEL_2, (e) => [...e, e[1]!]);
    expect(codes(l)).toContain('duplicate-id');
  });

  it('id clash between a pad and an objective', () => {
    const l: LevelData = { ...LEVEL_2, pads: LEVEL_2.pads.map((p, i) => (i === 0 ? { ...p, id: 'obj-furnace' } : p)) };
    expect(codes(l)).toContain('duplicate-id');
  });

  it('objects outside map bounds', () => {
    const l = withEntities(LEVEL_2, (e) => [...e, { kind: 'resource', id: 'oob', x: 99, y: 3, resource: 'wood', amount: 1, mandatory: false }]);
    expect(codes(l)).toContain('out-of-bounds');
    expect(codes({ ...LEVEL_2, playerSpawn: { x: -1, y: 2 } })).toContain('out-of-bounds');
  });

  it('entities on blocked tiles', () => {
    const l = withEntities(LEVEL_2, (e) => [...e, { kind: 'resource', id: 'in-rock', x: 0.5, y: 5.5, resource: 'wood', amount: 1, mandatory: false }]);
    expect(codes(l)).toContain('blocked-tile');
  });

  it('unreachable mandatory survivor when the bridge pad no longer opens tiles', () => {
    const l: LevelData = { ...LEVEL_2, pads: LEVEL_2.pads.map((p) => (p.id === 'pad-bridge' ? { ...p, opensTiles: undefined } : p)) };
    const issues = validateLevel(l).filter((i) => i.code === 'unreachable');
    expect(issues.some((i) => i.message.includes('survivor-bruno'))).toBe(true);
  });

  it('missing build-pad and objective dependencies', () => {
    const l: LevelData = { ...LEVEL_2, pads: LEVEL_2.pads.map((p) => (p.id === 'pad-kitchen-1' ? { ...p, requires: ['pad-nope'] } : p)) };
    expect(codes(l)).toContain('missing-dependency');
    const o: LevelData = { ...LEVEL_2, completionObjectives: [...LEVEL_2.completionObjectives, 'obj-nope'] };
    expect(codes(o)).toContain('missing-dependency');
  });

  it('pad levels must not skip a predecessor', () => {
    const l: LevelData = { ...LEVEL_2, pads: LEVEL_2.pads.filter((p) => p.id !== 'pad-workshop-1') };
    expect(codes(l)).toContain('missing-dependency');
  });

  it('objective and pad cycles', () => {
    const l: LevelData = {
      ...LEVEL_2,
      objectives: LEVEL_2.objectives.map((o) => (o.id === 'obj-furnace' ? { ...o, prerequisites: ['obj-survive'] } : o)),
    };
    expect(codes(l)).toContain('cycle');
    const p: LevelData = { ...LEVEL_2, pads: LEVEL_2.pads.map((x) => (x.id === 'pad-furnace-1' ? { ...x, requires: ['pad-workshop-1'] } : x)) };
    expect(codes(p)).toContain('cycle');
  });

  it('insufficient resources once the 15% margin is applied', () => {
    // Exactly enough (27 wood) is not enough: shrink wood supply to the bare need.
    const l = withEntities(LEVEL_2, (es) => es.map((e) => (e.kind === 'resource' && e.id === 'wood-s-far' ? { ...e, mandatory: false } : e)));
    const issues = validateLevel(l).filter((i) => i.code === 'resource-margin');
    expect(issues.some((i) => i.message.startsWith('wood'))).toBe(true);
    const budget = resourceBudget(LEVEL_2, reachableTiles(LEVEL_2, LEVEL_2.playerSpawn));
    for (const r of ['wood', 'coal', 'food', 'scrap'] as const) expect(budget.supply[r]).toBeGreaterThanOrEqual(budget.needed[r] * 1.15);
  });

  it('resources reachable only across a blocked bridge do not count as supply', () => {
    const l: LevelData = { ...LEVEL_2, pads: LEVEL_2.pads.map((p) => (p.id === 'pad-bridge' ? { ...p, opensTiles: undefined } : p)) };
    const b = resourceBudget(l, reachableTiles(l, l.playerSpawn));
    const full = resourceBudget(LEVEL_2, reachableTiles(LEVEL_2, LEVEL_2.playerSpawn));
    expect(b.supply.wood).toBeLessThan(full.supply.wood);
  });

  it('unknown localisation and event keys', () => {
    const l: LevelData = { ...LEVEL_2, nameKey: 'level.nope', objectives: LEVEL_2.objectives.map((o) => (o.id === 'obj-meals' ? { ...o, labelKey: 'obj.nope' } : o)) };
    expect(validateLevel(l).filter((i) => i.code === 'unknown-key').length).toBeGreaterThanOrEqual(2);
    const t: LevelData = { ...LEVEL_2, tutorials: [{ id: 't', textKey: 'tut2.cook', completeOn: 'NotAnEvent' as never }] };
    expect(codes(t)).toContain('unknown-key');
  });

  it('bad dimensions, weather range and opensTiles targets', () => {
    expect(codes({ ...LEVEL_2, collision: LEVEL_2.collision.slice(1) })).toContain('dimensions');
    expect(codes({ ...LEVEL_2, weather: { ...LEVEL_2.weather, blizzardSec: 90 } })).toContain('invalid-weather');
    const l: LevelData = { ...LEVEL_2, pads: LEVEL_2.pads.map((p) => (p.id === 'pad-bridge' ? { ...p, opensTiles: [{ x: 3, y: 10 }] } : p)) };
    expect(codes(l)).toContain('blocked-tile');
  });
});
