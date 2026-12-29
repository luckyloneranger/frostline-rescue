// P2 environmental hazards (FR-17). Owner: product.
// Fragile ice: a tile cracks as the player crosses it (a crossing is leaving the tile) and breaks into
// water on the Nth crossing, so the player is never standing on a tile that breaks. Stages are
// intact -> cracked -> critical (one crossing left) -> broken.
// Avalanche zone: the warning starts when the player comes near the zone, lasts a fixed time, then the
// zone's open tiles get new snow. A player still inside is slowed by the snow and loses a little
// condition (never collapses from it); anyone who leaves during the warning is untouched.
// State (`GameState.hazards`) is created on first use only, so levels and runs that never use hazards
// keep byte-identical state, checkpoints and hashes. No randomness, no wall clock.
import type { AvalancheZoneDef, BalanceConfig, FragileIceDef, HazardBalance, HazardsSnapshot, IceStage, LevelData } from '../contracts';
import type { SystemContext } from './context';
import type { GameState, HazardState } from './state';

export function hazardConfig(
  level: LevelData,
  balance: BalanceConfig,
): { ice: readonly FragileIceDef[]; zones: readonly AvalancheZoneDef[]; tuning: HazardBalance } | null {
  const ice = level.fragileIce ?? [];
  const zones = level.avalancheZones ?? [];
  return balance.hazards && (ice.length > 0 || zones.length > 0) ? { ice, zones, tuning: balance.hazards } : null;
}

export function iceStage(crossings: number, crossingsToBreak: number): IceStage {
  if (crossings <= 0) return 'intact';
  if (crossings >= crossingsToBreak) return 'broken';
  return crossings === crossingsToBreak - 1 ? 'critical' : 'cracked';
}

function ensure(state: GameState): HazardState {
  return (state.hazards ??= { crossings: {}, broken: [], avalanches: {} });
}

export function iceTileIndex(level: LevelData, d: FragileIceDef): number {
  return Math.floor(d.y) * level.width + Math.floor(d.x);
}

/** Distance in tiles from a point to a tile rectangle (0 inside). */
export function distanceToZone(x: number, y: number, z: AvalancheZoneDef): number {
  const nx = Math.max(z.x, Math.min(x, z.x + z.width));
  const ny = Math.max(z.y, Math.min(y, z.y + z.height));
  return Math.hypot(x - nx, y - ny);
}

export function insideZone(x: number, y: number, z: AvalancheZoneDef): boolean {
  return x >= z.x && x < z.x + z.width && y >= z.y && y < z.y + z.height;
}

export function warningTicks(tuning: HazardBalance, dt: number): number {
  return Math.max(1, Math.round(tuning.avalancheWarningSec / dt));
}

/** Hazard step, called from stepPickups right after the portable heater step. */
export function stepHazards(state: GameState, ctx: SystemContext): void {
  const cfg = hazardConfig(ctx.level, ctx.balance);
  if (!cfg) return;
  const { level } = ctx;
  const p = state.player;

  // Fragile ice: count a crossing when the player leaves an ice tile.
  if (cfg.ice.length > 0) {
    const tileIdx = Math.floor(p.pos.y) * level.width + Math.floor(p.pos.x);
    const here = cfg.ice.find((d) => iceTileIndex(level, d) === tileIdx);
    const hz = state.hazards;
    const prevIdx = hz?.onIce;
    const hereIdx = here ? tileIdx : undefined;
    if (hz && prevIdx !== undefined && prevIdx !== hereIdx) {
      const left = cfg.ice.find((d) => iceTileIndex(level, d) === prevIdx);
      delete hz.onIce;
      if (left) {
        const before = hz.crossings[left.id] ?? 0;
        const after = before + 1;
        hz.crossings[left.id] = after;
        const stage = iceStage(after, cfg.tuning.iceCrossingsToBreak);
        if (stage !== 'intact') {
          if (stage === 'broken' && !hz.broken.includes(prevIdx)) {
            hz.broken.push(prevIdx);
            hz.broken.sort((a, b) => a - b);
          }
          ctx.emit({ type: 'IceStageChanged', hazardId: left.id, stage, x: Math.floor(left.x), y: Math.floor(left.y) });
        }
      }
    }
    if (hereIdx !== undefined && here && (state.hazards?.crossings[here.id] ?? 0) < cfg.tuning.iceCrossingsToBreak) {
      ensure(state).onIce = hereIdx;
    }
  }

  // Avalanche zones, in id order.
  const zones = [...cfg.zones].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const z of zones) {
    const entry = state.hazards?.avalanches[z.id];
    if (!entry) {
      if (distanceToZone(p.pos.x, p.pos.y, z) <= cfg.tuning.avalancheTriggerRadius) {
        ensure(state).avalanches[z.id] = { phase: 'warning', ticksLeft: warningTicks(cfg.tuning, ctx.dt) };
        ctx.emit({ type: 'AvalancheWarning', hazardId: z.id, warningSec: cfg.tuning.avalancheWarningSec });
      }
      continue;
    }
    if (entry.phase !== 'warning') continue;
    entry.ticksLeft -= 1;
    if (entry.ticksLeft > 0) continue;
    entry.ticksLeft = 0;
    entry.phase = 'fallen';
    const depth = Math.max(1, Math.min(3, Math.round(cfg.tuning.avalancheSnowDepth)));
    for (let ty = Math.max(0, z.y); ty < Math.min(level.height, z.y + z.height); ty++) {
      for (let tx = Math.max(0, z.x); tx < Math.min(level.width, z.x + z.width); tx++) {
        if ((level.collision[ty]?.[tx] ?? '#') !== '.') continue;
        const idx = ty * level.width + tx;
        if ((state.snow[idx] ?? 0) < depth) state.snow[idx] = depth;
        delete p.clearProgress[String(idx)];
      }
    }
    const buried = !p.collapsed && insideZone(p.pos.x, p.pos.y, z);
    if (buried) p.condition = Math.max(Math.min(p.condition, 1), p.condition - cfg.tuning.avalancheBuriedLoss);
    ctx.emit({ type: 'AvalancheFell', hazardId: z.id, buried });
  }
}

/** Snapshot view; null for levels without hazards. */
export function buildHazardsSnapshot(state: GameState, level: LevelData, balance: BalanceConfig, tickSec: number): HazardsSnapshot | null {
  const cfg = hazardConfig(level, balance);
  if (!cfg) return null;
  const n = cfg.tuning.iceCrossingsToBreak;
  return {
    ice: cfg.ice.map((d) => {
      const crossings = state.hazards?.crossings[d.id] ?? 0;
      return {
        id: d.id,
        position: { x: Math.floor(d.x) + 0.5, y: Math.floor(d.y) + 0.5 },
        stage: iceStage(crossings, n),
        crossings,
        crossingsLeft: Math.max(0, n - crossings),
      };
    }),
    avalanches: cfg.zones.map((z) => {
      const e = state.hazards?.avalanches[z.id];
      return {
        id: z.id,
        rect: { x: z.x, y: z.y, width: z.width, height: z.height },
        phase: e ? e.phase : ('idle' as const),
        remainingSec: e && e.phase === 'warning' ? e.ticksLeft * tickSec : 0,
      };
    }),
  };
}
