// OWNER: level-editor-ui (P2 stage B, P2-1). The Level Editor screen: a canvas grid editor with a
// tool palette, goals, weather, live checks, play-test, drafts and import / export. It draws over
// the title screen (an overlay in the same app) and talks to the game only through EditorDeps.
// Controls are real buttons, inputs and selects (44px targets); the map is one focusable canvas
// with a keyboard cursor. All text comes from the editor.* string tables; no network calls.
import type { BuildingType, LevelData, ResourceType, SnowDepth, TileCoord, WorkerRole } from '../../contracts';
import { BUILDING_TYPES, RESOURCE_TYPES, WORKER_ROLES } from '../../contracts';
import { BIOMES } from '../../content/biomes';
import { getLocale, onLocaleChange } from '../../i18n/runtime';
import { registerStrings } from '../../ui/strings';
import type { DraftStore, DraftSummary } from '../drafts';
import { exportLevel, importLevel } from '../io';
import { EDITOR_LIMITS } from '../limits';
import {
  CAMP_ID,
  PLAYER_SPAWN_ID,
  canRedo,
  canUndo,
  createBlankLevel,
  createEditor,
  kindOf,
  redo,
  resetEditor,
  undo,
  validateDraft,
  type CommandResult,
  type EditorIssue,
  type EditorObjectKind,
} from '../model';
import {
  DEFAULT_OBJECTIVE_DRAFT,
  OBJECTIVE_TYPES,
  TOOLS,
  applyTool,
  beginStroke,
  centerOnTile,
  clamp,
  clampTile,
  createUi,
  endStroke,
  fitViewport,
  locationOf,
  moveCursor,
  objectiveFromDraft,
  referenceOptions,
  removeAtCursor,
  removeObject,
  revealTile,
  runCommand,
  screenToTile,
  tileInfo,
  tileLine,
  toolDef,
  updateObject,
  zoomAt,
  type ApplyOutcome,
  type ObjectiveDraft,
  type Stroke,
  type ToolId,
  type UiState,
  type Viewport,
} from './controller';
import { el, nextUid, tx } from './dom';
import { toPlaytestLevel } from './playtest';
import { drawMap } from './render';
import { EDITOR_CSS } from './styles';
import { EDITOR_STRINGS_EN } from './strings';

export interface EditorDeps {
  /** Element the overlay is added to (the game root). */
  readonly root: HTMLElement;
  readonly drafts: DraftStore;
  /** Leave the editor (back to the title screen). */
  readonly onExit: () => void;
  /** Launch a validated, play-test-ready copy of the level in the normal game without saving progress. */
  readonly onPlaytest: (level: LevelData) => void;
  /** Speak a short message through the app-level live region. */
  readonly announce?: (text: string) => void;
}

export interface EditorScreen {
  open(): void;
  close(): void;
  /** Show the editor again after a play test (keeps the edited level and undo history). */
  resume(): void;
  readonly visible: boolean;
  /** Current level (tests and play-test). */
  level(): LevelData;
  destroy(): void;
}

type TabId = 'tools' | 'map' | 'objectives' | 'weather' | 'issues' | 'drafts' | 'help';
const TABS: readonly TabId[] = ['tools', 'map', 'objectives', 'weather', 'issues', 'drafts', 'help'];
const SNOW_DEPTHS: readonly SnowDepth[] = [0, 1, 2, 3];
const TERRAINS = [['.', 'ground'], ['#', 'wall'], ['~', 'water'], ['x', 'blocked']] as const;
const CLAMP_PAN_STEP = 1;

