// OWNER: level-editor-ui (P2 stage B, P2-1). Pure editor UI state: tools, options, cursor, selection,
// pan/zoom and strokes on top of the command-based model in src/editor/model.ts. No DOM, no clock.
import type { BuildingType, CollisionChar, LevelData, ObjectiveDef, ResourceBag, ResourceType, SnowDepth, TileCoord, WorkerRole } from '../../contracts';
import {
  CAMP_ID,
  PLAYER_SPAWN_ID,
  allIds,
  dispatch,
  dispatchBatch,
  kindOf,
  objectsAt,
  type CommandResult,
  type EditorCommand,
  type EditorObjectKind,
  type EditorState,
  type ObjectiveInput,
} from '../model';

export type ToolId =
  | 'select' | 'erase' | 'terrain' | 'snow' | 'spawn' | 'camp' | 'pad' | 'resource' | 'survivor' | 'sled'
  | 'heater' | 'portableHeater' | 'ice' | 'avalanche' | 'drift' | 'pan';

export interface ToolDef {
  readonly id: ToolId;
  /** Single-letter shortcut (works while the map has focus). */
  readonly key: string;
  /** Pointer drags keep painting tiles. */
  readonly stroke: boolean;
}

export const TOOLS: readonly ToolDef[] = [
  { id: 'select', key: 'v', stroke: false },
  { id: 'erase', key: 'e', stroke: true },
  { id: 'terrain', key: 't', stroke: true },
  { id: 'snow', key: 'n', stroke: true },
  { id: 'spawn', key: 'p', stroke: false },
  { id: 'camp', key: 'c', stroke: false },
  { id: 'pad', key: 'b', stroke: false },
  { id: 'resource', key: 'r', stroke: false },
  { id: 'survivor', key: 's', stroke: false },
  { id: 'sled', key: 'l', stroke: false },
  { id: 'heater', key: 'h', stroke: false },
  { id: 'portableHeater', key: 'j', stroke: false },
  { id: 'ice', key: 'i', stroke: true },
  { id: 'avalanche', key: 'a', stroke: false },
  { id: 'drift', key: 'd', stroke: true },
  { id: 'pan', key: 'm', stroke: false },
];

export const toolDef = (id: ToolId): ToolDef => TOOLS.find((t) => t.id === id) ?? TOOLS[0]!;

export interface ToolOptions {
  readonly terrain: CollisionChar;
  readonly snowDepth: SnowDepth;
  readonly building: BuildingType;
  readonly padLevel: number;
  readonly resource: ResourceType;
  readonly amount: number;
  readonly mandatory: boolean;
  readonly zoneWidth: number;
  readonly zoneHeight: number;
}

export const DEFAULT_OPTIONS: ToolOptions = {
  terrain: '#',
  snowDepth: 2,
  building: 'furnace',
  padLevel: 1,
  resource: 'wood',
  amount: 3,
  mandatory: true,
  zoneWidth: 2,
  zoneHeight: 2,
};

/** Starting costs for a new pad (editable in the inspector). Same shape as the shipped levels. */
export const DEFAULT_PAD_COST: Readonly<Record<BuildingType, ResourceBag>> = {
  furnace: { wood: 4, coal: 2 },
  shelter: { wood: 6 },
  workshop: { wood: 5, scrap: 2 },
  kitchen: { wood: 5, scrap: 2 },
  signalTower: { wood: 6, scrap: 3 },
};

export interface Viewport {
  /** Pixels per tile. */
  readonly zoom: number;
  /** Screen position (px, relative to the map view) of the map's top-left corner. */
  readonly panX: number;
  readonly panY: number;
}

export const MIN_ZOOM = 6;
export const MAX_ZOOM = 96;

export interface UiState {
  readonly editor: EditorState;
  readonly tool: ToolId;
  readonly opts: ToolOptions;
  readonly cursor: TileCoord;
  readonly selectedId: string | null;
  /** The next applied tile moves the selected object. */
  readonly moving: boolean;
}

