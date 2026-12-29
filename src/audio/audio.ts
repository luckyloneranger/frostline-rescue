// Web Audio engine: all sounds and music are synthesised in code (no audio files, no network).
// Nothing is created until unlock(), which the UI calls from a user gesture (autoplay policy).
//
// Graph: one-shots + wind/gust/furnace loops -> effects bus -> master -> destination
//        music voices                      -> music bus   -> master
// master is 0 when muted; each bus follows its persisted volume (SettingsData.musicVolume /
// effectsVolume, owned by the settings contract and saved by the shell). This module never writes
// storage itself: the UI changes settings through the shell, and bootstrap calls applySettings.
import type { SimSnapshot } from '../contracts';
import { LOOP_STEPS, musicModeFor, musicNotesAt, stepSeconds, type MusicMode, type MusicTheme } from './music';
import {
  HAPTICS,
  SHOVEL_VARIATION,
  SOUNDS,
  STEP_INTERVAL_SEC,
  createCueLimiter,
  furnaceLevel,
  gustLevel,
  soundsForSnapshot,
  volumeToGain,
  windLevel,
  type SoundName,
  type Tone,
  type UiSound,
} from './plan';

export type { MusicMode, MusicTheme } from './music';
export type { SoundName, UiSound } from './plan';

export interface AudioEngine {
  /**
   * Create/resume the audio context; call from a user gesture. Safe to call repeatedly.
   * Menu buttons call this on every click, so it also plays the 'ui-tap' sound unless opts.silent.
   */
  unlock(opts?: { readonly silent?: boolean }): void;
  setMuted(muted: boolean): void;
  /** P1 (owner: audio): apply mute, music/effects volumes (0..1) and haptics from SettingsData. */
  applySettings?(settings: AudioSettings): void;
  readonly muted: boolean;
  /** Play one-shots for a stepped snapshot. */
  playSnapshot(snap: SimSnapshot): void;
  /** Update loops, footsteps and the music theme from the latest snapshot. */
  update(snap: SimSnapshot): void;
  destroy(): void;
  // --- P1 additive API for the UI layer (all optional on the interface, implemented here). ---
  /** Menu/UI interaction sound on the effects bus. */
  playUi?(sound: UiSound): void;
  /** Force a music mode, e.g. 'menu' when the title or level select opens. Gameplay snapshots override it. */
  setMusicMode?(mode: MusicMode): void;
  /** Current audio settings as last applied (for a settings UI to read back). */
  readonly settings?: AudioSettings;
  /** True once a user gesture has created the audio context. */
  readonly unlocked?: boolean;
}

/** Subset of SettingsData the audio layer reads (P1). */
export interface AudioSettings {
  readonly muted: boolean;
  readonly musicVolume: number;
  readonly effectsVolume: number;
  readonly haptics: boolean;
}

/** Injection points for tests and non-browser hosts. */
export interface AudioDeps {
  /** Returns a new AudioContext (or a test double), or null when audio is unavailable. */
  readonly createContext?: () => AudioContext | null;
  readonly setInterval?: (fn: () => void, ms: number) => unknown;
  readonly clearInterval?: (handle: unknown) => void;
  /** navigator.vibrate; absent on most desktops and iOS. */
  readonly vibrate?: (pattern: number | number[]) => boolean;
}

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = { muted: false, musicVolume: 1, effectsVolume: 1, haptics: true };

/** Clamp volumes into 0..1 and default missing fields, matching validateSettings in src/persist. */
export function normalizeAudioSettings(s: Partial<AudioSettings> | null | undefined): AudioSettings {
  const vol = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);
  return {
    muted: typeof s?.muted === 'boolean' ? s.muted : DEFAULT_AUDIO_SETTINGS.muted,
    musicVolume: vol(s?.musicVolume, DEFAULT_AUDIO_SETTINGS.musicVolume),
    effectsVolume: vol(s?.effectsVolume, DEFAULT_AUDIO_SETTINGS.effectsVolume),
    haptics: typeof s?.haptics === 'boolean' ? s.haptics : DEFAULT_AUDIO_SETTINGS.haptics,
  };
}

/** Overall output level when unmuted; buses scale under it. */
export const MASTER_GAIN = 0.8;
/** Music bus multiplier while paused (spec 7: pause transitions audio cleanly). */
export const PAUSE_DUCK = 0.35;
/** Seconds without update() after which the game is assumed closed and menu music returns. */
const IDLE_TO_MENU_SEC = 1.2;
const LOOKAHEAD_SEC = 0.25;
const PUMP_MS = 60;
const RAMP = 0.03;

function defaultContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  type Ctor = typeof AudioContext;
  const C: Ctor | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: Ctor }).webkitAudioContext;
  if (!C) return null;
  try {
    return new C();
  } catch {
    return null;
  }
}

function defaultVibrate(): AudioDeps['vibrate'] {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return undefined;
  return (p) => {
    try {
      return navigator.vibrate(p);
    } catch {
      return false;
    }
  };
}

