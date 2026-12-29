// OWNER: phaser-render-input
// Snapshot -> view mapping. Pure and deterministic: given the previous and current SimSnapshot and
// an interpolation alpha, produce plain view descriptors the Phaser scene draws. No game rules:
// every state shown here comes from the snapshot; nothing is decided or mutated.
import type {
  PadSnapshot,
  PadState,
  ResourceBag,
  SimSnapshot,
  SurvivorStatus,
  Vec2,
} from '../contracts';
import { RESOURCE_TYPES } from '../contracts';
import { buildingTextureKey, PALETTE, resourceTextureKey, snowTextureKey, TILE_PX, type AssetKey } from './render-config';
import { tk } from '../ui/strings';

/** Positions further apart than this (tiles) between snapshots snap instead of interpolating. */
export const TELEPORT_TILES = 2;

export const tileCenterPx = (x: number, y: number): Vec2 => ({ x: (x + 0.5) * TILE_PX, y: (y + 0.5) * TILE_PX });
/** Entity positions are continuous tile coordinates; render them at that point. */
export const worldToPx = (p: Vec2): Vec2 => ({ x: p.x * TILE_PX, y: p.y * TILE_PX });

export function lerpPos(prev: Vec2 | undefined, curr: Vec2, alpha: number): Vec2 {
  if (!prev) return curr;
  const a = Math.min(1, Math.max(0, alpha));
  if (Math.hypot(curr.x - prev.x, curr.y - prev.y) > TELEPORT_TILES) return curr;
  return { x: prev.x + (curr.x - prev.x) * a, y: prev.y + (curr.y - prev.y) * a };
}

export interface SpriteView {
  readonly id: string;
  readonly texture: AssetKey;
  readonly x: number;
  readonly y: number;
  readonly visible: boolean;
  readonly tint: number | null;
  readonly alpha: number;
  readonly angle: number;
  /** World-y sort key for the entity layer. */
  readonly depth: number;
}

export interface PlayerView extends SpriteView {
  readonly flipX: boolean;
  readonly moving: boolean;
  /** Inventory at or above 75% (capacity glow) and full. */
  readonly carryRatio: number;
  readonly carryFull: boolean;
  readonly collapsed: boolean;
}

export interface SurvivorView extends SpriteView {
  readonly status: SurvivorStatus;
  /** Ring shown while warming/resting; 0..1. Null hides the ring. */
  readonly ring: { readonly progress: number; readonly color: number } | null;
  /** Locator marker for separated survivors. */
  readonly locator: boolean;
  readonly label: string | null;
}

export interface PadView extends SpriteView {
  readonly state: PadState;
  /** Text label: cost, LOCKED, BUILD, % etc. Colour states also differ by text (spec 5.2 a11y). */
  readonly label: string;
  readonly ring: number | null;
  /** Outline shape per state, so colour is never the only cue. */
  readonly outline: 'dashed' | 'solid' | 'double' | 'none';
}

export interface CampView {
  readonly x: number;
  readonly y: number;
  readonly innerRadiusPx: number;
  readonly outerRadiusPx: number;
  readonly fuelRatio: number;
  /** 0..1 intensity of the additive warm glow (no opaque circle, spec 5.1). */
  readonly glow: number;
  readonly furnaceLit: boolean;
}

export interface WeatherView {
  readonly overlayAlpha: number;
  /** Relative snowfall particle rate 0..1. */
  readonly snowfall: number;
  readonly tint: number;
}

export interface SceneView {
  readonly tick: number;
  readonly worldWidthPx: number;
  readonly worldHeightPx: number;
  readonly player: PlayerView;
  readonly survivors: readonly SurvivorView[];
  readonly resources: readonly SpriteView[];
  readonly pads: readonly PadView[];
  readonly camp: CampView;
  readonly weather: WeatherView;
}

const SURVIVOR_TEXTURE: Record<SurvivorStatus, AssetKey> = {
  hidden: 'survivor',
  stranded: 'survivor',
  warming: 'survivor',
  following: 'survivor',
  separated: 'survivor',
  resting: 'survivor',
  worker: 'worker',
  collapsed: 'survivor',
};

const SURVIVOR_TINT: Record<SurvivorStatus, number | null> = {
  hidden: null,
  stranded: PALETTE.coldTint,
  warming: null,
  following: null,
  separated: PALETTE.coldTint,
  resting: PALETTE.warmLight,
  worker: null,
  collapsed: PALETTE.collapsedTint,
};

// P1 access_i18n: world labels come from the string table (a11y.world.*), so pad and survivor
// states read in the UI language and never rely on colour alone (spec 5.2).
export function costLabel(cost: ResourceBag): string {
  return RESOURCE_TYPES.filter((r) => (cost[r] ?? 0) > 0)
    .map((r) => tk('a11y.world.cost', { n: cost[r] ?? 0, res: tk(`a11y.world.res.${r}`) }))
    .join(tk('a11y.world.costJoin'));
}

