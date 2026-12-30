// Pure audio plan (spec 8): which sounds a snapshot calls for. No Web Audio here, so it is testable.
// Every important sound has a visual partner elsewhere (HUD announcements, cue rings), so the game
// stays readable when muted. All sounds are synthesised from these parameters at runtime
// (original, no audio files); provenance in docs/asset-provenance.md.
import type { ResourceType, SimSnapshot } from '../contracts';
import { ripSize } from '../content/rope-feel';

export interface Tone {
  /** Oscillator frequency, or the band-pass centre for 'noise'. */
  readonly freq: number;
  readonly slideTo?: number;
  readonly dur: number;
  /** 'noise' is filtered white noise (crunch, thump, gust). */
  readonly type: 'sine' | 'triangle' | 'square' | 'sawtooth' | 'noise';
  readonly gain: number;
  /** Seconds after the sound starts. */
  readonly delay?: number;
  /** Band-pass Q for 'noise' tones. */
  readonly q?: number;
}

export type SoundName =
  | 'step'
  | 'shovel'
  | 'pickup-wood'
  | 'pickup-coal'
  | 'pickup-food'
  | 'pickup-scrap'
  | 'rope-rip'
  | 'rope-rip-big'
  | 'rope-rip-huge'
  | 'wolf-growl'
  | 'wolf-bite'
  | 'wolf-caught'
  | 'gust'
  | 'inventory-full'
  | 'deposit'
  | 'survivor-found'
  | 'rescue'
  | 'survivor-lost'
  | 'worker'
  | 'build-start'
  | 'build-complete'
  | 'upgrade'
  | 'sled'
  | 'ice-crack'
  | 'ice-break'
  | 'avalanche-warning'
  | 'avalanche-fall'
  | 'wolf-howl'
  | 'flare'
  | 'fire-hit'
  | 'fuel-add'
  | 'low-fuel'
  | 'furnace-out'
  | 'forecast'
  | 'blizzard-start'
  | 'blizzard-end'
  | 'checkpoint'
  | 'objective'
  | 'collapse'
  | 'rejected'
  | 'fail'
  | 'complete'
  | 'ui-tap'
  | 'ui-confirm'
  | 'ui-back'
  | 'ui-toggle';

/** Menu and UI interaction sounds the UI layer may request through AudioEngine.playUi. */
export type UiSound = Extract<SoundName, `ui-${string}`>;
export const UI_SOUNDS: readonly UiSound[] = ['ui-tap', 'ui-confirm', 'ui-back', 'ui-toggle'];

const PICKUP_FREQ: Record<ResourceType, number> = { wood: 220, coal: 160, food: 440, scrap: 600 };

/** The rope snaps tight, then packed snow tears out in a run of cracks and lands with a thud. */
function rip(cracks: number, thud: number, chime: readonly number[]): readonly Tone[] {
  const out: Tone[] = [
    { freq: 210, slideTo: 640, dur: 0.09, type: 'sawtooth', gain: 0.05 },
    { freq: 3000, dur: 0.05, type: 'noise', gain: 0.12, q: 1.5 },
  ];
  for (let i = 0; i < cracks; i++) out.push({ freq: 1900 - (i / cracks) * 1200, dur: 0.08 + i * 0.008, type: 'noise', gain: 0.12, q: 0.8, delay: 0.05 + i * 0.038 });
  const land = 0.07 + cracks * 0.038;
  out.push({ freq: 130, slideTo: 45, dur: 0.18 + thud * 0.12, type: 'sine', gain: 0.11 + thud * 0.02, delay: land }, { freq: 260, dur: 0.2 + thud * 0.15, type: 'noise', gain: 0.1, q: 0.5, delay: land });
  chime.forEach((freq, i) => out.push({ freq, dur: 0.16 + i * 0.05, type: 'triangle', gain: 0.09, delay: land + 0.04 + i * 0.07 }));
  return out;
}

