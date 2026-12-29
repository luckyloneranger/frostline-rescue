import { describe, expect, it } from 'vitest';
import { BUILDING_TYPES, RESOURCE_TYPES, WORKER_ROLES } from '../../../src/contracts';
import { BIOMES } from '../../../src/content/biomes';
import { validateLevel } from '../../../src/content/validate-level';
import { LEVELS } from '../../../src/content/levels';
import {
  EDITOR_ERROR_KEYS, EDITOR_ISSUE_KEYS, IMPORT_ERROR_KEYS, canUndo, createBlankLevel, createEditor, undo, validateDraft,
} from '../../../src/editor';
import {
  EDITOR_STRINGS_EN, EDITOR_STRINGS_ES, OBJECTIVE_TYPES, TOOLS, applyTool, beginStroke, createUi, endStroke, fitViewport, locationOf,
  moveCursor, objectiveFromDraft, type UiState, DEFAULT_OBJECTIVE_DRAFT, removeAtCursor, runCommand, screenToTile, tileLine, toPlaytestLevel, zoomAt,
} from '../../../src/editor/ui';
import { STRINGS_EN } from '../../../src/ui/strings';

const ui0 = (): UiState => createUi(createEditor(createBlankLevel({ width: 10, height: 12 })));

describe('editor UI strings', () => {
  it('define every dynamic key the UI builds, in English and Spanish', () => {
    const need = new Set<string>();
    for (const t of TOOLS) need.add(`editor.tool.${t.id}`);
    for (const b of BUILDING_TYPES) { need.add(`editor.building.${b}`); need.add(`editor.label.building.${b}`); }
    for (const r of WORKER_ROLES) { need.add(`editor.role.${r}`); need.add(`editor.label.assign.${r}`); }
    for (const r of RESOURCE_TYPES) need.add(`editor.label.storage.${r}`);
    for (const t of OBJECTIVE_TYPES) need.add(`editor.obj.type.${t}`);
    for (const b of BIOMES) need.add(`editor.biome.${b.id}`);
    for (const k of ['playerSpawn', 'camp', 'resource', 'survivor', 'clue', 'pad', 'heater', 'portableHeater', 'sled', 'fragileIce', 'avalancheZone', 'objective']) need.add(`editor.kind.${k}`);
    for (const k of ['ground', 'wall', 'water', 'blocked']) need.add(`editor.terrain.${k}`);
    for (const k of ['arrows', 'apply', 'delete', 'undo', 'pan', 'tools', 'touch', 'mouse', 'escape']) need.add(`editor.help.${k}`);
    for (const k of ['quota', 'unavailable', 'corrupt', 'not-found', 'invalid', 'too-large', 'too-many']) need.add(`editor.drafts.${k}`);
    for (const k of Object.values(EDITOR_ISSUE_KEYS)) need.add(k);
    for (const k of Object.values(EDITOR_ERROR_KEYS)) need.add(k);
    for (const k of Object.values(IMPORT_ERROR_KEYS)) need.add(k);
    for (const k of need) {
      expect(k in EDITOR_STRINGS_EN, k).toBe(true);
      expect(k in EDITOR_STRINGS_ES, k).toBe(true);
    }
  });
  it('every key uses the editor. prefix and does not collide with another table', () => {
    for (const k of Object.keys(EDITOR_STRINGS_EN)) {
      expect(k.startsWith('editor.')).toBe(true);
      expect(k in STRINGS_EN).toBe(false);
    }
  });
});