export function createUi(editor: EditorState): UiState {
  return { editor, tool: 'select', opts: DEFAULT_OPTIONS, cursor: startCursor(editor.level), selectedId: null, moving: false };
}

function startCursor(level: LevelData): TileCoord {
  return { x: Math.floor(level.camp.x), y: Math.floor(level.camp.y) };
}

export const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n));

export function clampTile(level: LevelData, t: TileCoord): TileCoord {
  return { x: clamp(Math.floor(t.x), 0, level.width - 1), y: clamp(Math.floor(t.y), 0, level.height - 1) };
}

export interface TileInfo {
  readonly collision: CollisionChar;
  readonly snow: number;
  readonly drift: boolean;
  readonly objects: readonly { readonly id: string; readonly kind: EditorObjectKind }[];
}

export function tileInfo(level: LevelData, t: TileCoord): TileInfo {
  const row = level.collision[t.y] ?? '';
  const snow = Number(level.snow[t.y]?.[t.x] ?? '0');
  const objects = objectsAt(level, t).flatMap((id) => {
    const kind = kindOf(level, id);
    return kind ? [{ id, kind }] : [];
  });
  return {
    collision: (row[t.x] ?? '.') as CollisionChar,
    snow: Number.isFinite(snow) ? snow : 0,
    drift: level.weather.driftTiles.some((d) => Math.floor(d.x) === t.x && Math.floor(d.y) === t.y),
    objects,
  };
}

/** Tile an object (or the camp / spawn) sits on, or null for objectives and unknown ids. */
export function locationOf(level: LevelData, id: string): TileCoord | null {
  const kind = kindOf(level, id);
  if (!kind || kind === 'objective') return null;
  const point = (p: { x: number; y: number }): TileCoord => ({ x: Math.floor(p.x), y: Math.floor(p.y) });
  if (id === PLAYER_SPAWN_ID) return point(level.playerSpawn);
  if (id === CAMP_ID) return point(level.camp);
  const all = [
    ...level.entities, ...level.pads, ...(level.heaters ?? []), ...(level.portableHeaters ?? []),
    ...(level.sled ? [level.sled] : []), ...(level.fragileIce ?? []), ...(level.avalancheZones ?? []),
  ];
  const hit = all.find((o) => o.id === id);
  return hit ? point(hit) : null;
}

/** Position of a placed object's footprint in tiles (zones are w x h, everything else 1 x 1). */
export function footprintOf(level: LevelData, id: string): { x: number; y: number; w: number; h: number } | null {
  const at = locationOf(level, id);
  if (!at) return null;
  const z = (level.avalancheZones ?? []).find((o) => o.id === id);
  return z ? { x: z.x, y: z.y, w: z.width, h: z.height } : { ...at, w: 1, h: 1 };
}

export interface ApplyOutcome {
  readonly ui: UiState;
  /** Absent when the tool did nothing on this tile (for example the select tool on empty ground). */
  readonly result?: CommandResult;
  /** What happened, for the status line. */
  readonly event?: { readonly kind: 'placed' | 'moved' | 'removed' | 'selected'; readonly what: EditorObjectKind | null; readonly id?: string };
}

const sameTile = (a: TileCoord, b: TileCoord): boolean => a.x === b.x && a.y === b.y;

function commit(ui: UiState, state: EditorState, result: CommandResult): UiState {
  return result.ok ? { ...ui, editor: state } : ui;
}