export const SOUNDS: Readonly<Record<SoundName, readonly Tone[]>> = {
  'rope-rip': rip(4, 0, []),
  'rope-rip-big': rip(8, 1, [523, 784]),
  'rope-rip-huge': rip(13, 2, [523, 659, 784, 1047]),
  'wolf-growl': [
    { freq: 92, slideTo: 70, dur: 0.55, type: 'sawtooth', gain: 0.09 },
    { freq: 97, slideTo: 74, dur: 0.55, type: 'sawtooth', gain: 0.07, delay: 0.03 },
    { freq: 320, dur: 0.5, type: 'noise', gain: 0.06, q: 1.4 },
  ],
  'wolf-bite': [
    { freq: 420, slideTo: 150, dur: 0.14, type: 'sawtooth', gain: 0.09 },
    { freq: 2300, dur: 0.05, type: 'noise', gain: 0.12, q: 2, delay: 0.08 },
    { freq: 140, slideTo: 60, dur: 0.22, type: 'sine', gain: 0.12, delay: 0.09 },
  ],
  // A yelp, then a short lift for the prize.
  'wolf-caught': [
    { freq: 620, slideTo: 980, dur: 0.09, type: 'triangle', gain: 0.09 },
    { freq: 900, slideTo: 480, dur: 0.16, type: 'triangle', gain: 0.08, delay: 0.09 },
    { freq: 587, dur: 0.12, type: 'sine', gain: 0.11, delay: 0.28 },
    { freq: 880, dur: 0.24, type: 'sine', gain: 0.11, delay: 0.39 },
  ],
  // A whoosh that swells and dies away, with the fire guttering under it.
  gust: [
    { freq: 500, dur: 0.5, type: 'noise', gain: 0.09, q: 0.9 },
    { freq: 1100, dur: 0.6, type: 'noise', gain: 0.11, q: 1.2, delay: 0.16 },
    { freq: 700, dur: 0.7, type: 'noise', gain: 0.07, q: 0.9, delay: 0.4 },
    { freq: 180, slideTo: 80, dur: 0.5, type: 'sine', gain: 0.07, delay: 0.2 },
  ],
  step: [{ freq: 380, dur: 0.06, type: 'noise', gain: 0.05, q: 1.2 }],
  // Crunch plus a falling scrape; the engine varies pitch per hit so repeats do not sound identical.
  shovel: [
    { freq: 1400, dur: 0.07, type: 'noise', gain: 0.07, q: 0.9 },
    { freq: 300, slideTo: 140, dur: 0.09, type: 'triangle', gain: 0.06 },
  ],
  'pickup-wood': [
    { freq: PICKUP_FREQ.wood, dur: 0.08, type: 'triangle', gain: 0.1 },
    { freq: 900, dur: 0.03, type: 'noise', gain: 0.04, q: 3 },
  ],
  'pickup-coal': [
    { freq: PICKUP_FREQ.coal, dur: 0.1, type: 'square', gain: 0.05 },
    { freq: 2200, dur: 0.04, type: 'noise', gain: 0.04, q: 2, delay: 0.02 },
  ],
  'pickup-food': [{ freq: PICKUP_FREQ.food, slideTo: 520, dur: 0.1, type: 'sine', gain: 0.1 }],
  'pickup-scrap': [
    { freq: PICKUP_FREQ.scrap, dur: 0.06, type: 'square', gain: 0.05 },
    { freq: 780, dur: 0.05, type: 'square', gain: 0.04, delay: 0.06 },
  ],
  'inventory-full': [
    { freq: 200, dur: 0.08, type: 'square', gain: 0.05 },
    { freq: 200, dur: 0.08, type: 'square', gain: 0.05, delay: 0.11 },
  ],
  deposit: [
    { freq: 330, dur: 0.08, type: 'triangle', gain: 0.09 },
    { freq: 440, dur: 0.08, type: 'triangle', gain: 0.09, delay: 0.07 },
    { freq: 500, dur: 0.12, type: 'noise', gain: 0.03, q: 1, delay: 0.02 },
  ],
  'survivor-found': [
    { freq: 587, dur: 0.12, type: 'sine', gain: 0.09 },
    { freq: 880, dur: 0.18, type: 'sine', gain: 0.07, delay: 0.1 },
  ],
  // Short musical lift (spec 8) on the effects bus, so it stays audible with music muted.
  rescue: [
    { freq: 523, dur: 0.14, type: 'sine', gain: 0.12 },
    { freq: 659, dur: 0.14, type: 'sine', gain: 0.12, delay: 0.12 },
    { freq: 784, dur: 0.22, type: 'sine', gain: 0.12, delay: 0.24 },
  ],
  'survivor-lost': [
    { freq: 440, slideTo: 330, dur: 0.25, type: 'triangle', gain: 0.08 },
  ],
  worker: [
    { freq: 392, dur: 0.07, type: 'triangle', gain: 0.08 },
    { freq: 523, dur: 0.09, type: 'triangle', gain: 0.08, delay: 0.07 },
  ],
  'build-start': [
    { freq: 160, dur: 0.06, type: 'noise', gain: 0.08, q: 2 },
    { freq: 160, dur: 0.06, type: 'noise', gain: 0.08, q: 2, delay: 0.14 },
  ],
  'build-complete': [
    { freq: 180, dur: 0.07, type: 'noise', gain: 0.08, q: 2 },
    { freq: 392, dur: 0.12, type: 'triangle', gain: 0.1, delay: 0.08 },
    { freq: 587, dur: 0.2, type: 'triangle', gain: 0.1, delay: 0.2 },
  ],
  upgrade: [
    { freq: 660, slideTo: 990, dur: 0.18, type: 'triangle', gain: 0.08 },
    { freq: 1320, dur: 0.12, type: 'sine', gain: 0.05, delay: 0.16 },
  ],
  sled: [
    { freq: 700, dur: 0.2, type: 'noise', gain: 0.05, q: 0.7 },
    { freq: 494, dur: 0.1, type: 'triangle', gain: 0.07, delay: 0.05 },
  ],
  // Hazards (FR-17): every one pairs with a HUD chip and an icon, so sound is never the only signal.
  'ice-crack': [
    { freq: 2400, dur: 0.04, type: 'noise', gain: 0.08, q: 4 },
    { freq: 1800, dur: 0.05, type: 'noise', gain: 0.06, q: 4, delay: 0.07 },
  ],
  'ice-break': [
    { freq: 2000, dur: 0.06, type: 'noise', gain: 0.09, q: 3 },
    { freq: 220, slideTo: 90, dur: 0.35, type: 'noise', gain: 0.08, q: 0.6, delay: 0.05 },
  ],
  'avalanche-warning': [
    { freq: 392, dur: 0.14, type: 'square', gain: 0.07 },
    { freq: 330, dur: 0.14, type: 'square', gain: 0.07, delay: 0.2 },
    { freq: 392, dur: 0.14, type: 'square', gain: 0.07, delay: 0.4 },
  ],
  'avalanche-fall': [
    { freq: 120, slideTo: 60, dur: 0.9, type: 'noise', gain: 0.1, q: 0.5 },
    { freq: 70, dur: 0.6, type: 'sine', gain: 0.1 },
  ],
  // Two voices, the second a little higher and later, like a pack answering.
  'wolf-howl': [
    { freq: 310, slideTo: 520, dur: 0.45, type: 'triangle', gain: 0.1 },
    { freq: 520, slideTo: 390, dur: 0.9, type: 'triangle', gain: 0.1, delay: 0.42 },
    { freq: 370, slideTo: 620, dur: 0.4, type: 'triangle', gain: 0.06, delay: 0.75 },
    { freq: 620, slideTo: 440, dur: 0.9, type: 'triangle', gain: 0.06, delay: 1.12 },
  ],
  flare: [
    { freq: 500, slideTo: 1500, dur: 0.7, type: 'sine', gain: 0.07 },
    { freq: 1800, dur: 0.6, type: 'noise', gain: 0.05, q: 1.2 },
    { freq: 300, dur: 0.25, type: 'noise', gain: 0.1, q: 0.6, delay: 0.7 },
  ],
  'fire-hit': [
    { freq: 180, slideTo: 70, dur: 0.3, type: 'sine', gain: 0.13 },
    { freq: 900, dur: 0.45, type: 'noise', gain: 0.09, q: 0.6, delay: 0.04 },
  ],
  'fuel-add': [
    { freq: 220, dur: 0.25, type: 'noise', gain: 0.07, q: 0.6 },
    { freq: 110, slideTo: 165, dur: 0.2, type: 'sine', gain: 0.06 },
  ],
  // Low and soft, two notes, rate-limited by COOLDOWN_SEC so it does not become irritating.
  'low-fuel': [
    { freq: 330, dur: 0.18, type: 'triangle', gain: 0.1 },
    { freq: 262, dur: 0.24, type: 'triangle', gain: 0.1, delay: 0.2 },
  ],
  'furnace-out': [
    { freq: 262, slideTo: 196, dur: 0.4, type: 'sawtooth', gain: 0.06 },
    { freq: 300, dur: 0.3, type: 'noise', gain: 0.04, q: 0.5 },
  ],
  forecast: [
    { freq: 494, dur: 0.16, type: 'sine', gain: 0.09 },
    { freq: 494, dur: 0.16, type: 'sine', gain: 0.09, delay: 0.3 },
    { freq: 392, dur: 0.3, type: 'sine', gain: 0.09, delay: 0.6 },
  ],
  'blizzard-start': [
    { freq: 600, dur: 0.8, type: 'noise', gain: 0.08, q: 0.4 },
    { freq: 147, slideTo: 131, dur: 0.6, type: 'sawtooth', gain: 0.05 },
  ],
  'blizzard-end': [
    { freq: 523, dur: 0.15, type: 'sine', gain: 0.09 },
    { freq: 698, dur: 0.25, type: 'sine', gain: 0.09, delay: 0.14 },
  ],
  checkpoint: [{ freq: 880, dur: 0.1, type: 'sine', gain: 0.06 }],
  objective: [
    { freq: 659, dur: 0.1, type: 'sine', gain: 0.09 },
    { freq: 988, dur: 0.16, type: 'sine', gain: 0.08, delay: 0.09 },
  ],
  collapse: [{ freq: 300, slideTo: 120, dur: 0.5, type: 'triangle', gain: 0.1 }],
  rejected: [{ freq: 180, dur: 0.06, type: 'square', gain: 0.04 }],
  fail: [
    { freq: 392, dur: 0.25, type: 'triangle', gain: 0.1 },
    { freq: 311, dur: 0.25, type: 'triangle', gain: 0.1, delay: 0.24 },
    { freq: 262, dur: 0.5, type: 'triangle', gain: 0.1, delay: 0.48 },
  ],
  complete: [
    { freq: 392, dur: 0.16, type: 'sine', gain: 0.12 },
    { freq: 523, dur: 0.16, type: 'sine', gain: 0.12, delay: 0.14 },
    { freq: 659, dur: 0.16, type: 'sine', gain: 0.12, delay: 0.28 },
    { freq: 1047, dur: 0.4, type: 'sine', gain: 0.12, delay: 0.42 },
  ],
  'ui-tap': [{ freq: 1200, dur: 0.03, type: 'sine', gain: 0.05 }],
  'ui-confirm': [
    { freq: 880, dur: 0.05, type: 'sine', gain: 0.06 },
    { freq: 1175, dur: 0.07, type: 'sine', gain: 0.06, delay: 0.05 },
  ],
  'ui-back': [{ freq: 900, slideTo: 600, dur: 0.07, type: 'sine', gain: 0.05 }],
  'ui-toggle': [{ freq: 1000, dur: 0.025, type: 'square', gain: 0.025 }],
};

