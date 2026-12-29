import { describe, expect, it } from 'vitest';
import {
  DEFAULT_AUDIO_SETTINGS,
  MASTER_GAIN,
  PAUSE_DUCK,
  createAudio,
  normalizeAudioSettings,
  type AudioDeps,
} from '../../../src/audio/audio';
import { volumeToGain } from '../../../src/audio/plan';
import {
  DEFAULT_SETTINGS,
  createMemoryStorage,
  createSaveStore,
  validateSettings,
  type SettingsData,
} from '../../../src/persist';
import { makeSnapshot } from '../hud-level/snapshot-factory';
import { FakeAudioContext, FakeGain, fakeTimers } from './mock-audio-context';

function setup(initial: Parameters<typeof createAudio>[0] = false, extra: Partial<AudioDeps> = {}) {
  const ctxs: FakeAudioContext[] = [];
  const timers = fakeTimers();
  const buzz: (number | number[])[] = [];
  const audio = createAudio(initial, {
    createContext: () => {
      const c = new FakeAudioContext();
      ctxs.push(c);
      return c as unknown as AudioContext;
    },
    setInterval: timers.setInterval,
    clearInterval: timers.clearInterval,
    vibrate: (p) => {
      buzz.push(p);
      return true;
    },
    ...extra,
  });
  return { audio, ctxs, timers, buzz, ctx: () => ctxs[0]! };
}

const rescueSnap = () => makeSnapshot({ events: [{ type: 'SurvivorRescued', tick: 1, survivorId: 's' }] as never });

describe('audio engine: user gesture', () => {
  it('creates nothing until unlock, then builds once and resumes', () => {
    const { audio, ctxs, timers } = setup();
    audio.playSnapshot(rescueSnap());
    audio.update(makeSnapshot());
    expect(ctxs).toHaveLength(0);
    expect(audio.unlocked).toBe(false);
    audio.unlock();
    audio.unlock();
    expect(ctxs).toHaveLength(1);
    expect(audio.unlocked).toBe(true);
    expect(ctxs[0]!.resumed).toBe(1);
    expect(timers.registered).toBe(1);
  });

  it('copes with no audio support', () => {
    const { audio } = setup(false, { createContext: () => null });
    expect(() => {
      audio.unlock();
      audio.playSnapshot(rescueSnap());
      audio.update(makeSnapshot());
      audio.playUi?.('ui-back');
      audio.destroy();
    }).not.toThrow();
  });
});