function placeCommand(ui: UiState, tile: TileCoord): EditorCommand | null {
  const o = ui.opts;
  switch (ui.tool) {
    case 'spawn': return { type: 'setPlayerSpawn', tile };
    case 'camp': return { type: 'setCamp', tile };
    case 'pad': return { type: 'addPad', tile, building: o.building, level: o.padLevel, cost: { ...DEFAULT_PAD_COST[o.building] }, requires: [] };
    case 'resource': return { type: 'addResource', tile, resource: o.resource, amount: o.amount, mandatory: o.mandatory };
    case 'survivor': return { type: 'addSurvivor', tile, mandatory: o.mandatory };
    case 'sled': return { type: 'setSled', tile };
    case 'heater': return { type: 'addHeater', tile, requires: [] };
    case 'portableHeater': return { type: 'addPortableHeater', tile };
    case 'ice': return { type: 'addFragileIce', tile };
    case 'avalanche': return { type: 'addAvalancheZone', tile, width: o.zoneWidth, height: o.zoneHeight };
    default: return null;
  }
}

/**
 * Applies the current tool to a batch of tiles (one pointer move, or the keyboard cursor).
 * Paint tools take every tile; placement tools use the first tile only.
 */
export function applyTool(ui: UiState, tiles: readonly TileCoord[]): ApplyOutcome {
  const inside = tiles.filter((t) => t.x >= 0 && t.y >= 0 && t.x < ui.editor.level.width && t.y < ui.editor.level.height);
  const first = inside[0];
  if (!first) return { ui };
  const level = ui.editor.level;
  const cursor = { ...ui, cursor: first };

  if (ui.moving && ui.selectedId) {
    const { state, result } = dispatch(ui.editor, { type: 'move', id: ui.selectedId, tile: first });
    const moved = commit({ ...cursor, moving: false }, state, result);
    return { ui: moved, result, event: result.ok ? { kind: 'moved', what: kindOf(state.level, ui.selectedId), id: ui.selectedId } : undefined };
  }

  switch (ui.tool) {
    case 'pan':
      return { ui: cursor };
    case 'select': {
      const at = objectsAt(level, first);
      if (at.length === 0) return { ui: { ...cursor, selectedId: null } };
      const i = ui.selectedId ? at.indexOf(ui.selectedId) : -1;
      const id = at[(i + 1) % at.length]!;
      return { ui: { ...cursor, selectedId: id }, event: { kind: 'selected', what: kindOf(level, id), id } };
    }
    case 'terrain': {
      const { state, result } = dispatch(ui.editor, { type: 'paintCollision', tiles: inside, char: ui.opts.terrain });
      return { ui: commit(cursor, state, result), result };
    }
    case 'snow': {
      const { state, result } = dispatch(ui.editor, { type: 'paintSnow', tiles: inside, depth: ui.opts.snowDepth });
      return { ui: commit(cursor, state, result), result };
    }
    case 'drift': {
      const already = tileInfo(level, first).drift;
      const { state, result } = dispatch(ui.editor, { type: 'paintDrift', tiles: inside, on: !already });
      return { ui: commit(cursor, state, result), result };
    }
    case 'erase': {
      const ids = inside.flatMap((t) => objectsAt(level, t).filter((id) => id !== PLAYER_SPAWN_ID && id !== CAMP_ID));
      const unique = [...new Set(ids)];
      if (unique.length === 0) return { ui: cursor };
      const { state, result } = dispatchBatch(ui.editor, unique.map((id) => ({ type: 'remove' as const, id })));
      const selectedId = ui.selectedId && unique.includes(ui.selectedId) ? null : ui.selectedId;
      return { ui: commit({ ...cursor, selectedId }, state, result), result, event: result.ok ? { kind: 'removed', what: null } : undefined };
    }
    default: {
      const cmd = placeCommand(ui, first);
      if (!cmd) return { ui: cursor };
      const { state, result } = dispatch(ui.editor, cmd);
      if (!result.ok) return { ui: cursor, result };
      const id = result.createdId ?? (ui.tool === 'spawn' ? PLAYER_SPAWN_ID : ui.tool === 'camp' ? CAMP_ID : null);
      return { ui: { ...commit(cursor, state, result), selectedId: id ?? ui.selectedId }, result, event: { kind: 'placed', what: id ? kindOf(state.level, id) : null, id: id ?? undefined } };
    }
  }
}

