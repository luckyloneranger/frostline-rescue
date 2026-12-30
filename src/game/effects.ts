// OWNER: phaser-render-input
// Event-driven animation and audio cues (spec 8, 11.7). One-time effects come ONLY from
// SimSnapshot.events, never from diffing scene state. Pure mapping; the scene plays the cues.
import type { DomainEvent, SimSnapshot } from '../contracts';
import { tileCenterPx, worldToPx } from './view-model';

export type CueKind =
  | 'snow-puff'
  | 'reveal'
  | 'pickup-burst'
  | 'carry-full'
  | 'deposit-trail'
  | 'survivor-found'
  | 'survivor-warming'
  | 'rescue-chime'
  | 'survivor-separated'
  | 'collapse'
  | 'recover'
  | 'build-start'
  | 'build-complete'
  | 'shovel-upgrade'
  | 'fuel-added'
  | 'fuel-low'
  | 'furnace-out'
  | 'forecast'
  | 'blizzard-start'
  | 'blizzard-end'
  | 'snow-drift'
  | 'ice-crack'
  | 'ice-break'
  | 'avalanche-warning'
  | 'avalanche-fall'
  | 'level-complete'
  | 'level-failed';

export interface EffectCue {
  readonly kind: CueKind;
  readonly tick: number;
  /** World px; null for screen-wide cues. */
  readonly x: number | null;
  readonly y: number | null;
  /** Particle cue: suppressed when reduced particles is on. Audio still plays. */
  readonly particles: boolean;
  /** Important warning: must pair sound with a visual (spec 5.2 accessibility). */
  readonly warning: boolean;
  readonly sound: string | null;
}

export interface EffectOptions {
  readonly reducedParticles: boolean;
}

function at(kind: CueKind, tick: number, p: { x: number; y: number } | null, sound: string | null, particles = true, warning = false): EffectCue {
  return { kind, tick, x: p ? p.x : null, y: p ? p.y : null, particles, warning, sound };
}

export function cueForEvent(e: DomainEvent, snap: SimSnapshot): EffectCue | null {
  const surv = (id: string) => {
    const s = snap.survivors.find((v) => v.id === id);
    return s ? worldToPx(s.position) : null;
  };
  const pad = (id: string) => {
    const p = snap.camp.pads.find((v) => v.id === id);
    return p ? worldToPx(p.position) : null;
  };
  const camp = worldToPx(snap.camp.position);
  const player = worldToPx(snap.player.position);
  const t = e.tick;
  switch (e.type) {
    case 'SnowDepthReduced':
      return at('snow-puff', t, tileCenterPx(e.x, e.y), 'shovel');
    case 'TileRevealed':
      return e.entityIds.length > 0 ? at('reveal', t, tileCenterPx(e.x, e.y), 'reveal') : null;
    case 'ResourceCollected': {
      const r = snap.resources.find((v) => v.id === e.entityId);
      return at('pickup-burst', t, r ? worldToPx(r.position) : player, 'pickup');
    }
    case 'InventoryFull':
      return at('carry-full', t, player, 'carry-full', false);
    case 'ResourcesDeposited':
      return at('deposit-trail', t, camp, 'deposit');
    case 'SurvivorFound':
      return at('survivor-found', t, surv(e.survivorId), 'survivor-found');
    case 'SurvivorWarmingStarted':
      return at('survivor-warming', t, surv(e.survivorId), null);
    case 'SurvivorRescued':
      return at('rescue-chime', t, surv(e.survivorId), 'rescue-chime');
    case 'SurvivorSeparated':
      return at('survivor-separated', t, surv(e.survivorId), 'warning', false, true);
    case 'SurvivorCollapsed':
      return at('collapse', t, surv(e.survivorId), 'warning', false, true);
    case 'PlayerCollapsed':
      return at('collapse', t, player, 'warning', false, true);
    case 'SurvivorRecovered':
      return at('recover', t, surv(e.survivorId), 'recover');
    case 'BuildStarted':
      return at('build-start', t, pad(e.padId), 'build');
    case 'BuildingCompleted':
      return at('build-complete', t, pad(e.padId), 'build-complete');
    case 'ShovelUpgraded':
      return at('shovel-upgrade', t, player, 'upgrade');
    case 'FuelAdded':
      return at('fuel-added', t, camp, 'fuel');
    case 'FuelLow':
      return at('fuel-low', t, camp, 'warning', false, true);
    case 'FurnaceOut':
      return at('furnace-out', t, camp, 'warning', false, true);
    case 'ForecastStarted':
      return at('forecast', t, null, 'blizzard-warning', false, true);
    case 'BlizzardStarted':
      return at('blizzard-start', t, null, 'wind', true, true);
    case 'BlizzardEnded':
      return at('blizzard-end', t, null, 'calm', false);
    case 'IceStageChanged': {
      const pos = tileCenterPx(e.x, e.y);
      return e.stage === 'broken' ? at('ice-break', t, pos, 'ice-break', true, true) : at('ice-crack', t, pos, 'ice-crack', false, true);
    }
    case 'AvalancheWarning':
      return at('avalanche-warning', t, null, 'avalanche-warning', false, true);
    case 'AvalancheFell':
      return at('avalanche-fall', t, null, 'avalanche-fall', true, true);
    case 'FinaleStarted':
      return e.kind === 'sled' ? at('avalanche-fall', t, null, 'avalanche-fall', true, true) : at('forecast', t, null, 'blizzard-warning', false, true);
    case 'WolfPackArrived':
      return at('forecast', t, null, 'blizzard-warning', false, true);
    case 'FireRaided':
      return at('fuel-low', t, camp, 'warning', false, true);
    case 'FinaleWon':
      return at('blizzard-end', t, null, 'calm', false);
    case 'SnowDrifted':
      return at('snow-drift', t, null, 'wind');
    case 'LevelCompleted':
      return at('level-complete', t, null, 'win', true);
    case 'LevelFailed':
      return at('level-failed', t, null, 'fail', false, true);
    default:
      return null;
  }
}

/** Cues for the events of one snapshot, in event order. Reduced particles drops only particle-only cues without sound. */
export function cuesForSnapshot(snap: SimSnapshot, opts: EffectOptions = { reducedParticles: false }): EffectCue[] {
  const out: EffectCue[] = [];
  for (const e of snap.events) {
    const c = cueForEvent(e, snap);
    if (!c) continue;
    if (opts.reducedParticles && c.particles && !c.warning) out.push({ ...c, particles: false });
    else out.push(c);
  }
  return out;
}