export function createEditorScreen(deps: EditorDeps): EditorScreen {
  registerStrings(EDITOR_STRINGS_EN);
  const doc = deps.root.ownerDocument;
  let ui: UiState = createUi(createEditor());
  let vp: Viewport = { zoom: 24, panX: 0, panY: 0 };
  let autoFit = true;
  let issues: EditorIssue[] = [];
  let tab: TabId = 'tools';
  let flash: TileCoord | null = null;
  let flashTimer: ReturnType<typeof setTimeout> | null = null;
  let validateTimer: ReturnType<typeof setTimeout> | null = null;
  let message = '';
  let liveFlip = false;
  let draftId: string | null = null;
  let draftName = '';
  let draftList: readonly DraftSummary[] = [];
  let corruptIds: readonly string[] = [];
  let draftNote: { text: string; error: boolean } | null = null;
  let ioNote: { text: string; detail?: string; error: boolean } | null = null;
  let confirmDelete: string | null = null;
  let confirmBlank = false;
  let objDraft: ObjectiveDraft = DEFAULT_OBJECTIVE_DRAFT;
  let visible = false;
  let unsubLocale: (() => void) | null = null;

  // DOM handles (rebuilt by mount()).
  let rootEl: HTMLElement | null = null;
  let viewEl: HTMLElement;
  let canvas: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D | null = null;
  let panelEl: HTMLElement;
  let statusEl: HTMLElement;
  let barEl: HTMLElement;
  let tabsEl: HTMLElement;
  let viewW = 300;
  let viewH = 300;
  let drawQueued = false;
  let resizeObs: ResizeObserver | null = null;

  const level = (): LevelData => ui.editor.level;
  const say = (text: string): void => {
    message = text;
    liveFlip = !liveFlip;
    if (statusEl) statusEl.textContent = text + (liveFlip ? '\u00a0' : '');
  };
  const errorText = (r: CommandResult): string => (r.ok ? '' : tx(r.error.key));

  // ---- drawing ----------------------------------------------------------------------------------

  const invalidate = (): void => {
    if (drawQueued || !visible) return;
    drawQueued = true;
    const raf = doc.defaultView?.requestAnimationFrame?.bind(doc.defaultView);
    const run = (): void => {
      drawQueued = false;
      draw();
    };
    if (raf) raf(run);
    else run();
  };
  const draw = (): void => {
    if (!ctx || !rootEl) return;
    const flagged = new Set<string>();
    for (const i of issues) if (i.target) flagged.add(i.target);
    drawMap(ctx, level(), vp, viewW, viewH, {
      cursor: ui.cursor,
      selectedId: ui.selectedId,
      flaggedIds: flagged,
      highContrast: deps.root.classList.contains('fr-high-contrast'),
      flashTile: flash,
    });
  };
  const resizeCanvas = (): void => {
    if (!canvas || !viewEl) return;
    const r = viewEl.getBoundingClientRect();
    const w = Math.max(1, Math.floor(r.width));
    const h = Math.max(1, Math.floor(r.height));
    if (w === viewW && h === viewH && ctx) return;
    viewW = w;
    viewH = h;
    const dpr = Math.max(1, doc.defaultView?.devicePixelRatio ?? 1);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx = canvas.getContext('2d');
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (autoFit) vp = fitViewport(level(), viewW, viewH);
    invalidate();
  };
  const fit = (): void => {
    autoFit = true;
    vp = fitViewport(level(), viewW, viewH);
    invalidate();
  };

  // ---- state changes ----------------------------------------------------------------------------

  const syncAttrs = (): void => {
    if (!rootEl) return;
    const l = level();
    rootEl.setAttribute('data-tool', ui.tool);
    rootEl.setAttribute('data-cursor', `${ui.cursor.x},${ui.cursor.y}`);
    rootEl.setAttribute('data-width', String(l.width));
    rootEl.setAttribute('data-height', String(l.height));
    rootEl.setAttribute('data-issues', String(issues.length));
    rootEl.setAttribute('data-selected', ui.selectedId ?? '');
    rootEl.setAttribute('data-can-undo', String(canUndo(ui.editor)));
    rootEl.setAttribute('data-can-redo', String(canRedo(ui.editor)));
    rootEl.setAttribute('data-objects', String(l.entities.length + l.pads.length));
  };
  const recompute = (): void => {
    if (validateTimer) clearTimeout(validateTimer);
    validateTimer = null;
    issues = validateDraft(level());
    syncAttrs();
    renderBar();
    renderTabs();
    if (tab === 'issues') renderPanel();
    invalidate();
  };
  const scheduleValidate = (): void => {
    if (validateTimer) return;
    validateTimer = setTimeout(recompute, 120);
  };
  const describeTile = (t: TileCoord): string => {
    const info = tileInfo(level(), t);
    const terrain = TERRAINS.find((x) => x[0] === info.collision)?.[1] ?? 'ground';
    const parts = [tx(`editor.terrain.${terrain}`), `${tx('editor.opt.snowDepth')} ${info.snow}`];
    for (const o of info.objects) parts.push(tx(`editor.kind.${o.kind}`));
    return parts.join(', ');
  };
  const whatText = (k: EditorObjectKind | null): string => (k ? tx(`editor.kind.${k}`) : tx('editor.nothingHere'));

  /** Takes the outcome of a tool or command: stores it, reports it, and refreshes what changed. */
  const take = (o: ApplyOutcome, opts: { stroking?: boolean } = {}): void => {
    const before = ui;
    ui = o.ui;
    if (o.result && !o.result.ok) say(errorText(o.result));
    else if (o.event) {
      const key = { placed: 'editor.placed', moved: 'editor.moved', removed: 'editor.removed', selected: 'editor.selected' }[o.event.kind];
      say(tx(key, { what: whatText(o.event.what) }));
    } else if (before.cursor !== ui.cursor) say(tx('editor.cursor', { x: ui.cursor.x, y: ui.cursor.y, what: describeTile(ui.cursor) }));
    const changedLevel = before.editor.level !== ui.editor.level;
    if (changedLevel) {
      if (opts.stroking) scheduleValidate();
      else recompute();
    }
    if (!opts.stroking && (changedLevel || before.selectedId !== ui.selectedId || before.moving !== ui.moving)) renderPanel();
    syncAttrs();
    invalidate();
  };
  const setTool = (id: ToolId): void => {
    ui = { ...ui, tool: id, moving: false };
    say(tx('editor.tool', { tool: tx(`editor.tool.${id}`) }));
    if (tab !== 'tools') {
      tab = 'tools';
      renderTabs();
    }
    renderPanel();
    syncAttrs();
  };
  const doUndo = (): void => {
    if (!canUndo(ui.editor)) return;
    ui = { ...ui, editor: undo(ui.editor), moving: false };
    afterHistory('editor.undone');
  };
  const doRedo = (): void => {
    if (!canRedo(ui.editor)) return;
    ui = { ...ui, editor: redo(ui.editor), moving: false };
    afterHistory('editor.redone');
  };
  const afterHistory = (key: 'editor.undone' | 'editor.redone'): void => {
    const l = level();
    ui = { ...ui, cursor: clampTile(l, ui.cursor), selectedId: ui.selectedId && kindOf(l, ui.selectedId) ? ui.selectedId : null };
    if (autoFit) vp = fitViewport(l, viewW, viewH);
    say(tx(key));
    recompute();
    renderPanel();
  };
  const replaceLevel = (next: LevelData): void => {
    ui = { ...createUi(resetEditor(ui.editor, next)), tool: ui.tool, opts: ui.opts };
    autoFit = true;
    vp = fitViewport(next, viewW, viewH);
    recompute();
    renderPanel();
  };
  const run = (cmd: Parameters<typeof runCommand>[1]): CommandResult => {
    const o = runCommand(ui, cmd);
    take(o);
    return o.result ?? { ok: true, changed: false };
  };
  const patch = (id: string, p: Readonly<Record<string, unknown>>): void => take(updateObject(ui, id, p));
  const jumpTo = (t: TileCoord, id: string | null): void => {
    ui = { ...ui, cursor: t, selectedId: id ?? ui.selectedId };
    vp = centerOnTile(vp, t, viewW, viewH);
    autoFit = false;
    flash = t;
    if (flashTimer) clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      flash = null;
      invalidate();
    }, 1600);
    say(tx('editor.cursor', { x: t.x, y: t.y, what: describeTile(t) }));
    syncAttrs();
    invalidate();
  };
  const jumpToIssue = (issue: EditorIssue): void => {
    const id = issue.target;
    if (!id) {
      say(tx('editor.issues.noTarget'));
      return;
    }
    const at = locationOf(level(), id);
    if (at) {
      jumpTo(at, id);
      canvas?.focus?.({ preventScroll: true });
      renderPanel();
    } else if (kindOf(level(), id) === 'objective') {
      tab = 'objectives';
      renderTabs();
      renderPanel();
    }
  };

  // ---- pointer and keyboard on the map -----------------------------------------------------------

  const pointers = new Map<number, { x: number; y: number }>();
  let stroke: Stroke | null = null;
  let lastTile: TileCoord | null = null;
  let panFrom: { x: number; y: number } | null = null;
  let gesture: { dist: number; mx: number; my: number } | null = null;
  const local = (e: PointerEvent | WheelEvent): { x: number; y: number } => {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const finishStroke = (): void => {
    if (!stroke) return;
    ui = endStroke(ui, stroke);
    stroke = null;
    lastTile = null;
    recompute();
    renderPanel();
  };
  const onPointerDown = (e: PointerEvent): void => {
    canvas.setPointerCapture?.(e.pointerId);
    const p = local(e);
    pointers.set(e.pointerId, p);
    if (pointers.size === 2) {
      finishStroke();
      panFrom = null;
      const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      gesture = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      return;
    }
    if (pointers.size > 2) return;
    canvas.focus?.({ preventScroll: true });
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1) return;
    if (e.button === 1 || ui.tool === 'pan') {
      panFrom = p;
      autoFit = false;
      return;
    }
    const tile = screenToTile(vp, level(), p.x, p.y);
    if (!tile) return;
    if (toolDef(ui.tool).stroke && !ui.moving) stroke = beginStroke(ui);
    lastTile = tile;
    take(applyTool(ui, [tile]), { stroking: stroke !== null });
  };
  const onPointerMove = (e: PointerEvent): void => {
    const p = local(e);
    if (!pointers.has(e.pointerId)) {
      if (e.pointerType === 'mouse') {
        const t = screenToTile(vp, level(), p.x, p.y);
        if (t && (t.x !== ui.cursor.x || t.y !== ui.cursor.y)) {
          ui = { ...ui, cursor: t };
          syncAttrs();
          invalidate();
        }
      }
      return;
    }
    pointers.set(e.pointerId, p);
    if (gesture && pointers.size === 2) {
      const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      vp = zoomAt(vp, dist / gesture.dist, mx, my);
      vp = { ...vp, panX: vp.panX + (mx - gesture.mx), panY: vp.panY + (my - gesture.my) };
      gesture = { dist, mx, my };
      autoFit = false;
      invalidate();
      return;
    }
    if (panFrom) {
      vp = { ...vp, panX: vp.panX + (p.x - panFrom.x), panY: vp.panY + (p.y - panFrom.y) };
      panFrom = p;
      invalidate();
      return;
    }
    if (!stroke) return;
    const tile = screenToTile(vp, level(), p.x, p.y);
    if (!tile || !lastTile || (tile.x === lastTile.x && tile.y === lastTile.y)) return;
    const line = tileLine(lastTile, tile).slice(1);
    lastTile = tile;
    take(applyTool(ui, line), { stroking: true });
  };
  const onPointerUp = (e: PointerEvent): void => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) gesture = null;
    if (pointers.size === 0) {
      panFrom = null;
      finishStroke();
    }
  };
  const onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const p = local(e);
    vp = zoomAt(vp, e.deltaY < 0 ? 1.15 : 1 / 1.15, p.x, p.y);
    autoFit = false;
    invalidate();
  };
  const zoomBy = (f: number): void => {
    vp = zoomAt(vp, f, viewW / 2, viewH / 2);
    autoFit = false;
    invalidate();
  };
  const isTyping = (t: EventTarget | null): boolean => {
    const n = (t as HTMLElement | null)?.tagName;
    return n === 'INPUT' || n === 'TEXTAREA' || n === 'SELECT';
  };
  const onRootKey = (e: KeyboardEvent): void => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !isTyping(e.target)) {
      const k = e.key.toLowerCase();
      if (k === 'z') {
        e.preventDefault();
        if (e.shiftKey) doRedo();
        else doUndo();
      } else if (k === 'y') {
        e.preventDefault();
        doRedo();
      }
    }
  };
  const onCanvasKey = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const arrows: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const a = arrows[e.key];
    if (a) {
      e.preventDefault();
      if (e.shiftKey) {
        vp = { ...vp, panX: vp.panX - a[0] * vp.zoom * CLAMP_PAN_STEP, panY: vp.panY - a[1] * vp.zoom * CLAMP_PAN_STEP };
        autoFit = false;
        invalidate();
        return;
      }
      ui = moveCursor(ui, a[0], a[1]);
      vp = revealTile(vp, ui.cursor, viewW, viewH);
      say(tx('editor.cursor', { x: ui.cursor.x, y: ui.cursor.y, what: describeTile(ui.cursor) }));
      syncAttrs();
      invalidate();
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      const s = toolDef(ui.tool).stroke ? beginStroke(ui) : null;
      take(applyTool(ui, [ui.cursor]));
      if (s) ui = endStroke(ui, s);
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      take(removeAtCursor(ui));
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      (tabsEl?.querySelector('[aria-selected="true"]') as HTMLElement | null)?.focus();
      return;
    }
    if (e.key === '+' || e.key === '=') return void (e.preventDefault(), zoomBy(1.25));
    if (e.key === '-' || e.key === '_') return void (e.preventDefault(), zoomBy(0.8));
    if (e.key === '0') return void (e.preventDefault(), fit());
    const tool = TOOLS.find((t) => t.key === e.key.toLowerCase());
    if (tool) {
      e.preventDefault();
      setTool(tool.id);
    }
  };

  // ---- field builders ----------------------------------------------------------------------------

  const fieldWrap = (label: string, control: HTMLElement, id: string): HTMLElement => {
    const l = el(doc, 'label', { class: 'fr-ed-field', for: id, text: label });
    const wrap = el(doc, 'div', { class: 'fr-ed-fieldrow' }, l, control);
    return wrap;
  };
  const numberField = (testid: string, label: string, value: number, min: number, max: number, onCommit: (n: number) => void, step = 1): HTMLElement => {
    const id = nextUid('ed-num');
    const input = el(doc, 'input', { type: 'number', id, 'data-testid': testid, min, max, step, value, inputmode: step < 1 ? 'decimal' : 'numeric', class: 'fr-ed-input' });
    input.addEventListener('change', () => {
      const n = Number(input.value);
      if (!Number.isFinite(n)) {
        input.value = String(value);
        return;
      }
      onCommit(clamp(n, min, max));
    });
    return fieldWrap(label, input, id);
  };
  const selectField = (testid: string, label: string, options: readonly (readonly [string, string])[], value: string, onChange: (v: string) => void): HTMLElement => {
    const id = nextUid('ed-sel');
    const sel = el(doc, 'select', { id, 'data-testid': testid, class: 'fr-ed-input' });
    for (const [v, text] of options) {
      const o = el(doc, 'option', { value: v, text });
      if (v === value) o.selected = true;
      sel.append(o);
    }
    sel.addEventListener('change', () => onChange(sel.value));
    return fieldWrap(label, sel, id);
  };
  const checkField = (testid: string, label: string, checked: boolean, onChange: (v: boolean) => void): HTMLElement => {
    const id = nextUid('ed-chk');
    const input = el(doc, 'input', { type: 'checkbox', id, 'data-testid': testid, class: 'fr-ed-check' });
    input.checked = checked;
    input.addEventListener('change', () => onChange(input.checked));
    return el(doc, 'div', { class: 'fr-ed-checkrow' }, input, el(doc, 'label', { for: id, text: label }));
  };
  const button = (testid: string, label: string, onClick: () => void, cls = ''): HTMLButtonElement => {
    const b = el(doc, 'button', { type: 'button', 'data-testid': testid, class: `fr-ed-btn ${cls}`.trim(), text: label });
    b.addEventListener('click', onClick);
    return b;
  };
  const heading = (text: string): HTMLElement => el(doc, 'h3', { class: 'fr-ed-h', text });
  const note = (text: string, cls = ''): HTMLElement => el(doc, 'p', { class: `fr-ed-note ${cls}`.trim(), text });
  const refChecks = (testid: string, label: string, selfId: string, current: readonly string[], onChange: (ids: string[]) => void): HTMLElement => {
    const refs = referenceOptions(level(), selfId);
    const group = el(doc, 'fieldset', { class: 'fr-ed-group' }, el(doc, 'legend', { text: label }));
    if (refs.length === 0) group.append(note(tx('editor.inspector.noRefs')));
    for (const r of refs) {
      group.append(checkField(`${testid}-${r.id}`, r.id, current.includes(r.id), (on) => onChange(on ? [...current.filter((x) => x !== r.id), r.id] : current.filter((x) => x !== r.id))));
    }
    return group;
  };

  // ---- panels --------------------------------------------------------------------------------------

  const resourceOptions = (): (readonly [string, string])[] => RESOURCE_TYPES.map((r) => [r, tx(`res.${r}`)] as const);
  const buildingOptions = (): (readonly [string, string])[] => BUILDING_TYPES.map((b) => [b, tx(`editor.building.${b}`)] as const);

  const toolOptions = (): HTMLElement => {
    const box = el(doc, 'div', { class: 'fr-ed-opts', 'data-testid': 'editor-options' });
    const o = ui.opts;
    const set = (p: Partial<typeof o>): void => {
      ui = { ...ui, opts: { ...ui.opts, ...p } };
      renderPanel();
    };
    switch (ui.tool) {
      case 'terrain':
        box.append(selectField('editor-opt-terrain', tx('editor.opt.terrain'), TERRAINS.map(([c, k]) => [c, tx(`editor.terrain.${k}`)] as const), o.terrain, (v) => set({ terrain: v as typeof o.terrain })));
        break;
      case 'snow':
        box.append(selectField('editor-opt-snow', tx('editor.opt.snowDepth'), SNOW_DEPTHS.map((d) => [String(d), String(d)] as const), String(o.snowDepth), (v) => set({ snowDepth: Number(v) as SnowDepth })));
        break;
      case 'pad':
        box.append(
          selectField('editor-opt-building', tx('editor.opt.building'), buildingOptions(), o.building, (v) => set({ building: v as BuildingType })),
          numberField('editor-opt-pad-level', tx('editor.opt.level'), o.padLevel, 1, 9, (n) => set({ padLevel: n })),
        );
        break;
      case 'resource':
        box.append(
          selectField('editor-opt-resource', tx('editor.opt.resource'), resourceOptions(), o.resource, (v) => set({ resource: v as ResourceType })),
          numberField('editor-opt-amount', tx('editor.opt.amount'), o.amount, 1, EDITOR_LIMITS.maxAmount, (n) => set({ amount: n })),
          checkField('editor-opt-mandatory', tx('editor.opt.mandatory'), o.mandatory, (v) => set({ mandatory: v })),
        );
        break;
      case 'survivor':
        box.append(checkField('editor-opt-mandatory', tx('editor.opt.mandatory'), o.mandatory, (v) => set({ mandatory: v })));
        break;
      case 'avalanche':
        box.append(
          numberField('editor-opt-zone-width', tx('editor.opt.zoneWidth'), o.zoneWidth, 1, 32, (n) => set({ zoneWidth: n })),
          numberField('editor-opt-zone-height', tx('editor.opt.zoneHeight'), o.zoneHeight, 1, 32, (n) => set({ zoneHeight: n })),
        );
        break;
      default:
        break;
    }
    return box;
  };

  const inspector = (): HTMLElement => {
    const box = el(doc, 'section', { class: 'fr-ed-inspector', 'data-testid': 'editor-inspector', 'aria-label': tx('editor.inspector.title') });
    box.append(heading(tx('editor.inspector.title')));
    const id = ui.selectedId;
    const kind = id ? kindOf(level(), id) : null;
    if (!id || !kind) {
      box.append(note(tx('editor.inspector.none')));
      return box;
    }
    const l = level();
    const at = locationOf(l, id);
    box.append(note(`${tx(`editor.kind.${kind}`)} (${id})${at ? ` ${at.x}, ${at.y}` : ''}`, 'fr-ed-strong'));
    const e = l.entities.find((x) => x.id === id);
    const pad = l.pads.find((x) => x.id === id);
    if (e?.kind === 'resource') {
      box.append(
        selectField('editor-insp-resource', tx('editor.opt.resource'), resourceOptions(), e.resource, (v) => patch(id, { resource: v })),
        numberField('editor-insp-amount', tx('editor.opt.amount'), e.amount, 1, EDITOR_LIMITS.maxAmount, (n) => patch(id, { amount: n })),
        checkField('editor-insp-mandatory', tx('editor.opt.mandatory'), e.mandatory, (v) => patch(id, { mandatory: v })),
      );
    } else if (e?.kind === 'survivor') {
      box.append(
        numberField('editor-insp-condition', tx('editor.opt.condition'), e.condition, 1, 100, (n) => patch(id, { condition: n })),
        checkField('editor-insp-mandatory', tx('editor.opt.mandatory'), e.mandatory, (v) => patch(id, { mandatory: v })),
      );
    } else if (pad) {
      box.append(
        selectField('editor-insp-building', tx('editor.opt.building'), buildingOptions(), pad.building, (v) => patch(id, { building: v })),
        numberField('editor-insp-level', tx('editor.opt.level'), pad.level, 1, 9, (n) => patch(id, { level: n })),
      );
      const cost = el(doc, 'fieldset', { class: 'fr-ed-group' }, el(doc, 'legend', { text: tx('editor.inspector.cost') }));
      for (const r of RESOURCE_TYPES) {
        cost.append(numberField(`editor-insp-cost-${r}`, tx(`res.${r}`), pad.cost[r] ?? 0, 0, EDITOR_LIMITS.maxAmount, (n) => {
          const next: Record<string, number> = { ...pad.cost };
          if (n > 0) next[r] = n;
          else delete next[r];
          patch(id, { cost: next });
        }));
      }
      box.append(cost);
      box.append(refChecks('editor-insp-req', tx('editor.inspector.requires'), id, pad.requires, (ids) => patch(id, { requires: ids })));
    }
    const heater = (l.heaters ?? []).find((x) => x.id === id);
    const portable = (l.portableHeaters ?? []).find((x) => x.id === id);
    if (heater) box.append(refChecks('editor-insp-req', tx('editor.inspector.requires'), id, heater.requires, (ids) => patch(id, { requires: ids })));
    if (portable) {
      box.append(
        numberField('editor-insp-fuel', tx('editor.opt.fuel'), portable.fuel ?? 4, 1, 99, (n) => patch(id, { fuel: n })),
        refChecks('editor-insp-req', tx('editor.inspector.requires'), id, portable.requires ?? [], (ids) => patch(id, { requires: ids })),
      );
    }
    if (l.sled?.id === id) box.append(refChecks('editor-insp-req', tx('editor.inspector.requires'), id, l.sled.requires ?? [], (ids) => patch(id, { requires: ids })));
    const zone = (l.avalancheZones ?? []).find((x) => x.id === id);
    if (zone) {
      box.append(
        numberField('editor-insp-zone-width', tx('editor.opt.zoneWidth'), zone.width, 1, 32, (n) => patch(id, { width: n })),
        numberField('editor-insp-zone-height', tx('editor.opt.zoneHeight'), zone.height, 1, 32, (n) => patch(id, { height: n })),
      );
    }
    const actions = el(doc, 'div', { class: 'fr-ed-row' });
    const mv = button('editor-insp-move', tx('editor.inspector.move'), () => {
      ui = { ...ui, moving: !ui.moving };
      say(ui.moving ? tx('editor.moveHint') : '');
      renderPanel();
      canvas?.focus?.({ preventScroll: true });
    });
    mv.setAttribute('aria-pressed', String(ui.moving));
    actions.append(mv);
    if (id !== PLAYER_SPAWN_ID && id !== CAMP_ID) actions.append(button('editor-insp-remove', tx('editor.inspector.remove'), () => take(removeObject(ui, id)), 'danger'));
    box.append(actions);
    return box;
  };

  const toolsPanel = (): DocumentFragment => {
    const f = doc.createDocumentFragment();
    const palette = el(doc, 'div', { class: 'fr-ed-palette', role: 'group', 'aria-label': tx('editor.tab.tools'), 'data-testid': 'editor-palette' });
    for (const t of TOOLS) {
      const b = el(doc, 'button', { type: 'button', class: 'fr-ed-tool', 'data-testid': `editor-tool-${t.id}`, 'aria-pressed': String(ui.tool === t.id), 'aria-keyshortcuts': t.key.toUpperCase() },
        el(doc, 'span', { text: tx(`editor.tool.${t.id}`) }), el(doc, 'kbd', { 'aria-hidden': 'true', text: t.key.toUpperCase() }));
      b.addEventListener('click', () => setTool(t.id));
      palette.append(b);
    }
    f.append(palette, toolOptions(), inspector());
    return f;
  };

  const mapPanel = (): DocumentFragment => {
    const f = doc.createDocumentFragment();
    const l = level();
    f.append(heading(tx('editor.mapSize', { w: l.width, h: l.height })));
    let w = l.width;
    let h = l.height;
    const sizes = el(doc, 'div', { class: 'fr-ed-row' });
    sizes.append(
      numberField('editor-map-width', tx('editor.map.width'), l.width, EDITOR_LIMITS.minWidth, EDITOR_LIMITS.maxWidth, (n) => (w = n)),
      numberField('editor-map-height', tx('editor.map.height'), l.height, EDITOR_LIMITS.minHeight, EDITOR_LIMITS.maxHeight, (n) => (h = n)),
    );
    f.append(sizes, button('editor-map-resize', tx('editor.map.resize'), () => {
      const r = run({ type: 'resize', width: w, height: h });
      if (r.ok) fit();
    }));
    f.append(selectField('editor-map-biome', tx('editor.opt.biome'), [['', tx('editor.biome.none')], ...BIOMES.map((b) => [b.id, tx(`editor.biome.${b.id}`)] as const)], l.biome ?? '', (v) => run({ type: 'setBiome', biome: v === '' ? undefined : v })));
    const fillRow = el(doc, 'div', { class: 'fr-ed-row' });
    fillRow.append(button('editor-map-fill-snow', `${tx('editor.map.fillSnow')} (${ui.opts.snowDepth})`, () => run({ type: 'fillSnow', depth: ui.opts.snowDepth })));
    f.append(fillRow);
    const blank = button('editor-map-new', confirmBlank ? tx('editor.drafts.deleteConfirm') : tx('editor.map.newBlank'), () => {
      if (!confirmBlank) {
        confirmBlank = true;
        renderPanel();
        return;
      }
      confirmBlank = false;
      draftId = null;
      replaceLevel(createBlankLevel());
    }, confirmBlank ? 'danger' : '');
    f.append(blank);
    return f;
  };

  const objectiveSummary = (o: LevelData['objectives'][number]): string => {
    const base = tx(`editor.obj.type.${o.type}`);
    switch (o.type) {
      case 'building': return `${base}: ${tx(`editor.building.${o.building}`)} ${o.level}`;
      case 'rescue': case 'meals': return `${base}: ${o.count}`;
      case 'storage': return `${base}: ${tx(`res.${o.resource}`)} ${o.amount}`;
      case 'assign': return `${base}: ${tx(`editor.role.${o.role}`)}`;
      case 'survive-blizzard': return base;
    }
  };

  const objectivesPanel = (): DocumentFragment => {
    const f = doc.createDocumentFragment();
    const d = objDraft;
    const setD = (p: Partial<ObjectiveDraft>): void => {
      objDraft = { ...objDraft, ...p };
      renderPanel();
    };
    const form = el(doc, 'section', { class: 'fr-ed-group', 'aria-label': tx('editor.obj.add') });
    form.append(heading(tx('editor.obj.add')));
    form.append(selectField('editor-obj-type', tx('editor.obj.type'), OBJECTIVE_TYPES.map((t) => [t, tx(`editor.obj.type.${t}`)] as const), d.type, (v) => setD({ type: v as ObjectiveDraft['type'] })));
    if (d.type === 'building') {
      form.append(
        selectField('editor-obj-building', tx('editor.opt.building'), buildingOptions(), d.building, (v) => setD({ building: v as BuildingType })),
        numberField('editor-obj-level', tx('editor.opt.level'), d.level, 1, 9, (n) => setD({ level: n })),
      );
    } else if (d.type === 'rescue' || d.type === 'meals') {
      form.append(numberField('editor-obj-count', tx('editor.obj.count'), d.count, 1, 99, (n) => setD({ count: n })));
    } else if (d.type === 'storage') {
      form.append(
        selectField('editor-obj-resource', tx('editor.opt.resource'), resourceOptions(), d.resource, (v) => setD({ resource: v as ResourceType })),
        numberField('editor-obj-amount', tx('editor.opt.amount'), d.amount, 1, EDITOR_LIMITS.maxAmount, (n) => setD({ amount: n })),
      );
    } else if (d.type === 'assign') {
      form.append(selectField('editor-obj-role', tx('editor.obj.role'), WORKER_ROLES.map((r) => [r, tx(`editor.role.${r}`)] as const), d.role, (v) => setD({ role: v as WorkerRole })));
    }
    form.append(button('editor-obj-add', tx('editor.obj.add'), () => run({ type: 'addObjective', objective: objectiveFromDraft(objDraft) })));
    f.append(form);
    const l = level();
    const list = el(doc, 'ul', { class: 'fr-ed-list', 'data-testid': 'editor-obj-list' });
    if (l.objectives.length === 0) f.append(note(tx('editor.obj.empty')));
    for (const o of l.objectives) {
      const li = el(doc, 'li', { class: 'fr-ed-item', 'data-testid': `editor-obj-${o.id}` });
      li.append(el(doc, 'strong', { text: `${objectiveSummary(o)} (${o.id})` }));
      li.append(checkField(`editor-obj-required-${o.id}`, tx('editor.obj.required'), l.completionObjectives.includes(o.id), (on) =>
        run({ type: 'setCompletionObjectives', ids: on ? [...l.completionObjectives, o.id] : l.completionObjectives.filter((x) => x !== o.id) })));
      li.append(checkField(`editor-obj-storm-${o.id}`, tx('editor.obj.startsStorm'), l.weather.forecastAfterObjectives.includes(o.id), (on) =>
        run({ type: 'setWeather', patch: { forecastAfterObjectives: on ? [...l.weather.forecastAfterObjectives, o.id] : l.weather.forecastAfterObjectives.filter((x) => x !== o.id) } })));
      li.append(refChecks(`editor-obj-pre-${o.id}`, tx('editor.obj.prerequisites'), o.id, o.prerequisites, (ids) => patch(o.id, { prerequisites: ids })));
      li.append(button(`editor-obj-remove-${o.id}`, tx('editor.obj.remove'), () => take(removeObject(ui, o.id)), 'danger'));
      list.append(li);
    }
    f.append(list);
    return f;
  };

  const weatherPanel = (): DocumentFragment => {
    const f = doc.createDocumentFragment();
    const w = level().weather;
    f.append(
      numberField('editor-weather-forecast', tx('editor.weather.forecastSec'), w.forecastSec, 1, 600, (n) => run({ type: 'setWeather', patch: { forecastSec: n } })),
      numberField('editor-weather-blizzard', tx('editor.weather.blizzardSec'), w.blizzardSec, 30, 60, (n) => run({ type: 'setWeather', patch: { blizzardSec: n } })),
      selectField('editor-weather-severity', tx('editor.weather.severity'), [['mild', tx('editor.weather.mild')], ['severe', tx('editor.weather.severe')]], w.severity, (v) => run({ type: 'setWeather', patch: { severity: v as 'mild' | 'severe' } })),
      checkField('editor-weather-whiteout', tx('editor.weather.whiteout'), w.whiteout === true, (on) => run({ type: 'setWeather', patch: { whiteout: on ? true : undefined } })),
      note(tx('editor.weather.driftHint')),
      note(tx('editor.weather.driftCount', { n: w.driftTiles.length }), 'fr-ed-strong'),
      button('editor-weather-drift-tool', tx('editor.tool.drift'), () => setTool('drift')),
    );
    return f;
  };

  const issuesPanel = (): DocumentFragment => {
    const f = doc.createDocumentFragment();
    f.append(heading(tx('editor.issues.title')));
    if (issues.length === 0) {
      f.append(note(tx('editor.issues.none'), 'fr-ed-ok'));
      return f;
    }
    f.append(note(tx('editor.issues.count', { n: issues.length }), 'fr-ed-strong'));
    const list = el(doc, 'ul', { class: 'fr-ed-list', 'data-testid': 'editor-issues' });
    issues.forEach((i, n) => {
      const li = el(doc, 'li', { class: 'fr-ed-item', 'data-testid': 'editor-issue', 'data-code': i.code, 'data-target': i.target ?? '' });
      const b = el(doc, 'button', { type: 'button', class: 'fr-ed-issue', 'data-testid': `editor-issue-${n}` });
      b.append(el(doc, 'span', { class: 'fr-ed-issue-msg', text: tx(i.key) }), el(doc, 'span', { class: 'fr-ed-issue-detail', lang: 'en', text: i.params.detail }));
      if (i.target) b.append(el(doc, 'span', { class: 'fr-ed-issue-jump', text: tx('editor.issues.jump') }));
      b.addEventListener('click', () => jumpToIssue(i));
      li.append(b);
      list.append(li);
    });
    f.append(list);
    return f;
  };

  // Drafts ------------------------------------------------------------------------------------------

  const refreshDrafts = async (): Promise<void> => {
    const r = await deps.drafts.list();
    if (r.ok) {
      draftList = r.value.drafts;
      corruptIds = r.value.corruptIds;
    } else draftNote = { text: tx(r.error.key), error: true };
    if (tab === 'drafts' && visible) renderPanel();
  };
  const saveDraft = async (): Promise<void> => {
    const name = (draftName.trim() || tx('editor.drafts.defaultName')).slice(0, EDITOR_LIMITS.maxDraftNameLength);
    const r = await deps.drafts.save({ ...(draftId ? { id: draftId } : {}), name, level: level() });
    if (r.ok) {
      draftId = r.value.id;
      draftName = r.value.name;
      draftNote = { text: tx('editor.drafts.saved'), error: false };
    } else draftNote = { text: tx(r.error.key), error: true };
    say(draftNote.text);
    await refreshDrafts();
    if (tab === 'drafts') renderPanel();
  };
  const loadDraft = async (id: string): Promise<void> => {
    const r = await deps.drafts.load(id);
    if (r.ok) {
      draftId = r.value.id;
      draftName = r.value.name;
      draftNote = { text: tx('editor.drafts.loaded'), error: false };
      replaceLevel(r.value.level);
    } else draftNote = { text: tx(r.error.key), error: true };
    say(draftNote.text);
    renderPanel();
  };
  const deleteDraft = async (id: string): Promise<void> => {
    if (confirmDelete !== id) {
      confirmDelete = id;
      renderPanel();
      return;
    }
    confirmDelete = null;
    const r = await deps.drafts.delete(id);
    if (r.ok) {
      if (draftId === id) draftId = null;
      draftNote = { text: tx('editor.drafts.deleted'), error: false };
    } else draftNote = { text: tx(r.error.key), error: true };
    say(draftNote.text);
    await refreshDrafts();
    renderPanel();
  };
  const doExport = (): void => {
    const text = exportLevel(level());
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const slug = (draftName || level().id).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'level';
    const a = el(doc, 'a', { href: url, download: `${slug}.frostline-level.json`, class: 'fr-a11y-sr', tabindex: -1 });
    rootEl?.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    ioNote = { text: tx('editor.io.exported'), error: false };
    say(ioNote.text);
    renderPanel();
  };
  const doImport = async (file: File): Promise<void> => {
    const reject = (key: string, path?: string): void => {
      ioNote = { text: tx('editor.io.rejected', { reason: tx(key) }), ...(path ? { detail: tx('editor.io.where', { path }) } : {}), error: true };
      say(ioNote.text);
      renderPanel();
    };
    if (file.size > EDITOR_LIMITS.maxImportBytes) return reject('editor.import.too-large');
    let text: string;
    try {
      text = await file.text();
    } catch {
      return reject('editor.io.readFailed');
    }
    const r = importLevel(text);
    if (!r.ok) return reject(r.error.key, r.error.path);
    draftId = null;
    draftName = '';
    replaceLevel(r.level);
    ioNote = { text: tx('editor.io.imported'), error: false };
    say(ioNote.text);
    renderPanel();
  };

  const draftsPanel = (): DocumentFragment => {
    const f = doc.createDocumentFragment();
    f.append(heading(tx('editor.drafts.title')));
    const id = nextUid('ed-name');
    const input = el(doc, 'input', { type: 'text', id, 'data-testid': 'editor-draft-name', class: 'fr-ed-input', maxlength: EDITOR_LIMITS.maxDraftNameLength, value: draftName });
    input.addEventListener('input', () => (draftName = input.value));
    f.append(fieldWrap(tx('editor.drafts.name'), input, id));
    f.append(button('editor-draft-save', tx('editor.drafts.save'), () => void saveDraft()));
    if (draftNote) f.append(el(doc, 'p', { class: `fr-ed-note ${draftNote.error ? 'fr-ed-error' : 'fr-ed-ok'}`, role: draftNote.error ? 'alert' : 'status', 'data-testid': 'editor-draft-note', text: draftNote.text }));
    const list = el(doc, 'ul', { class: 'fr-ed-list', 'data-testid': 'editor-draft-list' });
    if (draftList.length === 0 && corruptIds.length === 0) f.append(note(tx('editor.drafts.empty')));
    for (const d of draftList) {
      const li = el(doc, 'li', { class: 'fr-ed-item fr-ed-draft', 'data-testid': `editor-draft-${d.id}` });
      li.append(el(doc, 'span', { class: 'fr-ed-draft-name', text: `${d.name} (${tx('editor.drafts.size', { w: d.width, h: d.height })})` }));
      const row = el(doc, 'div', { class: 'fr-ed-row' });
      row.append(
        button(`editor-draft-load-${d.id}`, tx('editor.drafts.load'), () => void loadDraft(d.id)),
        button(`editor-draft-delete-${d.id}`, confirmDelete === d.id ? tx('editor.drafts.deleteConfirm') : tx('editor.drafts.delete'), () => void deleteDraft(d.id), 'danger'),
      );
      li.append(row);
      list.append(li);
    }
    for (const cid of corruptIds) {
      const li = el(doc, 'li', { class: 'fr-ed-item fr-ed-draft', 'data-testid': `editor-draft-${cid}` });
      li.append(el(doc, 'span', { class: 'fr-ed-draft-name', text: tx('editor.drafts.damaged', { id: cid }) }));
      li.append(button(`editor-draft-delete-${cid}`, confirmDelete === cid ? tx('editor.drafts.deleteConfirm') : tx('editor.drafts.delete'), () => void deleteDraft(cid), 'danger'));
      list.append(li);
    }
    f.append(list);
    f.append(heading(tx('editor.io.title')));
    const fileId = nextUid('ed-file');
    const fileInput = el(doc, 'input', { type: 'file', id: fileId, accept: '.json,application/json', 'data-testid': 'editor-import-input', class: 'fr-a11y-sr', tabindex: -1 });
    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (file) void doImport(file);
    });
    f.append(fileInput);
    f.append(button('editor-import', tx('editor.io.import'), () => fileInput.click()));
    f.append(button('editor-export', tx('editor.io.export'), doExport));
    if (ioNote) {
      const p = el(doc, 'p', { class: `fr-ed-note ${ioNote.error ? 'fr-ed-error' : 'fr-ed-ok'}`, role: ioNote.error ? 'alert' : 'status', 'data-testid': 'editor-io-note' }, ioNote.text);
      if (ioNote.detail) p.append(el(doc, 'br'), ioNote.detail);
      f.append(p);
    }
    return f;
  };

  const helpPanel = (): DocumentFragment => {
    const f = doc.createDocumentFragment();
    f.append(heading(tx('editor.help.title')));
    const ul = el(doc, 'ul', { class: 'fr-ed-list fr-ed-help', 'data-testid': 'editor-help' });
    for (const k of ['arrows', 'apply', 'delete', 'undo', 'pan', 'tools', 'touch', 'mouse', 'escape']) ul.append(el(doc, 'li', { text: tx(`editor.help.${k}`) }));
    f.append(ul);
    return f;
  };

  // ---- chrome: bar, tabs, panel --------------------------------------------------------------------

  const renderPanel = (): void => {
    if (!panelEl) return;
    const active = doc.activeElement as HTMLElement | null;
    const keep = active && panelEl.contains(active) ? active.getAttribute('data-testid') : null;
    const scroll = panelEl.scrollTop;
    panelEl.textContent = '';
    const body = { tools: toolsPanel, map: mapPanel, objectives: objectivesPanel, weather: weatherPanel, issues: issuesPanel, drafts: draftsPanel, help: helpPanel }[tab]();
    panelEl.append(body);
    panelEl.setAttribute('aria-labelledby', `fr-ed-tab-${tab}`);
    panelEl.scrollTop = scroll;
    if (keep) (panelEl.querySelector(`[data-testid="${keep}"]`) as HTMLElement | null)?.focus?.();
  };

  const renderTabs = (): void => {
    if (!tabsEl) return;
    const active = doc.activeElement as HTMLElement | null;
    const keep = active && tabsEl.contains(active) ? active.getAttribute('data-testid') : null;
    tabsEl.textContent = '';
    for (const id of TABS) {
      const count = id === 'issues' && issues.length > 0 ? ` (${issues.length})` : '';
      const b = el(doc, 'button', { type: 'button', role: 'tab', id: `fr-ed-tab-${id}`, class: 'fr-ed-tab', 'data-testid': `editor-tab-${id}`, 'aria-selected': String(tab === id), tabindex: tab === id ? 0 : -1, text: `${tx(`editor.tab.${id}`)}${count}` });
      b.addEventListener('click', () => {
        tab = id;
        confirmDelete = null;
        confirmBlank = false;
        if (id === 'drafts') void refreshDrafts();
        renderTabs();
        renderPanel();
      });
      b.addEventListener('keydown', (e) => {
        const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!dir) return;
        e.preventDefault();
        const next = TABS[(TABS.indexOf(id) + dir + TABS.length) % TABS.length]!;
        tab = next;
        if (next === 'drafts') void refreshDrafts();
        renderTabs();
        renderPanel();
        (tabsEl.querySelector(`[data-testid="editor-tab-${next}"]`) as HTMLElement | null)?.focus();
      });
      tabsEl.append(b);
    }
    if (keep) (tabsEl.querySelector(`[data-testid="${keep}"]`) as HTMLElement | null)?.focus?.();
  };

  const renderBar = (): void => {
    if (!barEl) return;
    const active = doc.activeElement as HTMLElement | null;
    const keep = active && barEl.contains(active) ? active.getAttribute('data-testid') : null;
    barEl.textContent = '';
    const title = el(doc, 'h2', { id: 'fr-ed-title', class: 'fr-ed-title', text: tx('editor.title') });
    const back = button('editor-back', tx('editor.back'), () => {
      say('');
      deps.onExit();
    }, 'secondary');
    const group = el(doc, 'div', { class: 'fr-ed-tools', role: 'group', 'aria-label': tx('editor.title') });
    const undoB = button('editor-undo', tx('editor.undo'), doUndo, 'secondary');
    undoB.disabled = !canUndo(ui.editor);
    undoB.setAttribute('aria-keyshortcuts', 'Control+Z Meta+Z');
    const redoB = button('editor-redo', tx('editor.redo'), doRedo, 'secondary');
    redoB.disabled = !canRedo(ui.editor);
    redoB.setAttribute('aria-keyshortcuts', 'Control+Shift+Z Control+Y Meta+Shift+Z');
    const zOut = button('editor-zoom-out', '\u2212', () => zoomBy(0.8), 'secondary icon');
    zOut.setAttribute('aria-label', tx('editor.zoomOut'));
    const zIn = button('editor-zoom-in', '+', () => zoomBy(1.25), 'secondary icon');
    zIn.setAttribute('aria-label', tx('editor.zoomIn'));
    const zFit = button('editor-zoom-fit', tx('editor.zoomFit'), fit, 'secondary');
    const play = button('editor-playtest', tx('editor.playtest.button'), startPlaytest, issues.length > 0 ? 'blocked' : 'primary');
    play.setAttribute('aria-disabled', String(issues.length > 0));
    group.append(undoB, redoB, zOut, zIn, zFit, play);
    barEl.append(title, back, group);
    if (keep) (barEl.querySelector(`[data-testid="${keep}"]`) as HTMLElement | null)?.focus?.();
  };

  function startPlaytest(): void {
    if (issues.length > 0) {
      say(tx('editor.playtest.blocked'));
      tab = 'issues';
      renderTabs();
      renderPanel();
      return;
    }
    say(tx('editor.playtest.started'));
    deps.onPlaytest(toPlaytestLevel(level()));
  }

  // ---- mount -----------------------------------------------------------------------------------------

  const mount = (): void => {
    resizeObs?.disconnect();
    rootEl?.remove();
    const labelId = 'fr-ed-title';
    rootEl = el(doc, 'div', { class: 'fr-ed', 'data-testid': 'editor', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': labelId, 'data-no-game-keys': true, lang: getLocale() });
    rootEl.hidden = !visible;
    const style = el(doc, 'style');
    style.textContent = EDITOR_CSS;
    barEl = el(doc, 'header', { class: 'fr-ed-bar' });
    viewEl = el(doc, 'div', { class: 'fr-ed-view' });
    canvas = el(doc, 'canvas', { class: 'fr-ed-canvas', 'data-testid': 'editor-canvas', tabindex: 0, role: 'application', 'aria-label': tx('editor.canvasLabel'), 'aria-keyshortcuts': 'ArrowUp ArrowDown ArrowLeft ArrowRight Enter Space Delete' });
    statusEl = el(doc, 'div', { class: 'fr-ed-status', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true', 'data-testid': 'editor-status' });
    statusEl.textContent = message;
    viewEl.append(canvas, statusEl);
    const side = el(doc, 'div', { class: 'fr-ed-side' });
    tabsEl = el(doc, 'div', { class: 'fr-ed-tabs', role: 'tablist', 'aria-label': tx('editor.panelLabel') });
    panelEl = el(doc, 'div', { class: 'fr-ed-panel', role: 'tabpanel', 'data-testid': 'editor-panel' });
    side.append(tabsEl, panelEl);
    rootEl.append(style, barEl, el(doc, 'div', { class: 'fr-ed-main' }, viewEl, side));
    deps.root.append(rootEl);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('keydown', onCanvasKey);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    rootEl.addEventListener('keydown', onRootKey);
    ctx = null;
    viewW = 0;
    viewH = 0;
    renderBar();
    renderTabs();
    renderPanel();
    syncAttrs();
    const View = doc.defaultView as (Window & { ResizeObserver?: typeof ResizeObserver }) | null;
    if (View?.ResizeObserver) {
      resizeObs = new View.ResizeObserver(() => resizeCanvas());
      resizeObs.observe(viewEl);
    }
    if (visible) resizeCanvas();
  };

  unsubLocale = onLocaleChange(() => {
    if (rootEl && visible) mount();
  });

  const show = (): void => {
    visible = true;
    if (!rootEl) mount();
    else rootEl.hidden = false;
    recompute();
    resizeCanvas();
    void refreshDrafts();
    canvas.focus?.({ preventScroll: true });
    deps.announce?.(tx('editor.title'));
    invalidate();
  };

  return {
    open() {
      show();
      say(tx('editor.mapSize', { w: level().width, h: level().height }));
    },
    resume() {
      show();
    },
    close() {
      visible = false;
      if (rootEl) rootEl.hidden = true;
    },
    get visible() {
      return visible;
    },
    level,
    destroy() {
      visible = false;
      unsubLocale?.();
      resizeObs?.disconnect();
      if (validateTimer) clearTimeout(validateTimer);
      if (flashTimer) clearTimeout(flashTimer);
      rootEl?.remove();
      rootEl = null;
    },
  };
}