describe('editor UI controller', () => {
  it('shortcut keys are unique single letters', () => {
    const keys = TOOLS.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.every((k) => /^[a-z]$/.test(k))).toBe(true);
  });
  it('paints terrain and snow, and one stroke is one undo step', () => {
    let ui: UiState = { ...ui0(), tool: 'terrain' };
    const s = beginStroke(ui);
    for (const t of [{ x: 1, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 1 }]) ui = applyTool(ui, [t]).ui;
    expect(ui.editor.level.collision[1]!.slice(1, 4)).toBe('###');
    expect(ui.editor.past.length).toBe(3);
    ui = endStroke(ui, s);
    expect(ui.editor.past.length).toBe(1);
    const back = undo(ui.editor);
    expect(back.level.collision[1]).toBe('.'.repeat(10));
    expect(canUndo(back)).toBe(false);
  });
  it('places a pad, selects it, moves it and removes it', () => {
    let ui: UiState = { ...ui0(), tool: 'pad' };
    let o = applyTool(ui, [{ x: 2, y: 2 }]);
    expect(o.result?.ok).toBe(true);
    ui = o.ui;
    const id = ui.selectedId!;
    expect(locationOf(ui.editor.level, id)).toEqual({ x: 2, y: 2 });
    ui = { ...ui, tool: 'select', moving: true };
    ui = applyTool(ui, [{ x: 4, y: 3 }]).ui;
    expect(locationOf(ui.editor.level, id)).toEqual({ x: 4, y: 3 });
    expect(ui.moving).toBe(false);
    ui = { ...ui, cursor: { x: 4, y: 3 } };
    ui = removeAtCursor(ui).ui;
    expect(ui.editor.level.pads).toHaveLength(0);
    expect(ui.selectedId).toBeNull();
  });
  it('reports a rejected placement without changing the level', () => {
    const ui = ui0();
    const before = ui.editor.level;
    const o = applyTool({ ...ui, tool: 'avalanche', opts: { ...ui.opts, zoneWidth: 0 } }, [{ x: 5, y: 5 }]);
    expect(o.result?.ok).toBe(false);
    expect(o.ui.editor.level).toBe(before);
  });
  it('clamps the keyboard cursor to the map', () => {
    let ui = ui0();
    for (let i = 0; i < 50; i++) ui = moveCursor(ui, 1, 1);
    expect(ui.cursor).toEqual({ x: 9, y: 11 });
    for (let i = 0; i < 50; i++) ui = moveCursor(ui, -1, -1);
    expect(ui.cursor).toEqual({ x: 0, y: 0 });
  });
  it('tileLine leaves no gaps', () => {
    const line = tileLine({ x: 0, y: 0 }, { x: 5, y: 2 });
    expect(line[0]).toEqual({ x: 0, y: 0 });
    expect(line.at(-1)).toEqual({ x: 5, y: 2 });
    for (let i = 1; i < line.length; i++) expect(Math.max(Math.abs(line[i]!.x - line[i - 1]!.x), Math.abs(line[i]!.y - line[i - 1]!.y))).toBe(1);
  });
  it('viewport zoom keeps the anchor fixed and maps points to tiles', () => {
    const level = ui0().editor.level;
    const v = fitViewport(level, 300, 400);
    const t = screenToTile(v, level, 150, 200);
    expect(t).not.toBeNull();
    const z = zoomAt(v, 2, 150, 200);
    expect(screenToTile(z, level, 150, 200)).toEqual(t);
    expect(screenToTile(v, level, -5, -5)).toBeNull();
  });
  it('adds objectives and keeps a play-test copy valid', () => {
    let ui = ui0();
    ui = runCommand(ui, { type: 'addObjective', objective: objectiveFromDraft({ ...DEFAULT_OBJECTIVE_DRAFT, type: 'survive-blizzard' }) }).ui;
    expect(ui.editor.level.objectives).toHaveLength(1);
    const p = toPlaytestLevel(ui.editor.level);
    expect(p.nameKey).toBe('editor.playtest.name');
    expect(p.objectives.every((o) => !o.labelKey.startsWith('custom.'))).toBe(true);
    expect(p.pads).toEqual(ui.editor.level.pads);
  });
  it('shipped levels pass through the play-test conversion unchanged', () => {
    for (const l of LEVELS) expect(toPlaytestLevel(l)).toEqual(l);
  });
  it('a blank level validates, and validation issues carry localisable keys', () => {
    const blank = createBlankLevel();
    expect(validateLevel(blank, { strings: { ...STRINGS_EN, [blank.nameKey]: 'x' } }).filter((i) => i.code !== 'unknown-key')).toEqual([]);
    const bad = { ...blank, camp: { x: 0.5, y: 0.5 }, collision: ['#' + blank.collision[0]!.slice(1), ...blank.collision.slice(1)] };
    const issues = validateDraft(bad);
    expect(issues.length).toBeGreaterThan(0);
    for (const i of issues) expect(i.key in EDITOR_STRINGS_EN).toBe(true);
  });
});