/** Minimum seconds between two plays of a sound (warnings and rapid repeats). */
export const COOLDOWN_SEC: Readonly<Partial<Record<SoundName, number>>> = {
  'low-fuel': 8,
  'ice-crack': 0.5,
  'inventory-full': 2,
  rejected: 0.5,
  shovel: 0.05,
  checkpoint: 1,
};

/** Seconds between footsteps while the player moves. */
export const STEP_INTERVAL_SEC = 0.34;

/** Haptic patterns (ms) for the cues that warrant one; honoured only when settings.haptics is on. */
export const HAPTICS: Readonly<Partial<Record<SoundName, number | readonly number[]>>> = {
  rescue: [30, 40, 30],
  'rope-rip': 25,
  'rope-rip-big': [30, 30, 50],
  'rope-rip-huge': [30, 30, 40, 30, 90],
  'wolf-bite': 120,
  'wolf-caught': [30, 40, 60],
  'low-fuel': 60,
  'furnace-out': [80, 60, 80],
  'blizzard-start': [120, 80, 120],
  'avalanche-fall': [120, 80, 120],
  'fire-hit': 80,
  collapse: 150,
  complete: [40, 50, 40, 50, 80],
  'build-complete': 30,
};

/** Returns a gate that answers whether a sound may play now, recording the play when it may. */
export function createCueLimiter(): (name: SoundName, nowSec: number) => boolean {
  const last = new Map<SoundName, number>();
  return (name, nowSec) => {
    const cd = COOLDOWN_SEC[name];
    if (cd === undefined) return true;
    const prev = last.get(name);
    if (prev !== undefined && nowSec - prev < cd) return false;
    last.set(name, nowSec);
    return true;
  };
}

