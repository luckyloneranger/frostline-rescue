import { describe, expect, it } from 'vitest';
import { LEVELS } from '../../../src/content/levels';
import { EDITOR_LIMITS, LEVEL_FILE_FORMAT, createBlankLevel, createEditor, dispatch, exportLevel, importLevel, parseLevelFile } from '../../../src/editor';

const file = (level: unknown, extra: Record<string, unknown> = {}) => JSON.stringify({ format: LEVEL_FILE_FORMAT, formatVersion: 1, level, ...extra });

describe('editor import/export', () => {
  it('round-trips every shipped level and an edited draft', () => {
    for (const l of LEVELS) {
      const r = importLevel(exportLevel(l));
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.level).toEqual(l);
    }
    const s = dispatch(createEditor(), { type: 'addSurvivor', tile: { x: 2, y: 2 } }).state;
    const text = exportLevel(s.level);
    expect(exportLevel(s.level)).toBe(text);
    expect(importLevel(text)).toEqual({ ok: true, level: s.level });
  });

  const code = (t: unknown) => { const r = importLevel(t); return r.ok ? 'ok' : r.error.code; };

  it('rejects malformed input with typed errors and never throws', () => {
    const lvl = createBlankLevel();
    expect(code('{not json')).toBe('bad-json');
    expect(code(42)).toBe('bad-json');
    expect(code('null')).toBe('bad-value');
    expect(code('[]')).toBe('bad-value');
    expect(code(JSON.stringify({ format: 'other', formatVersion: 1, level: lvl }))).toBe('wrong-format');
    expect(code(JSON.stringify({ format: LEVEL_FILE_FORMAT, formatVersion: 2, level: lvl }))).toBe('wrong-version');
    expect(code(file({ ...lvl, schemaVersion: 9 }))).toBe('wrong-version');
    expect(code(file(lvl, { extra: 1 }))).toBe('unknown-key');
    expect(code(file({ ...lvl, cheat: true }))).toBe('unknown-key');
    const { camp: _c, ...noCamp } = lvl;
    expect(code(file(noCamp))).toBe('missing-key');
    expect(code(file({ ...lvl, collision: ['..', '..'] }))).toBe('bad-grid');
    expect(code(file({ ...lvl, snow: lvl.snow.map((r) => r.replace('1', '9')) }))).toBe('bad-grid');
    expect(code(file({ ...lvl, entities: [{ kind: 'resource', id: 'w', x: 1, y: 1, resource: 'gold', amount: 1, mandatory: true }] }))).toBe('bad-value');
    expect(code(file({ ...lvl, id: '../../etc' }))).toBe('bad-value');
    expect(code(file({ ...lvl, rngSeed: Number.MAX_SAFE_INTEGER }))).toBe('bad-value');
  });

  it('rejects prototype-pollution keys anywhere', () => {
    const lvl = createBlankLevel();
    const t = file(lvl).replace('"level":{', '"level":{"__proto__":{"polluted":true},');
    expect(code(t)).toBe('polluted-key');
    expect(code(file({ ...lvl, weather: { ...lvl.weather, constructor: { prototype: {} } } }))).toBe('polluted-key');
    expect(code('{"__proto__":{"x":1},"format":"' + LEVEL_FILE_FORMAT + '"}')).toBe('polluted-key');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(parseLevelFile(Object.create({ evil: 1 })).ok).toBe(false);
  });

  it('enforces byte, depth, cell and object caps', () => {
    const lvl = createBlankLevel();
    expect(code(' '.repeat(EDITOR_LIMITS.maxImportBytes + 1))).toBe('too-large');
    expect(code('é'.repeat(EDITOR_LIMITS.maxImportBytes / 2 + 1))).toBe('too-large');
    let deep: unknown = 1;
    for (let i = 0; i < 40; i++) deep = [deep];
    expect(code(file({ ...lvl, tutorials: deep }))).toBe('too-deep');
    expect(code(file({ ...lvl, width: 64, height: 64 + 1 }))).toBe('bad-value');
    const many = Array.from({ length: EDITOR_LIMITS.maxObjects + 1 }, (_, i) => ({ kind: 'clue', id: `c${i}`, x: 1, y: 1, clue: 'smoke' }));
    expect(code(file({ ...lvl, entities: many }))).toBe('too-many-objects');
    const half = Array.from({ length: 250 }, (_, i) => ({ id: `i${i}`, x: 1, y: 1 }));
    expect(code(file({ ...lvl, fragileIce: half, avalancheZones: half.map((h) => ({ ...h, id: `z${h.id}`, width: 1, height: 1 })) }))).toBe('too-many-objects');
  });
});
