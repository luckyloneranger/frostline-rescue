// Original procedural music (spec 8, P1-2b). Pure data and note scheduling: no Web Audio here.
// Composed for Frostline Rescue in this repository; see docs/asset-provenance.md (Audio).
// Time unit is the "step" (an eighth note). Every theme loops over 32 steps (4 bars of 8 steps).

export type MusicTheme = 'menu' | 'level' | 'storm';
/** 'silent' fades the music out (level won or failed) while effects keep playing. */
export type MusicMode = MusicTheme | 'silent';

export type MusicVoice = 'pad' | 'bass' | 'lead';

export interface MusicNote {
  readonly voice: MusicVoice;
  readonly freq: number;
  /** Length in steps. */
  readonly steps: number;
  readonly gain: number;
  readonly type: 'sine' | 'triangle' | 'square' | 'sawtooth';
}

interface ThemeDef {
  readonly bpm: number;
  /** One chord (MIDI notes) per bar. */
  readonly chords: readonly (readonly number[])[];
  /** Steps within a bar on which the bass plays the chord root. */
  readonly bassSteps: readonly number[];
  /** 32 steps of MIDI notes or null (rest). */
  readonly lead: readonly (number | null)[];
  readonly padGain: number;
  readonly bassGain: number;
  readonly leadGain: number;
  readonly leadType: MusicNote['type'];
}

export const STEPS_PER_BAR = 8;
export const LOOP_STEPS = 32;

const _ = null;

// D minor colour throughout: calm and cold, never frantic. The storm theme swaps the last chord
// to A major for tension and doubles the bass pulse.
export const THEMES: Readonly<Record<MusicTheme, ThemeDef>> = {
  menu: {
    bpm: 72,
    chords: [
      [50, 53, 57], // Dm
      [46, 50, 53], // Bb
      [53, 57, 60], // F
      [48, 52, 55], // C
    ],
    bassSteps: [0],
    lead: [74, _, 72, _, 69, _, _, _, 70, _, 69, _, 65, _, _, _, 69, _, 72, _, 77, _, 76, _, 74, _, _, _, 72, _, _, _],
    padGain: 0.035,
    bassGain: 0.05,
    leadGain: 0.03,
    leadType: 'sine',
  },
  level: {
    bpm: 88,
    chords: [
      [50, 53, 57], // Dm
      [53, 57, 60], // F
      [48, 52, 55], // C
      [46, 50, 53], // Bb
    ],
    bassSteps: [0, 3, 4],
    lead: [62, _, _, 65, _, _, 69, _, _, _, _, _, 67, _, 65, _, 64, _, _, 67, _, _, 72, _, _, _, 70, _, 69, _, _, _],
    padGain: 0.028,
    bassGain: 0.045,
    leadGain: 0.022,
    leadType: 'triangle',
  },
  storm: {
    bpm: 96,
    chords: [
      [50, 53, 57], // Dm
      [50, 53, 57], // Dm
      [46, 50, 53], // Bb
      [45, 49, 52], // A
    ],
    bassSteps: [0, 2, 4, 6],
    lead: [74, _, 74, _, _, _, 73, _, 74, _, _, _, 77, _, 76, _, 74, _, 74, _, _, _, 70, _, 69, _, _, _, 73, _, _, _],
    padGain: 0.03,
    bassGain: 0.055,
    leadGain: 0.02,
    leadType: 'sine',
  },
};

export function midiToFreq(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12);
}

/** Seconds per step for a theme. */
export function stepSeconds(theme: MusicTheme): number {
  return 60 / THEMES[theme].bpm / 2;
}

/** Notes that start on a given global step of a theme (the theme loops every LOOP_STEPS). */
export function musicNotesAt(theme: MusicTheme, step: number): MusicNote[] {
  const t = THEMES[theme];
  const s = ((step % LOOP_STEPS) + LOOP_STEPS) % LOOP_STEPS;
  const bar = Math.floor(s / STEPS_PER_BAR);
  const inBar = s % STEPS_PER_BAR;
  const chord = t.chords[bar % t.chords.length] ?? [];
  const root = chord[0] ?? 50;
  const out: MusicNote[] = [];
  if (inBar === 0) {
    for (const m of chord) out.push({ voice: 'pad', freq: midiToFreq(m + 12), steps: STEPS_PER_BAR, gain: t.padGain, type: 'triangle' });
  }
  if (t.bassSteps.includes(inBar)) {
    out.push({ voice: 'bass', freq: midiToFreq(root - 12), steps: 2, gain: t.bassGain, type: 'sine' });
  }
  const lead = t.lead[s];
  if (lead !== null && lead !== undefined) out.push({ voice: 'lead', freq: midiToFreq(lead), steps: 3, gain: t.leadGain, type: t.leadType });
  return out;
}

/** Which theme the game state calls for: storm during the blizzard, silent once the level ends. */
export function musicModeFor(phase: string, weatherStage: string): MusicMode {
  if (phase === 'won' || phase === 'failed') return 'silent';
  if (phase === 'blizzard' || weatherStage === 'blizzard') return 'storm';
  return 'level';
}
