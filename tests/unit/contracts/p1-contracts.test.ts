// P1 additive contract checks: older (P0) saves keep loading, new keys default safely,
// and levels without a sled keep their state and checkpoints free of sled data.
import { describe, expect, it } from 'vitest';
import { createTelemetry } from '../../../src/analytics';
import { DEFAULT_BALANCE } from '../../../src/content/balance';
import { LEVELS } from '../../../src/content/levels';
import { DEFAULT_SETTINGS, decodeEnvelope, encodeEnvelope, validateProfile, validateSettings, validateSummary } from '../../../src/persist';
import { createSim, hashString } from '../../../src/sim';

/** Same checksum the P0 save envelope used: FNV-1a over key-sorted JSON. */
const hashOfPayloadForTest = (p: Record<string, unknown>): string =>
  hashString(JSON.stringify(Object.fromEntries(Object.keys(p).sort().map((k) => [k, p[k]]))));

const P0_SETTINGS = { muted: true, reducedMotion: true, highContrast: false, textScale: 1.25, tutorials: false };

describe('P1 settings schema', () => {
  it('loads a P0 settings envelope and fills P1 keys with defaults', () => {
    const text = JSON.stringify({ kind: 'settings', payload: P0_SETTINGS, sum: hashOfPayloadForTest(P0_SETTINGS), v: 1 });
    const s = decodeEnvelope('settings', text);
    expect(s).toEqual({
      ...P0_SETTINGS,
      reducedParticles: true, // inherited from reducedMotion, matching P0 behaviour
      musicVolume: 1,
      effectsVolume: 1,
      haptics: true,
      locale: 'en',
      analyticsOptIn: false,
    });
  });

  it('keeps reducedParticles independent once stored', () => {
    expect(validateSettings({ reducedMotion: true, reducedParticles: false })?.reducedParticles).toBe(false);
    expect(validateSettings({ reducedMotion: false, reducedParticles: true })?.reducedParticles).toBe(true);
  });

  it('clamps volumes, rejects bad locales and defaults analytics off', () => {
    const s = validateSettings({ musicVolume: 3, effectsVolume: -1, locale: 'not a locale', analyticsOptIn: 'yes' });
    expect(s).toMatchObject({ musicVolume: 1, effectsVolume: 0, locale: 'en', analyticsOptIn: false });
    expect(validateSettings({ locale: 'de-DE' })?.locale).toBe('de-DE');
    expect(DEFAULT_SETTINGS.analyticsOptIn).toBe(false);
  });

  it('round-trips the full P1 settings payload', () => {
    const s = { ...DEFAULT_SETTINGS, musicVolume: 0.4, effectsVolume: 0.7, haptics: false, locale: 'fr', reducedParticles: true };
    expect(decodeEnvelope('settings', encodeEnvelope('settings', s))).toEqual(s);
  });
});

describe('P1 profile summary stats', () => {
  const summary = { ticks: 4000, survivorsRescued: 3, survivorsTotal: 3, cachesFound: 1, cachesTotal: 2, endFuelFraction: 0.5, collapses: 0 };

  it('loads P0 level records without summaries unchanged', () => {
    const p = validateProfile({ completedLevels: ['l1'], lastPlayedLevelId: 'l1', levels: { l1: { completions: 1, bestTicks: 10, checkpointRetries: 0 } } });
    expect(p?.levels.l1).toEqual({ completions: 1, bestTicks: 10, checkpointRetries: 0 });
  });

  it('keeps valid summaries and drops damaged ones without failing the profile', () => {
    const p = validateProfile({
      completedLevels: ['l1'],
      levels: { l1: { completions: 1, bestTicks: 10, checkpointRetries: 0, lastSummary: summary, bestSummary: { ...summary, endFuelFraction: 2 } } },
    });
    expect(p?.levels.l1?.lastSummary).toEqual(summary);
    expect(p?.levels.l1?.bestSummary).toBeUndefined();
    expect(validateSummary({ ...summary, collapses: -1 })).toBeNull();
  });
});

describe('P1 sim contract stays additive', () => {
  // P1-6 (product): Levels 2 and 3 now author an optional sled. Sled state is created only on
  // attach, so state and checkpoints stay sled-free until then; only the snapshot gains `sled`.
  it.each(LEVELS.map((l) => [l.id, l] as const))('%s has no sled data in state or checkpoint', (_id, level) => {
    const sim = createSim({ level, balance: DEFAULT_BALANCE });
    for (let i = 0; i < 40; i++) sim.step(i === 0 ? [{ type: 'MOVE', x: 1, y: 0 }] : undefined);
    expect(sim.checkpoint().data).not.toContain('sled');
    if (level.sled) expect(sim.snapshot().sled?.attached).toBe(false);
    else expect(sim.snapshot().sled).toBeUndefined();
  });
});

describe('P1 telemetry seam', () => {
  it('is disabled by default and drops events', () => {
    const sent: unknown[] = [];
    const t = createTelemetry({ send: (b) => sent.push(...b) });
    expect(t.enabled).toBe(false);
    t.track({ type: 'setting_changed', key: 'muted' });
    t.flush();
    expect(sent).toEqual([]);
    t.setEnabled(true);
    t.track({ type: 'setting_changed', key: 'muted' });
    t.flush();
    expect(sent).toEqual([{ type: 'setting_changed', key: 'muted' }]);
  });
});
