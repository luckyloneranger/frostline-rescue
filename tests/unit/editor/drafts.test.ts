import { describe, expect, it } from 'vitest';
import { createBlankLevel, createDraftStore, createMemoryDraftBackend, createEditor, dispatch, type DraftBackend } from '../../../src/editor';

const clock = () => { let t = 1000; return () => (t += 1); };

describe('editor drafts', () => {
  it('saves, lists, loads, overwrites and deletes', async () => {
    const be = createMemoryDraftBackend();
    const store = createDraftStore(be, { now: clock() });
    const level = dispatch(createEditor(), { type: 'addSurvivor', tile: { x: 1, y: 1 } }).state.level;
    const a = await store.save({ name: ' First ', level });
    expect(a).toEqual({ ok: true, value: { id: 'draft-1', name: 'First', updatedAt: 1001, width: 12, height: 16 } });
    const b = await store.save({ name: 'Second', level: createBlankLevel({ width: 8, height: 8 }) });
    expect(b.ok && b.value.id).toBe('draft-2');
    const l = await store.list();
    expect(l.ok && l.value.drafts.map((d) => d.id)).toEqual(['draft-2', 'draft-1']);
    const loaded = await store.load('draft-1');
    expect(loaded.ok && loaded.value.level).toEqual(level);
    expect((await store.save({ id: 'draft-1', name: 'Renamed', level })).ok).toBe(true);
    expect((await store.list()).ok).toBe(true);
    expect(await store.delete('draft-1')).toEqual({ ok: true, value: undefined });
    expect((await store.load('draft-1')).ok ? 'ok' : 'nf').toBe('nf');
    expect(await store.delete('draft-1')).toMatchObject({ ok: false, error: { code: 'not-found' } });
    const c = await store.save({ name: 'Third', level });
    expect(c.ok && c.value.id).toBe('draft-1');
  });

  it('reports corrupt and tampered records without throwing', async () => {
    const be = createMemoryDraftBackend();
    const store = createDraftStore(be, { now: clock() });
    await store.save({ name: 'ok', level: createBlankLevel() });
    be.entries.set('draft:bad-json', '{oops');
    be.entries.set('draft:polluted', JSON.stringify({ format: 'frostline-rescue-draft', version: 1, id: 'polluted', name: 'x', updatedAt: 1, level: JSON.parse('{"__proto__":{"a":1}}') }));
    be.entries.set('draft:wrong-id', JSON.stringify({ format: 'frostline-rescue-draft', version: 1, id: 'other', name: 'x', updatedAt: 1, level: createBlankLevel() }));
    const l = await store.list();
    expect(l.ok && l.value.drafts.map((d) => d.id)).toEqual(['draft-1']);
    expect(l.ok && l.value.corruptIds).toEqual(['bad-json', 'polluted', 'wrong-id']);
    expect(await store.load('bad-json')).toMatchObject({ ok: false, error: { code: 'corrupt', key: 'editor.drafts.corrupt' } });
    expect(await store.load('../x')).toMatchObject({ ok: false, error: { code: 'not-found' } });
  });

  it('maps quota, backend failures, invalid input and the draft cap to typed errors', async () => {
    const quota = createDraftStore(createMemoryDraftBackend({ quotaBytes: 500 }), { now: clock() });
    expect(await quota.save({ name: 'big', level: createBlankLevel() })).toMatchObject({ ok: false, error: { code: 'quota' } });
    const broken: DraftBackend = { keys: () => Promise.reject(new Error('down')), get: () => Promise.reject(new Error('down')), set: () => Promise.reject(new Error('down')), remove: () => Promise.reject(new Error('down')) };
    const bs = createDraftStore(broken);
    expect(await bs.list()).toMatchObject({ ok: false, error: { code: 'unavailable' } });
    expect(await bs.save({ name: 'x', level: createBlankLevel() })).toMatchObject({ ok: false, error: { code: 'unavailable' } });
    expect(await bs.load('draft-1')).toMatchObject({ ok: false, error: { code: 'unavailable' } });
    const store = createDraftStore(createMemoryDraftBackend(), { now: clock(), maxDrafts: 1 });
    expect(await store.save({ name: '', level: createBlankLevel() })).toMatchObject({ ok: false, error: { code: 'invalid' } });
    expect(await store.save({ name: 'x', level: { ...createBlankLevel(), width: 3 } })).toMatchObject({ ok: false, error: { code: 'invalid' } });
    expect((await store.save({ name: 'a', level: createBlankLevel() })).ok).toBe(true);
    expect(await store.save({ name: 'b', level: createBlankLevel() })).toMatchObject({ ok: false, error: { code: 'too-many' } });
  });
});
