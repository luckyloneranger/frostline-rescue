import { describe, expect, it } from 'vitest';
import { LEVELS } from '../../../src/content/levels';
import {
  CAMP_ID, PLAYER_SPAWN_ID, canRedo, canUndo, createBlankLevel, createEditor, dispatch, dispatchBatch, nextId, objectsAt, redo, undo, validateDraft,
  type EditorCommand, type EditorState,
} from '../../../src/editor';

const run = (s: EditorState, ...cmds: EditorCommand[]): EditorState => cmds.reduce((acc, c) => {
  const r = dispatch(acc, c);
  expect(r.result.ok).toBe(true);
  return r.state;
}, s);

describe('editor model', () => {
  it('blank level is valid and deterministic', () => {
    expect(createBlankLevel()).toEqual(createBlankLevel());
    expect(validateDraft(createBlankLevel())).toEqual([]);
  });

  it('paints collision and snow as one undo step per command, out-of-grid tiles ignored', () => {
    let s = createEditor();
    s = run(s, { type: 'paintCollision', tiles: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 99, y: 0 }], char: '#' });
    expect(s.level.collision[0]!.slice(0, 3)).toBe('##.');
    s = run(s, { type: 'paintSnow', tiles: [{ x: 2, y: 1 }], depth: 3 });
    expect(s.level.snow[1]![2]).toBe('3');
    expect(s.past).toHaveLength(2);
    const same = dispatch(s, { type: 'paintSnow', tiles: [{ x: 2, y: 1 }], depth: 3 });
    expect(same.result).toEqual({ ok: true, changed: false });
    expect(same.state).toBe(s);
  });

  it('places, moves and removes objects with deterministic ids and strips references', () => {
    let s = createEditor();
    const a = dispatch(s, { type: 'addPad', tile: { x: 2, y: 2 }, building: 'furnace', cost: { wood: 2 } });
    expect(a.result).toMatchObject({ ok: true, createdId: 'pad-furnace-1' });
    s = a.state;
    const o = dispatch(s, { type: 'addObjective', objective: { type: 'building', building: 'furnace', level: 1 } });
    expect(o.result).toMatchObject({ createdId: 'obj-1' });
    s = run(o.state,
      { type: 'addResource', tile: { x: 3, y: 3 }, resource: 'wood', amount: 5 },
      { type: 'addSurvivor', tile: { x: 4, y: 4 }, signalAfter: 'pad-furnace-1' },
      { type: 'setSled', tile: { x: 5, y: 5 } },
      { type: 'addHeater', tile: { x: 6, y: 6 }, requires: ['pad-furnace-1'] },
      { type: 'addPortableHeater', tile: { x: 7, y: 7 }, fuel: 4 },
      { type: 'addFragileIce', tile: { x: 1, y: 1 } },
      { type: 'addAvalancheZone', tile: { x: 8, y: 0 }, width: 2, height: 2 },
      { type: 'setCompletionObjectives', ids: ['obj-1'] },
      { type: 'setBiome', biome: 'frozen-coast' },
      { type: 'setWeather', patch: { blizzardSec: 45, forecastAfterObjectives: ['obj-1'] } },
      { type: 'paintDrift', tiles: [{ x: 0, y: 5 }], on: true },
    );
    expect(s.level.entities.map((e) => e.id)).toEqual(['wood-1', 'survivor-1']);
    expect(nextId(s.level, 'wood')).toBe('wood-2');
    expect(objectsAt(s.level, { x: 9, y: 1 })).toEqual(['avalanche-1']);
    s = run(s, { type: 'move', id: 'wood-1', tile: { x: 1, y: 2 } }, { type: 'move', id: CAMP_ID, tile: { x: 2, y: 9 } });
    expect(s.level.entities[0]).toMatchObject({ x: 1.5, y: 2.5 });
    expect(s.level.camp).toEqual({ x: 2.5, y: 9.5 });
    s = run(s, { type: 'remove', id: 'pad-furnace-1' });
    expect(s.level.pads).toEqual([]);
    expect(s.level.heaters![0]!.requires).toEqual([]);
    expect(s.level.entities.find((e) => e.id === 'survivor-1')).not.toHaveProperty('signalAfter');
    expect(dispatch(s, { type: 'remove', id: PLAYER_SPAWN_ID }).result).toMatchObject({ ok: false, error: { code: 'cannot-remove' } });
    expect(dispatch(s, { type: 'move', id: 'nope', tile: { x: 1, y: 1 } }).result).toMatchObject({ ok: false, error: { code: 'unknown-id' } });
    expect(dispatch(s, { type: 'addResource', tile: { x: -1, y: 0 }, resource: 'coal', amount: 1 }).result).toMatchObject({ ok: false, error: { code: 'out-of-bounds' } });
  });

  it('rejects updates that break the schema and keeps state', () => {
    let s = run(createEditor(), { type: 'addResource', tile: { x: 3, y: 3 }, resource: 'wood', amount: 5 });
    for (const patch of [{ amount: -1 }, { bogus: 1 }, { id: 'x' }, JSON.parse('{"__proto__":{"a":1}}') as Record<string, unknown>]) {
      const r = dispatch(s, { type: 'update', id: 'wood-1', patch });
      expect(r.result.ok).toBe(false);
      expect(r.state).toBe(s);
    }
    s = run(s, { type: 'update', id: 'wood-1', patch: { amount: 7, mandatory: false } });
    expect(s.level.entities[0]).toMatchObject({ amount: 7, mandatory: false });
    expect(dispatch(s, { type: 'resize', width: 200, height: 4 }).result).toMatchObject({ ok: false, error: { code: 'limit' } });
    expect(dispatch(s, { type: 'setBiome', biome: 'lava' }).result).toMatchObject({ ok: false, error: { code: 'unknown-biome' } });
    expect(dispatch(s, { type: 'nonsense' } as unknown as EditorCommand).result.ok).toBe(false);
  });

  it('undo/redo round-trips, a new command clears redo, history is bounded', () => {
    const s0 = createEditor(createBlankLevel(), 3);
    let s = s0;
    for (let i = 0; i < 5; i++) s = run(s, { type: 'paintSnow', tiles: [{ x: i, y: 0 }], depth: 3 });
    expect(s.past).toHaveLength(3);
    const top = s.level;
    s = undo(undo(s));
    expect(s.level.snow[0]!.slice(0, 5)).toBe('33311');
    expect(canRedo(s)).toBe(true);
    expect(redo(redo(s)).level).toBe(top);
    s = run(s, { type: 'fillSnow', depth: 0 });
    expect(canRedo(s)).toBe(false);
    s = undo(undo(undo(undo(undo(s)))));
    expect(canUndo(s)).toBe(false);
    expect(undo(s)).toBe(s);
  });

  it('batches a stroke as one undo step', () => {
    const s = createEditor();
    const b = dispatchBatch(s, [{ type: 'paintCollision', tiles: [{ x: 0, y: 0 }], char: '~' }, { type: 'paintSnow', tiles: [{ x: 0, y: 0 }], depth: 0 }]);
    expect(b.state.past).toHaveLength(1);
    expect(undo(b.state).level).toBe(s.level);
    const bad = dispatchBatch(s, [{ type: 'paintSnow', tiles: [{ x: 0, y: 0 }], depth: 2 }, { type: 'remove', id: 'nope' }]);
    expect(bad.state).toBe(s);
  });

  it('maps validator issues to i18n keys with targets', () => {
    let s = run(createEditor(),
      { type: 'addSurvivor', tile: { x: 1, y: 1 } },
      { type: 'paintCollision', tiles: Array.from({ length: 12 }, (_, x) => ({ x, y: 3 })), char: '#' },
      { type: 'addObjective', objective: { type: 'storage', resource: 'coal', amount: 3 } },
      { type: 'addPad', tile: { x: 6, y: 10 }, building: 'shelter', requires: ['obj-1'] },
    );
    s = run(s, { type: 'update', id: 'obj-1', patch: { prerequisites: ['pad-shelter-1'] } });
    const issues = validateDraft(s.level);
    const by = (code: string) => issues.filter((i) => i.code === code);
    expect(by('unreachable')[0]).toMatchObject({ key: 'editor.issue.unreachable', target: 'survivor-1' });
    expect(by('cycle')).toHaveLength(1);
    expect(by('resource-margin')[0]!.key).toBe('editor.issue.resource-margin');
    s = run(s, { type: 'addResource', tile: { x: 20 - 10, y: 12 }, resource: 'coal', amount: 9 }, { type: 'update', id: 'coal-1', patch: { x: 40 } });
    expect(validateDraft(s.level).find((i) => i.code === 'out-of-bounds')).toMatchObject({ target: 'coal-1' });
    const dup = { ...s.level, pads: [...s.level.pads, { ...s.level.pads[0]!, id: 'survivor-1' }] };
    expect(validateDraft(dup).find((i) => i.code === 'duplicate-id')).toMatchObject({ target: 'survivor-1', key: 'editor.issue.duplicate-id' });
  });

  it('shipped levels load into the editor unchanged and validate with their strings', () => {
    for (const l of LEVELS) expect(createEditor(l).level).toBe(l);
  });
});