export function createAudio(initial: boolean | Partial<AudioSettings> = false, deps: AudioDeps = {}): AudioEngine {
  let settings = normalizeAudioSettings(typeof initial === 'boolean' ? { muted: initial } : initial);
  const makeCtx = deps.createContext ?? defaultContext;
  const setIntervalFn = deps.setInterval ?? ((fn: () => void, ms: number) => globalThis.setInterval(fn, ms));
  const clearIntervalFn = deps.clearInterval ?? ((h: unknown) => globalThis.clearInterval(h as ReturnType<typeof setInterval>));
  const vibrate = deps.vibrate ?? defaultVibrate();
  const allow = createCueLimiter();

  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let sfxBus: GainNode | null = null;
  let musicBus: GainNode | null = null;
  let windGain: GainNode | null = null;
  let gustGain: GainNode | null = null;
  let furnaceGain: GainNode | null = null;
  let noiseBuf: AudioBuffer | null = null;
  let timer: unknown = null;

  let shovelHits = 0;
  let nextFootstep = 0;
  let lastUpdate = -Infinity;
  let paused = false;
  let forcedMode: MusicMode = 'menu';
  let gameMode: MusicMode | null = null;
  let theme: MusicTheme = 'menu';
  let musicOn = true;
  let step = 0;
  let nextStepTime = 0;

  const now = (): number => ctx?.currentTime ?? 0;
  const ramp = (p: AudioParam | undefined, v: number, tc = RAMP): void => {
    if (!p || !ctx) return;
    p.setTargetAtTime(v, ctx.currentTime, tc);
  };
  const currentMode = (): MusicMode => gameMode ?? forcedMode;
  const musicGain = (): number => volumeToGain(settings.musicVolume) * (paused ? PAUSE_DUCK : 1) * (currentMode() === 'silent' ? 0 : 1);

  const applyGains = (): void => {
    if (!ctx) return;
    ramp(master?.gain, settings.muted ? 0 : MASTER_GAIN);
    ramp(sfxBus?.gain, volumeToGain(settings.effectsVolume));
    ramp(musicBus?.gain, musicGain(), 0.25);
  };

  const noiseSource = (): AudioBufferSourceNode | null => {
    if (!ctx || !noiseBuf) return null;
    const n = ctx.createBufferSource();
    n.buffer = noiseBuf;
    return n;
  };

  const build = (): void => {
    if (ctx) return;
    ctx = makeCtx();
    if (!ctx) return;
    master = ctx.createGain();
    master.gain.value = settings.muted ? 0 : MASTER_GAIN;
    master.connect(ctx.destination);
    sfxBus = ctx.createGain();
    sfxBus.gain.value = volumeToGain(settings.effectsVolume);
    sfxBus.connect(master);
    musicBus = ctx.createGain();
    musicBus.gain.value = musicGain();
    musicBus.connect(master);
    // Shared 2 s white-noise buffer from a fixed-seed LCG (deterministic, no files).
    const len = Math.max(1, Math.floor(ctx.sampleRate * 2));
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      d[i] = (seed / 0x100000000) * 2 - 1;
    }
    // Wind layer 1: low rumble.
    const loop = (freq: number, type: BiquadFilterType, q: number): GainNode => {
      const n = noiseSource()!;
      n.loop = true;
      const f = ctx!.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx!.createGain();
      g.gain.value = 0;
      n.connect(f).connect(g).connect(sfxBus!);
      n.start();
      return g;
    };
    windGain = loop(500, 'lowpass', 0.7);
    // Wind layer 2: higher howl that joins only in the storm.
    gustGain = loop(1300, 'bandpass', 2.5);
    // Furnace: warm low hum plus soft crackle-like band noise.
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 55;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 160;
    furnaceGain = ctx.createGain();
    furnaceGain.gain.value = 0;
    osc.connect(lp).connect(furnaceGain).connect(sfxBus);
    osc.start();
    nextStepTime = ctx.currentTime + 0.1;
    timer = setIntervalFn(pump, PUMP_MS);
  };

  const playTones = (tones: readonly Tone[], bus: GainNode, pitch = 1): void => {
    if (!ctx) return;
    const t0 = ctx.currentTime;
    for (const t of tones) {
      const start = t0 + (t.delay ?? 0);
      const g = ctx.createGain();
      g.gain.setValueAtTime(t.gain, start);
      g.gain.exponentialRampToValueAtTime(0.0001, start + t.dur);
      if (t.type === 'noise') {
        const n = noiseSource();
        if (!n) continue;
        const f = ctx.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.setValueAtTime(t.freq * pitch, start);
        f.Q.value = t.q ?? 1;
        n.connect(f).connect(g).connect(bus);
        n.start(start, (shovelHits * 0.137) % 1.5);
        n.stop(start + t.dur + 0.02);
      } else {
        const o = ctx.createOscillator();
        o.type = t.type;
        o.frequency.setValueAtTime(t.freq * pitch, start);
        if (t.slideTo) o.frequency.linearRampToValueAtTime(t.slideTo * pitch, start + t.dur);
        o.connect(g).connect(bus);
        o.start(start);
        o.stop(start + t.dur + 0.02);
      }
    }
  };

  const buzz = (name: SoundName): void => {
    const p = HAPTICS[name];
    if (!settings.haptics || p === undefined || !vibrate) return;
    vibrate(typeof p === 'number' ? p : [...p]);
  };

  const playSfx = (name: SoundName): void => {
    if (!ctx || !sfxBus) return;
    if (!allow(name, now())) return;
    buzz(name);
    if (settings.muted || settings.effectsVolume <= 0) return;
    let pitch = 1;
    if (name === 'shovel') {
      pitch = SHOVEL_VARIATION[shovelHits % SHOVEL_VARIATION.length] ?? 1;
      shovelHits++;
    }
    playTones(SOUNDS[name], sfxBus, pitch);
  };

  const scheduleMusicStep = (when: number): void => {
    if (!ctx || !musicBus) return;
    const sec = stepSeconds(theme);
    for (const n of musicNotesAt(theme, step)) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = n.type;
      o.frequency.setValueAtTime(n.freq, when);
      const len = n.steps * sec;
      const attack = n.voice === 'pad' ? Math.min(0.4, len / 3) : 0.01;
      g.gain.setValueAtTime(0.0001, when);
      g.gain.linearRampToValueAtTime(n.gain, when + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, when + len);
      o.connect(g).connect(musicBus);
      o.start(when);
      o.stop(when + len + 0.05);
    }
  };

  /** Lookahead music scheduler; also returns to menu music when the game stops updating. */
  function pump(): void {
    if (!ctx) return;
    const t = ctx.currentTime;
    if (gameMode !== null && t - lastUpdate > IDLE_TO_MENU_SEC) {
      gameMode = null;
      paused = false;
      ramp(windGain?.gain, 0, 0.4);
      ramp(gustGain?.gain, 0, 0.4);
      ramp(furnaceGain?.gain, 0, 0.4);
      applyGains();
    }
    const mode = currentMode();
    // Skip scheduling while inaudible, so nothing piles up; resume on the next bar.
    musicOn = !settings.muted && settings.musicVolume > 0 && mode !== 'silent';
    if (nextStepTime < t - 0.5) nextStepTime = t + 0.05;
    while (nextStepTime < t + LOOKAHEAD_SEC) {
      // Theme changes land on a bar boundary.
      if (mode !== 'silent' && mode !== theme && step % 8 === 0) {
        theme = mode;
        step = 0;
      }
      if (musicOn && !paused) scheduleMusicStep(nextStepTime);
      nextStepTime += stepSeconds(theme);
      step = (step + 1) % LOOP_STEPS;
    }
  }

  const engine: AudioEngine = {
    unlock(opts) {
      build();
      if (ctx && ctx.state !== 'running') void ctx.resume?.()?.catch?.(() => undefined);
      if (!opts?.silent) playSfx('ui-tap');
    },
    setMuted(m) {
      settings = { ...settings, muted: m };
      applyGains();
    },
    applySettings(s) {
      settings = normalizeAudioSettings(s);
      applyGains();
    },
    get settings() {
      return settings;
    },
    get muted() {
      return settings.muted;
    },
    get unlocked() {
      return ctx !== null;
    },
    playSnapshot(snap) {
      for (const s of soundsForSnapshot(snap)) playSfx(s);
    },
    playUi(sound) {
      if (SOUNDS[sound]) playSfx(sound);
    },
    setMusicMode(mode) {
      forcedMode = mode;
      if (mode === 'menu') gameMode = null;
      applyGains();
    },
    update(snap) {
      if (!ctx || !windGain || !gustGain || !furnaceGain) return;
      const t = ctx.currentTime;
      lastUpdate = t;
      const wasPaused = paused;
      const prevMode = currentMode();
      paused = snap.phase === 'paused';
      if (!paused) gameMode = musicModeFor(snap.phase, snap.weather.stage);
      else if (gameMode === null) gameMode = 'level';
      const duck = paused ? PAUSE_DUCK : 1;
      ramp(windGain.gain, windLevel(snap) * 0.25 * duck, 0.3);
      ramp(gustGain.gain, gustLevel(snap) * 0.12 * duck, 0.5);
      ramp(furnaceGain.gain, furnaceLevel(snap) * 0.05, 0.3);
      if (wasPaused !== paused || prevMode !== currentMode()) ramp(musicBus?.gain, musicGain(), 0.25);
      const running = snap.phase === 'playing' || snap.phase === 'blizzard';
      if (running && snap.player.moving && !snap.player.collapsed && t >= nextFootstep) {
        nextFootstep = t + STEP_INTERVAL_SEC;
        playSfx('step');
      }
    },
    destroy() {
      if (timer !== null) clearIntervalFn(timer);
      timer = null;
      void ctx?.close?.()?.catch?.(() => undefined);
      ctx = null;
      master = sfxBus = musicBus = windGain = gustGain = furnaceGain = null;
      noiseBuf = null;
    },
  };
  return engine;
}