/** Removes the object under the cursor (or the selection when the cursor has none). */
export function removeAtCursor(ui: UiState): ApplyOutcome {
  const level = ui.editor.level;
  const under = objectsAt(level, ui.cursor).filter((id) => id !== PLAYER_SPAWN_ID && id !== CAMP_ID);
  const id = under.includes(ui.selectedId ?? '') ? ui.selectedId : under[0] ?? null;
  if (!id) return { ui };
  return removeObject(ui, id);
}

export function removeObject(ui: UiState, id: string): ApplyOutcome {
  const what = kindOf(ui.editor.level, id);
  const { state, result } = dispatch(ui.editor, { type: 'remove', id });
  if (!result.ok) return { ui, result };
  return { ui: { ...ui, editor: state, selectedId: ui.selectedId === id ? null : ui.selectedId, moving: false }, result, event: { kind: 'removed', what } };
}

export function updateObject(ui: UiState, id: string, patch: Readonly<Record<string, unknown>>): ApplyOutcome {
  const { state, result } = dispatch(ui.editor, { type: 'update', id, patch });
  return { ui: commit(ui, state, result), result };
}

export function runCommand(ui: UiState, cmd: EditorCommand): ApplyOutcome {
  const { state, result } = dispatch(ui.editor, cmd);
  let next = commit(ui, state, result);
  if (result.ok && result.createdId && cmd.type === 'addObjective') next = { ...next, selectedId: null };
  const level = next.editor.level;
  if (next.selectedId && kindOf(level, next.selectedId) === null) next = { ...next, selectedId: null, moving: false };
  return { ui: { ...next, cursor: clampTile(level, next.cursor) }, result };
}

// --- Strokes: one undo step per drag ----------------------------------------------------------------

export interface Stroke {
  readonly base: LevelData;
  readonly pastLength: number;
}

export const beginStroke = (ui: UiState): Stroke => ({ base: ui.editor.level, pastLength: ui.editor.past.length });

/** Collapses every history entry made during a stroke into one undo step. */
export function endStroke(ui: UiState, stroke: Stroke): UiState {
  const e = ui.editor;
  if (e.level === stroke.base || e.past.length <= stroke.pastLength + 1) return ui;
  const past = [...e.past.slice(0, stroke.pastLength), stroke.base].slice(-e.historyLimit);
  return { ...ui, editor: { ...e, past } };
}

// --- Keyboard cursor and viewport ------------------------------------------------------------------

export function moveCursor(ui: UiState, dx: number, dy: number): UiState {
  return { ...ui, cursor: clampTile(ui.editor.level, { x: ui.cursor.x + dx, y: ui.cursor.y + dy }) };
}

/** Line of tiles between two tiles (Bresenham), so a fast drag leaves no gaps. */
export function tileLine(a: TileCoord, b: TileCoord): TileCoord[] {
  const out: TileCoord[] = [];
  let x = a.x;
  let y = a.y;
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  const sx = a.x < b.x ? 1 : -1;
  const sy = a.y < b.y ? 1 : -1;
  let err = dx - dy;
  for (let guard = 0; guard < 10000; guard++) {
    out.push({ x, y });
    if (x === b.x && y === b.y) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
  }
  return out;
}

export function fitViewport(level: LevelData, viewW: number, viewH: number): Viewport {
  const pad = 8;
  const zoom = clamp(Math.min((viewW - pad * 2) / level.width, (viewH - pad * 2) / level.height), MIN_ZOOM, MAX_ZOOM);
  return { zoom, panX: (viewW - level.width * zoom) / 2, panY: (viewH - level.height * zoom) / 2 };
}