/** Pitch multipliers cycled for repeated shovel hits (spec 8: enough variation to avoid repetition). */
export const SHOVEL_VARIATION: readonly number[] = [1, 0.91, 1.07, 0.96, 1.12];

/** One-shot sounds for the events of one snapshot. Repeats of a sound within one step play once. */
export function soundsForSnapshot(snap: SimSnapshot): SoundName[] {
  const out: SoundName[] = [];
  const add = (s: SoundName): void => {
    if (!out.includes(s)) out.push(s);
  };
  for (const e of snap.events) {
    switch (e.type) {
      case 'SnowDepthReduced':
        add('shovel');
        break;
      case 'SnowRoped': {
        const size = ripSize(e.tiles.length);
        add(size === 'small' ? 'rope-rip' : `rope-rip-${size}`);
        break;
      }
      case 'ResourceCollected':
        add(`pickup-${e.resource}` as SoundName);
        break;
      case 'InventoryFull':
        add('inventory-full');
        break;
      case 'ResourcesDeposited':
        add('deposit');
        break;
      case 'SurvivorFound':
      case 'SurvivorRecovered':
        add('survivor-found');
        break;
      case 'SurvivorRescued':
        add('rescue');
        break;
      case 'SurvivorSeparated':
      case 'SurvivorCollapsed':
        add('survivor-lost');
        break;
      case 'WorkerAssigned':
        add('worker');
        break;
      case 'BuildStarted':
        add('build-start');
        break;
      case 'BuildingCompleted':
        add('build-complete');
        break;
      case 'ShovelUpgraded':
        add('upgrade');
        break;
      case 'SledAttached':
        add('sled');
        break;
      case 'IceStageChanged':
        add(e.stage === 'broken' ? 'ice-break' : 'ice-crack');
        break;
      case 'AvalancheWarning':
        add('avalanche-warning');
        break;
      case 'AvalancheFell':
        add('avalanche-fall');
        break;
      case 'FuelAdded':
        add('fuel-add');
        break;
      case 'FuelLow':
        add('low-fuel');
        break;
      case 'FurnaceOut':
        add('furnace-out');
        break;
      case 'ForecastStarted':
        add('forecast');
        break;
      case 'BlizzardStarted':
        add('blizzard-start');
        break;
      case 'BlizzardEnded':
        add('blizzard-end');
        break;
      case 'CheckpointCreated':
        add('checkpoint');
        break;
      case 'ObjectiveCompleted':
        add('objective');
        break;
      case 'PlayerChilled':
        add('low-fuel');
        break;
      case 'SurvivorFroze':
        add('survivor-lost');
        break;
      case 'WolfStalks':
        add('wolf-growl');
        break;
      case 'WolfBit':
        add('wolf-bite');
        break;
      case 'WolfCaught':
        add('wolf-caught');
        break;
      case 'FinaleStarted':
        if (e.kind === 'wolves') add('wolf-howl');
        else if (e.kind === 'rescue') add('flare');
        else add('avalanche-fall');
        break;
      case 'WolfPackArrived':
        add('wolf-howl');
        break;
      case 'FireRaided':
        add('fire-hit');
        break;
      case 'FinaleWon':
        add('blizzard-end');
        break;
      case 'GustHit':
        add('gust');
        break;
      case 'UpgradeChosen':
        add('upgrade');
        break;
      case 'CoalDugUp':
        add('objective');
        break;
      case 'PlayerCollapsed':
        add('collapse');
        break;
      case 'ActionRejected':
        add('rejected');
        break;
      case 'LevelFailed':
        add('fail');
        break;
      case 'LevelCompleted':
        add('complete');
        break;
      default:
        break;
    }
  }
  return out;
}