describe('audio engine: buses, volume and mute', () => {
  it('routes effects and music through separate buses under a master', () => {
    const { audio, ctx } = setup({ musicVolume: 0.5, effectsVolume: 0.25 });
    audio.unlock({ silent: true });
    const [fx, music] = ctx().buses();
    expect(ctx().master().gain.value).toBe(MASTER_GAIN);
    expect(fx!.gain.value).toBeCloseTo(volumeToGain(0.25));
    expect(music!.gain.value).toBeCloseTo(volumeToGain(0.5));
  });

  it('applies music and effects volume independently', () => {
    const { audio, ctx } = setup();
    audio.unlock({ silent: true });
    audio.applySettings!({ ...DEFAULT_AUDIO_SETTINGS, musicVolume: 0.2 });
    const [fx, music] = ctx().buses();
    expect(music!.gain.value).toBeCloseTo(0.04);
    expect(fx!.gain.value).toBeCloseTo(1);
    audio.applySettings!({ ...DEFAULT_AUDIO_SETTINGS, musicVolume: 0.2, effectsVolume: 0.6 });
    expect(music!.gain.value).toBeCloseTo(0.04);
    expect(fx!.gain.value).toBeCloseTo(0.36);
  });

  it('mute silences the master and skips one-shots, unmute restores levels', () => {
    const { audio, ctx } = setup({ effectsVolume: 0.5 });
    audio.unlock({ silent: true });
    audio.setMuted(true);
    expect(audio.muted).toBe(true);
    expect(ctx().master().gain.value).toBe(0);
    const before = ctx().nodes.length;
    audio.playSnapshot(rescueSnap());
    expect(ctx().sourcesSince(before)).toHaveLength(0);
    audio.setMuted(false);
    expect(ctx().master().gain.value).toBe(MASTER_GAIN);
    expect(ctx().buses()[0]!.gain.value).toBeCloseTo(0.25);
    audio.playSnapshot(rescueSnap());
    expect(ctx().sourcesSince(before).length).toBeGreaterThan(0);
  });

  it('effects volume 0 skips one-shots; music volume 0 skips music notes', () => {
    const { audio, ctx, timers } = setup({ effectsVolume: 0, musicVolume: 0 });
    audio.unlock({ silent: true });
    const before = ctx().nodes.length;
    audio.playSnapshot(rescueSnap());
    ctx().currentTime = 1;
    timers.tick();
    expect(ctx().sourcesSince(before)).toHaveLength(0);
    audio.applySettings!({ ...DEFAULT_AUDIO_SETTINGS, musicVolume: 1, effectsVolume: 0 });
    for (let t = 1.1; t < 6; t += 0.1) {
      ctx().currentTime = t;
      timers.tick();
    }
    expect(ctx().sourcesSince(before).length).toBeGreaterThan(0);
  });

  it('clamps invalid settings like the persistence schema does', () => {
    expect(normalizeAudioSettings({ musicVolume: 3, effectsVolume: -1, muted: 'x' as never })).toEqual({
      muted: false,
      musicVolume: 1,
      effectsVolume: 0,
      haptics: true,
    });
    expect(normalizeAudioSettings(null)).toEqual(DEFAULT_AUDIO_SETTINGS);
    expect(volumeToGain(Number.NaN)).toBe(1);
  });
});

describe('audio engine: gameplay', () => {
  it('rate-limits the low-fuel warning so it does not become irritating', () => {
    const { audio, ctx } = setup();
    audio.unlock({ silent: true });
    const low = makeSnapshot({ events: [{ type: 'FuelLow', tick: 1, threshold: 0.25 }] as never });
    let n = ctx().nodes.length;
    audio.playSnapshot(low);
    expect(ctx().sourcesSince(n).length).toBeGreaterThan(0);
    n = ctx().nodes.length;
    ctx().currentTime = 2;
    audio.playSnapshot(low);
    expect(ctx().sourcesSince(n)).toHaveLength(0);
    ctx().currentTime = 9;
    audio.playSnapshot(low);
    expect(ctx().sourcesSince(n).length).toBeGreaterThan(0);
  });

  it('varies shovel pitch across consecutive hits', () => {
    const { audio, ctx } = setup();
    audio.unlock({ silent: true });
    const freqs: number[] = [];
    for (let i = 0; i < 3; i++) {
      ctx().currentTime = i;
      const n = ctx().nodes.length;
      audio.playSnapshot(makeSnapshot({ events: [{ type: 'SnowDepthReduced', tick: i, x: 0, y: 0, depth: 1 }] as never }));
      const osc = ctx().sourcesSince(n).find((s) => s.kind === 'osc') as unknown as { frequency: { calls: { value: number }[] } };
      freqs.push(osc.frequency.calls[0]!.value);
    }
    expect(new Set(freqs).size).toBe(3);
  });

  it('plays footsteps at a cadence while moving, not while paused', () => {
    const { audio, ctx } = setup();
    audio.unlock({ silent: true });
    const moving = makeSnapshot({ player: { moving: true } });
    let n = ctx().nodes.length;
    audio.update(moving);
    expect(ctx().sourcesSince(n)).toHaveLength(1);
    n = ctx().nodes.length;
    ctx().currentTime = 0.1;
    audio.update(moving);
    expect(ctx().sourcesSince(n)).toHaveLength(0);
    ctx().currentTime = 0.5;
    audio.update(makeSnapshot({ phase: 'paused', player: { moving: true } }));
    expect(ctx().sourcesSince(n)).toHaveLength(0);
  });

  it('ducks music while paused and silences it after the level ends', () => {
    const { audio, ctx } = setup({ musicVolume: 1 });
    audio.unlock({ silent: true });
    const music = ctx().buses()[1]!;
    audio.update(makeSnapshot({ phase: 'paused' }));
    expect(music.gain.value).toBeCloseTo(PAUSE_DUCK);
    audio.update(makeSnapshot({ phase: 'playing' }));
    expect(music.gain.value).toBeCloseTo(1);
    audio.update(makeSnapshot({ phase: 'won' }));
    expect(music.gain.value).toBe(0);
  });

  it('schedules music from the lookahead timer and returns to menu music when the game stops', () => {
    const { audio, ctx, timers } = setup();
    audio.unlock({ silent: true });
    const n = ctx().nodes.length;
    timers.tick();
    expect(ctx().sourcesSince(n).length).toBeGreaterThan(0);
    audio.update(makeSnapshot({ phase: 'won' }));
    const music = ctx().buses()[1]!;
    expect(music.gain.value).toBe(0);
    ctx().currentTime = 5;
    timers.tick();
    expect(music.gain.value).toBeCloseTo(1);
  });

  it('vibrates for key cues only when haptics are on, even when muted', () => {
    const { audio, buzz } = setup({ muted: true });
    audio.unlock({ silent: true });
    audio.playSnapshot(rescueSnap());
    expect(buzz).toHaveLength(1);
    audio.applySettings!({ ...DEFAULT_AUDIO_SETTINGS, haptics: false });
    audio.playSnapshot(makeSnapshot({ events: [{ type: 'FurnaceOut', tick: 2 }] as never }));
    expect(buzz).toHaveLength(1);
  });

  it('plays UI sounds on request and a tap on unlock', () => {
    const { audio, ctx } = setup();
    audio.unlock();
    expect(ctx().sourcesSince(0).some((s) => s.kind === 'osc')).toBe(true);
    const n = ctx().nodes.length;
    audio.playUi!('ui-confirm');
    expect(ctx().sourcesSince(n)).toHaveLength(2);
  });

  it('destroy stops the scheduler and closes the context', () => {
    const { audio, ctx, timers } = setup();
    audio.unlock({ silent: true });
    audio.destroy();
    expect(timers.cleared).toBe(1);
    expect(ctx().state).toBe('closed');
    expect(audio.unlocked).toBe(false);
  });
});