/** Zoom by `factor` keeping the screen point (cx, cy) fixed. */
export function zoomAt(v: Viewport, factor: number, cx: number, cy: number): Viewport {
  const zoom = clamp(v.zoom * factor, MIN_ZOOM, MAX_ZOOM);
  const k = zoom / v.zoom;
  return { zoom, panX: cx - (cx - v.panX) * k, panY: cy - (cy - v.panY) * k };
}

export function screenToTile(v: Viewport, level: LevelData, sx: number, sy: number): TileCoord | null {
  const x = Math.floor((sx - v.panX) / v.zoom);
  const y = Math.floor((sy - v.panY) / v.zoom);
  return x < 0 || y < 0 || x >= level.width || y >= level.height ? null : { x, y };
}

export function centerOnTile(v: Viewport, t: TileCoord, viewW: number, viewH: number): Viewport {
  return { ...v, panX: viewW / 2 - (t.x + 0.5) * v.zoom, panY: viewH / 2 - (t.y + 0.5) * v.zoom };
}

/** Pans the minimum amount so tile `t` is fully visible. */
export function revealTile(v: Viewport, t: TileCoord, viewW: number, viewH: number): Viewport {
  const left = v.panX + t.x * v.zoom;
  const top = v.panY + t.y * v.zoom;
  let { panX, panY } = v;
  if (left < 0) panX -= left;
  else if (left + v.zoom > viewW) panX -= left + v.zoom - viewW;
  if (top < 0) panY -= top;
  else if (top + v.zoom > viewH) panY -= top + v.zoom - viewH;
  return panX === v.panX && panY === v.panY ? v : { ...v, panX, panY };
}

// --- Objective helpers (used by the goals panel) ---------------------------------------------------

export type ObjectiveType = ObjectiveDef['type'];
export const OBJECTIVE_TYPES: readonly ObjectiveType[] = ['building', 'rescue', 'storage', 'assign', 'meals', 'survive-blizzard'];

export interface ObjectiveDraft {
  readonly type: ObjectiveType;
  readonly building: BuildingType;
  readonly level: number;
  readonly count: number;
  readonly resource: ResourceType;
  readonly amount: number;
  readonly role: WorkerRole;
}

export const DEFAULT_OBJECTIVE_DRAFT: ObjectiveDraft = { type: 'building', building: 'furnace', level: 1, count: 1, resource: 'coal', amount: 3, role: 'stoker' };

/** Label key for an objective in a play test: authored `custom.*` keys map to fixed editor strings. */
export function objectiveLabelKey(o: ObjectiveDef): string {
  switch (o.type) {
    case 'building': return `editor.label.building.${o.building}`;
    case 'rescue': return 'editor.label.rescue';
    case 'storage': return `editor.label.storage.${o.resource}`;
    case 'assign': return `editor.label.assign.${o.role}`;
    case 'meals': return 'editor.label.meals';
    case 'survive-blizzard': return 'obj.survive';
  }
}

export function objectiveFromDraft(d: ObjectiveDraft): ObjectiveInput {
  switch (d.type) {
    case 'building': return { type: 'building', building: d.building, level: Math.max(1, Math.floor(d.level)) };
    case 'rescue': return { type: 'rescue', count: Math.max(1, Math.floor(d.count)) };
    case 'storage': return { type: 'storage', resource: d.resource, amount: Math.max(1, Math.floor(d.amount)) };
    case 'assign': return { type: 'assign', role: d.role };
    case 'meals': return { type: 'meals', count: Math.max(1, Math.floor(d.count)) };
    case 'survive-blizzard': return { type: 'survive-blizzard' };
  }
}

/** Pads and goals another object may list as a prerequisite (never itself). */
export function referenceOptions(level: LevelData, selfId: string): { readonly id: string; readonly kind: EditorObjectKind }[] {
  const ids = allIds(level);
  return [...level.pads.map((p) => p.id), ...level.objectives.map((o) => o.id)]
    .filter((id) => id !== selfId && ids.has(id))
    .map((id) => ({ id, kind: kindOf(level, id) ?? 'pad' }));
}

export { sameTile };