/** Wind loudness 0..1 by weather (spec 8: layered wind tied to weather state). */
export function windLevel(snap: SimSnapshot): number {
  switch (snap.weather.stage) {
    case 'forecast':
      return 0.25;
    case 'blizzard':
      return snap.weather.severity === 'severe' ? 1 : 0.75;
    case 'finale':
      return snap.finale?.kind === 'sled' ? 1 : 0.35 + finaleTension(snap) * 0.4;
    case 'cleared':
      return 0.1;
    default:
      return 0.12;
  }
}

/** Second, higher wind layer ("howl") that only joins in the storm, so wind is layered rather than louder. */
export function gustLevel(snap: SimSnapshot): number {
  if (snap.weather.stage === 'blizzard') return snap.weather.severity === 'severe' ? 1 : 0.6;
  if (snap.weather.stage === 'forecast') return 0.15;
  if (snap.weather.stage === 'finale') return finaleTension(snap) * 0.6;
  return 0;
}

/** How close the ending is to being lost, 0..1: the storm landing, or the avalanche behind the sled. */
function finaleTension(snap: SimSnapshot): number {
  const f = snap.finale;
  if (!f) return 0;
  if (f.kind === 'rescue') return f.seconds ? 1 - (f.secondsLeft ?? 0) / f.seconds : 0;
  if (f.kind === 'sled') return Math.min(1, Math.max(0, 1 - ((f.front ?? 99) - snap.player.position.y) / 12));
  return 0.3;
}

/** Furnace loop loudness 0..1: silent when out of fuel or when the game is not running. */
export function furnaceLevel(snap: SimSnapshot): number {
  if (snap.phase !== 'playing' && snap.phase !== 'blizzard') return 0;
  if (snap.camp.maxFuel <= 0 || snap.camp.fuel <= 0) return 0;
  return 0.25 + 0.75 * Math.min(1, snap.camp.fuel / snap.camp.maxFuel);
}

/** Slider value 0..1 to gain, with a squared curve so the slider feels even to the ear. */
export function volumeToGain(volume: number): number {
  const v = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 1;
  return v * v;
}