export function padView(p: PadSnapshot): PadView {
  const pos = worldToPx(p.position);
  const pct = `${Math.round(Math.min(1, Math.max(0, p.progress)) * 100)}%`;
  const base = { id: p.id, x: pos.x, y: pos.y, visible: true, angle: 0, depth: pos.y, state: p.state };
  switch (p.state) {
    case 'locked':
      return { ...base, texture: 'build-pad', tint: PALETTE.collapsedTint, alpha: 0.45, label: tk('a11y.world.locked'), ring: null, outline: 'dashed' };
    case 'unaffordable':
      return { ...base, texture: 'build-pad', tint: null, alpha: 0.7, label: costLabel(p.cost), ring: null, outline: 'dashed' };
    case 'affordable':
      return { ...base, texture: 'build-pad', tint: PALETTE.warmLight, alpha: 1, label: tk('a11y.world.build', { detail: costLabel(p.cost) }), ring: null, outline: 'solid' };
    case 'confirming':
      return { ...base, texture: 'build-pad', tint: PALETTE.warmLight, alpha: 1, label: tk('a11y.world.build', { detail: pct }), ring: p.progress, outline: 'double' };
    case 'building':
      return { ...base, texture: buildingTextureKey(p.building), tint: null, alpha: 0.4 + 0.6 * p.progress, label: tk('a11y.world.building', { pct }), ring: p.progress, outline: 'double' };
    case 'built':
      return { ...base, texture: buildingTextureKey(p.building), tint: null, alpha: 1, label: '', ring: null, outline: 'none' };
  }
}

function survivorLabel(s: SimSnapshot['survivors'][number]): string | null {
  if (s.status === 'worker' && s.role) return tk(`a11y.world.role.${s.role}`);
  if (s.status === 'separated') return tk('a11y.world.help');
  if (s.status === 'collapsed') return tk('a11y.world.collapsed');
  return null;
}

export function buildSceneView(curr: SimSnapshot, prev: SimSnapshot | null, alpha: number): SceneView {
  const prevSurv = new Map(prev?.survivors.map((s) => [s.id, s.position]) ?? []);
  const pl = curr.player;
  const pPos = worldToPx(lerpPos(prev?.player.position, pl.position, alpha));
  const carryRatio = pl.capacity > 0 ? Math.min(1, pl.carried / pl.capacity) : 0;

  const player: PlayerView = {
    id: 'player',
    texture: 'player',
    x: pPos.x,
    y: pPos.y,
    visible: true,
    tint: pl.collapsed ? PALETTE.collapsedTint : null,
    alpha: 1,
    angle: pl.collapsed ? 90 : 0,
    depth: pPos.y,
    flipX: pl.facing.x < 0,
    moving: pl.moving,
    carryRatio,
    carryFull: pl.capacity > 0 && pl.carried >= pl.capacity,
    collapsed: pl.collapsed,
  };

  const survivors: SurvivorView[] = curr.survivors.map((s) => {
    const pos = worldToPx(lerpPos(prevSurv.get(s.id), s.position, alpha));
    const ring =
      s.status === 'warming'
        ? { progress: s.progress, color: PALETTE.success }
        : s.status === 'resting'
          ? { progress: s.progress, color: PALETTE.warmLight }
          : null;
    return {
      id: s.id,
      texture: SURVIVOR_TEXTURE[s.status],
      x: pos.x,
      y: pos.y,
      visible: s.status !== 'hidden',
      tint: SURVIVOR_TINT[s.status],
      alpha: 1,
      angle: s.status === 'collapsed' ? 90 : 0,
      depth: pos.y,
      status: s.status,
      ring,
      locator: s.status === 'separated',
      label: survivorLabel(s),
    };
  });

  const resources: SpriteView[] = curr.resources.map((r) => {
    const pos = worldToPx(r.position);
    return {
      id: r.id,
      texture: resourceTextureKey(r.resource),
      x: pos.x,
      y: pos.y,
      visible: r.revealed && r.remaining > 0,
      tint: null,
      alpha: 1,
      angle: 0,
      depth: pos.y,
    };
  });

  const c = curr.camp;
  const campPx = worldToPx(c.position);
  const fuelRatio = c.maxFuel > 0 ? Math.min(1, Math.max(0, c.fuel / c.maxFuel)) : 0;
  const furnaceLit = c.buildings.furnace > 0 ? c.fuel > 0 : true; // unbuilt = campfire
  const camp: CampView = {
    x: campPx.x,
    y: campPx.y,
    innerRadiusPx: c.innerRadius * TILE_PX,
    outerRadiusPx: c.outerRadius * TILE_PX,
    fuelRatio,
    glow: furnaceLit ? 0.35 + 0.45 * (c.buildings.furnace > 0 ? fuelRatio : 0.5) : 0.08,
    furnaceLit,
  };

  const w = curr.weather;
  const weather: WeatherView =
    w.stage === 'blizzard'
      ? { overlayAlpha: w.severity === 'severe' ? 0.45 : 0.3, snowfall: 1, tint: PALETTE.snowShadow }
      : w.stage === 'forecast'
        ? { overlayAlpha: 0.1, snowfall: 0.4, tint: PALETTE.snowShadow }
        : { overlayAlpha: 0, snowfall: w.stage === 'cleared' ? 0 : 0.15, tint: PALETTE.snowShadow };

  return {
    tick: curr.tick,
    worldWidthPx: curr.width * TILE_PX,
    worldHeightPx: curr.height * TILE_PX,
    player,
    survivors,
    resources,
    pads: c.pads.map(padView),
    camp,
    weather,
  };
}

/** Snow tiles whose depth differs from `prev` (all tiles when prev is null or resized). */
export interface SnowTileView {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly depth: number;
  readonly texture: AssetKey;
}

export function snowTileChanges(curr: SimSnapshot, prevSnow: readonly number[] | null): SnowTileView[] {
  const out: SnowTileView[] = [];
  const full = !prevSnow || prevSnow.length !== curr.snow.length;
  for (let i = 0; i < curr.snow.length; i++) {
    const d = curr.snow[i] ?? 0;
    if (!full && prevSnow[i] === d) continue;
    const x = i % curr.width;
    const y = Math.floor(i / curr.width);
    const c = tileCenterPx(x, y);
    out.push({ index: i, x: c.x, y: c.y, depth: d, texture: snowTextureKey(d) });
  }
  return out;
}