describe('audio settings persistence (settings contract)', () => {
  it('volumes and mute survive a save/load round trip and re-apply to a fresh engine', async () => {
    const storage = createMemoryStorage();
    const store = createSaveStore({ primary: storage });
    const changed: SettingsData = { ...DEFAULT_SETTINGS, muted: true, musicVolume: 0.3, effectsVolume: 0.7, haptics: false };
    expect((await store.saveSettings(changed)).ok).toBe(true);

    // New session: a fresh store over the same storage, a fresh engine.
    const loaded = await createSaveStore({ primary: storage }).loadSettings();
    const s = loaded.value!;
    expect([s.muted, s.musicVolume, s.effectsVolume, s.haptics]).toEqual([true, 0.3, 0.7, false]);
    const { audio, ctx } = setup();
    audio.applySettings!(s);
    audio.unlock({ silent: true });
    expect(audio.settings).toEqual({ muted: true, musicVolume: 0.3, effectsVolume: 0.7, haptics: false });
    const [fx, music] = ctx().buses();
    expect(ctx().master().gain.value).toBe(0);
    expect(fx!.gain.value).toBeCloseTo(0.49);
    expect(music!.gain.value).toBeCloseTo(0.09);
  });

  it('a P0 save without volume keys loads full volume', () => {
    const s = validateSettings({ muted: false, reducedMotion: false, highContrast: false, textScale: 1, tutorials: true })!;
    expect(normalizeAudioSettings(s)).toEqual(DEFAULT_AUDIO_SETTINGS);
  });

  it('accepts SettingsData directly (AudioSettings is a structural subset)', () => {
    const { audio } = setup();
    audio.applySettings!({ ...DEFAULT_SETTINGS, effectsVolume: 0.5 });
    expect(audio.settings!.effectsVolume).toBe(0.5);
    expect(FakeGain).toBeDefined();
  });
});
