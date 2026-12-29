import { describe, expect, it } from 'vitest';
import { LOOP_STEPS, THEMES, midiToFreq, musicModeFor, musicNotesAt, stepSeconds, type MusicTheme } from '../../../src/audio/music';
import { COOLDOWN_SEC, SOUNDS, UI_SOUNDS, createCueLimiter, gustLevel, soundsForSnapshot } from '../../../src/audio/plan';
import { makeSnapshot } from '../hud-level/snapshot-factory';

describe('music', () => {
  it('every theme loops cleanly with finite, audible notes and a pad on each bar', () => {
    for (const theme of Object.keys(THEMES) as MusicTheme[]) {
      expect(THEMES[theme].lead).toHaveLength(LOOP_STEPS);
      let pads = 0;
      for (let s = 0; s < LOOP_STEPS; s++) {
        const notes = musicNotesAt(theme, s);
        expect(notes).toEqual(musicNotesAt(theme, s + LOOP_STEPS));
        for (const n of notes) {
          expect(Number.isFinite(n.freq) && n.freq > 20 && n.freq < 5000).toBe(true);
          expect(n.gain).toBeGreaterThan(0);
          expect(n.gain).toBeLessThan(0.1);
        }
        pads += notes.filter((n) => n.voice === 'pad').length > 0 ? 1 : 0;
      }
      expect(pads).toBe(4);
      expect(stepSeconds(theme)).toBeGreaterThan(0.2);
    }
    expect(midiToFreq(69)).toBe(440);
  });

  it('picks the theme from game state', () => {
    expect(musicModeFor('playing', 'calm')).toBe('level');
    expect(musicModeFor('blizzard', 'blizzard')).toBe('storm');
    expect(musicModeFor('playing', 'blizzard')).toBe('storm');
    expect(musicModeFor('won', 'cleared')).toBe('silent');
    expect(musicModeFor('failed', 'blizzard')).toBe('silent');
  });
});

describe('sound coverage', () => {
  it('maps the gameplay events the spec asks for to sounds', () => {
    const ev = (e: object) => soundsForSnapshot(makeSnapshot({ events: [{ tick: 1, ...e }] as never }));
    expect(ev({ type: 'ResourcesDeposited', resources: { wood: 1 } })).toEqual(['deposit']);
    expect(ev({ type: 'BuildStarted', padId: 'p', building: 'furnace', level: 1 })).toEqual(['build-start']);
    expect(ev({ type: 'BuildingCompleted', padId: 'p', building: 'furnace', level: 1 })).toEqual(['build-complete']);
    expect(ev({ type: 'FuelAdded', amount: 2 })).toEqual(['fuel-add']);
    expect(ev({ type: 'FurnaceOut' })).toEqual(['furnace-out']);
    expect(ev({ type: 'ForecastStarted', blizzardInSec: 30 })).toEqual(['forecast']);
    expect(ev({ type: 'BlizzardStarted', durationSec: 30 })).toEqual(['blizzard-start']);
    expect(ev({ type: 'BlizzardEnded' })).toEqual(['blizzard-end']);
    expect(ev({ type: 'LevelFailed', reason: 'x' })).toEqual(['fail']);
    expect(ev({ type: 'SledAttached', sledId: 's' })).toEqual(['sled']);
  });

  it('plays repeated events in one step once', () => {
    const snap = makeSnapshot({
      events: [
        { type: 'SnowDepthReduced', tick: 1, x: 0, y: 0, depth: 1 },
        { type: 'SnowDepthReduced', tick: 1, x: 1, y: 0, depth: 1 },
      ] as never,
    });
    expect(soundsForSnapshot(snap)).toEqual(['shovel']);
  });

  it('defines every sound and UI sound', () => {
    for (const ui of UI_SOUNDS) expect(SOUNDS[ui].length).toBeGreaterThan(0);
    for (const tones of Object.values(SOUNDS))
      for (const t of tones) expect(t.gain > 0 && t.gain <= 0.15 && t.dur > 0 && t.dur <= 1).toBe(true);
  });

  it('cue limiter honours cooldowns per sound', () => {
    const allow = createCueLimiter();
    expect(allow('low-fuel', 0)).toBe(true);
    expect(allow('low-fuel', COOLDOWN_SEC['low-fuel']! - 0.1)).toBe(false);
    expect(allow('rescue', 0)).toBe(true);
    expect(allow('rescue', 0)).toBe(true);
    expect(allow('low-fuel', COOLDOWN_SEC['low-fuel']!)).toBe(true);
  });

  it('adds the howl layer only as the storm approaches', () => {
    expect(gustLevel(makeSnapshot({ weather: { stage: 'calm' } }))).toBe(0);
    expect(gustLevel(makeSnapshot({ weather: { stage: 'blizzard', severity: 'severe' } }))).toBe(1);
  });
});
