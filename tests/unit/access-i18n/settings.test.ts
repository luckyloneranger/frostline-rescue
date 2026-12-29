// P1 access_i18n: the Settings screen and settings persistence (spec 5.2, FR-15, 11.9, 11.10).
// The real shell drives the real screens over a fake DOM and an in-memory save store, so these
// tests cover the control -> patch -> persist -> reload -> render loop end to end.
import { afterEach, describe, expect, it } from 'vitest';
import { createTelemetry, readAnalytics } from '../../../src/analytics';
import { createShell, type Shell } from '../../../src/app/shell';
import { setLocale } from '../../../src/i18n/runtime';
import { DEFAULT_SETTINGS, createMemoryStorage, createSaveStore, validateSettings, type KeyValueStorage, type SettingsData } from '../../../src/persist';
import { createScreens, type Screens } from '../../../src/ui/screens';
import { changeAnnouncement, patchFor, settingsControls, volumePercent } from '../../../src/ui/settings';
import { makeRoot, type FakeEl } from './fake-dom';

afterEach(() => {
  setLocale('en');
});

const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
};

async function boot(storage: KeyValueStorage = createMemoryStorage()): Promise<{ shell: Shell; screens: Screens; root: FakeEl; storage: KeyValueStorage; patches: Partial<SettingsData>[] }> {
  const { root } = makeRoot();
  const patches: Partial<SettingsData>[] = [];
  let shell: Shell | null = null;
  const screens = createScreens(root as unknown as HTMLElement, {
    onPlay: () => {},
    onContinue: () => {},
    onSettings: () => shell?.openSettings(),
    onLevels: () => shell?.openLevels(),
    onStartLevel: () => {},
    onBack: () => shell?.toTitle(),
    onSetting: (p) => {
      patches.push(p);
      void shell?.updateSettings(p);
    },
    onReset: (ok) => void shell?.resetProgress(ok),
    onResume: () => {},
    onUnlockAudio: () => {},
  });
  shell = createShell({
    store: createSaveStore({ primary: storage }),
    order: ['level-1', 'level-2', 'level-3'],
    levelName: (id) => id,
    view: screens,
    launch: () => {},
    stopGame: () => {},
  });
  await shell.init();
  return { shell, screens, root, storage, patches };
}

const change = (el: FakeEl, value: string): void => {
  el.value = value;
  el.dispatch('input');
  el.dispatch('change');
};

describe('settings controls model', () => {
  const model = { settings: DEFAULT_SETTINGS, canDisableTutorials: true };

  it('offers every spec 5.2 and P1 setting with a label', () => {
    const ids = settingsControls(model).map((c) => c.id);
    expect(ids).toEqual(['mute', 'music-volume', 'effects-volume', 'haptics', 'reduced-motion', 'reduced-particles', 'high-contrast', 'text-size', 'tutorials', 'language', 'analytics']);
    for (const c of settingsControls(model)) expect(c.label.trim().length, c.id).toBeGreaterThan(2);
  });

  it('maps each control to a settings patch', () => {
    const by = Object.fromEntries(settingsControls(model).map((c) => [c.id, c]));
    expect(patchFor(by['reduced-particles']!, true)).toEqual({ reducedParticles: true });
    expect(patchFor(by['haptics']!, false)).toEqual({ haptics: false });
    expect(patchFor(by['analytics']!, true)).toEqual({ analyticsOptIn: true });
    expect(patchFor(by['music-volume']!, 40)).toEqual({ musicVolume: 0.4 });
    expect(patchFor(by['effects-volume']!, 250)).toEqual({ effectsVolume: 1 });
    expect(patchFor(by['text-size']!, '1.25')).toEqual({ textScale: 1.25 });
    expect(patchFor(by['text-size']!, '3')).toEqual({});
    expect(patchFor(by['language']!, 'es')).toEqual({ locale: 'es' });
    expect(patchFor(by['language']!, 'xx')).toEqual({ locale: 'en' });
  });

  it('announces changes in words, not only by state', () => {
    const by = Object.fromEntries(settingsControls(model).map((c) => [c.id, c]));
    expect(changeAnnouncement(by['haptics']!, false)).toBe('Vibration: off');
    expect(changeAnnouncement(by['music-volume']!, 40)).toBe('Music volume: 40%');
    expect(changeAnnouncement(by['language']!, 'es')).toBe('Language: Espa\u00f1ol');
  });

  it('shows volume as a whole percent', () => {
    expect(volumePercent(0.333)).toBe(33);
    expect(volumePercent(Number.NaN)).toBe(0);
    expect(volumePercent(2)).toBe(100);
  });

  it('locks the tutorials toggle until a level is completed', () => {
    const c = settingsControls({ settings: DEFAULT_SETTINGS, canDisableTutorials: false }).find((x) => x.id === 'tutorials')!;
    expect(c.kind === 'toggle' && c.disabled).toBe(true);
    expect(c.label).toContain('replay');
  });
});

describe('settings screen persistence', () => {
  it('every new setting applies at once and survives a reload', async () => {
    const { shell, root, storage } = await boot();
    root.get('title-settings').click();
    expect(root.get('screen').getAttribute('data-screen')).toBe('settings');

    root.get('setting-reduced-particles').click();
    await flush();
    root.get('setting-haptics').click();
    await flush();
    root.get('setting-analytics').click();
    await flush();
    change(root.get('setting-music-volume'), '30');
    await flush();
    change(root.get('setting-effects-volume'), '65');
    await flush();
    root.get('setting-language-es').click();
    await flush();

    const expected = { reducedParticles: true, haptics: false, analyticsOptIn: true, musicVolume: 0.3, effectsVolume: 0.65, locale: 'es', reducedMotion: false };
    expect(shell.settings).toMatchObject(expected);
    // Reduced particles is independent of reduced motion (FR-15).
    expect(shell.settings.reducedMotion).toBe(false);
    // The screen was redrawn in Spanish straight away.
    expect(root.get('settings-back').textContent).toBe('Atr\u00e1s');

    const again = await boot(storage);
    expect(again.shell.settings).toMatchObject(expected);
    expect(again.root.get('title-play').textContent).toBe('Jugar');
    again.root.get('title-settings').click();
    expect((again.root.get('setting-music-volume').value)).toBe('30');
    expect(again.root.get('setting-reduced-particles').checked).toBe(true);
    expect(again.root.get('setting-haptics').checked).toBe(false);
    expect(again.root.get('setting-language-es').checked).toBe(true);
    expect(again.root.get('setting-language-en').checked).toBe(false);
  });

  it('keeps keyboard focus on the control that changed after the redraw', async () => {
    const { root } = await boot();
    root.get('title-settings').click();
    const slider = root.get('setting-effects-volume');
    slider.focus();
    change(slider, '50');
    await flush();
    const active = root.ownerDocument.activeElement;
    expect(active?.getAttribute('data-testid')).toBe('setting-effects-volume');
    expect(active).not.toBe(slider); // a fresh element after the redraw
  });

  it('announces each change in the status region', async () => {
    const { root } = await boot();
    root.get('title-settings').click();
    root.get('setting-haptics').click();
    expect(root.get('a11y-live').textContent.trim()).toBe('Vibration: off');
  });

  it('a P0 save without the new keys loads with safe defaults', () => {
    const p0 = { muted: true, reducedMotion: true, highContrast: false, textScale: 1, tutorials: true };
    expect(validateSettings(p0)).toEqual({ ...DEFAULT_SETTINGS, muted: true, reducedMotion: true, reducedParticles: true });
  });

  it('Escape on Settings goes back to the title', async () => {
    const { root, shell } = await boot();
    root.get('title-settings').click();
    root.get('setting-mute').dispatch('keydown', { key: 'Escape' });
    expect(shell.screen).toBe('title');
  });
});

describe('analytics copy and reset', () => {
  it('explains off by default, local only, never sent, and links the note to the toggle', async () => {
    const { root } = await boot();
    root.get('title-settings').click();
    const toggle = root.get('setting-analytics');
    expect(toggle.checked).toBe(false);
    const note = root.get('analytics-note');
    expect(toggle.getAttribute('aria-describedby')).toBe(note.id);
    expect(note.textContent).toMatch(/Off by default/);
    expect(note.textContent).toMatch(/this device only/);
    expect(note.textContent).toMatch(/Nothing is ever sent/);
  });

  it('the clear control empties the local buffer', async () => {
    const client = createTelemetry();
    client.setEnabled(true);
    client.track({ type: 'level_start', levelId: 'level-1', resumed: false });
    expect(readAnalytics().length).toBe(1);
    const { root } = await boot();
    root.get('title-settings').click();
    expect(root.get('analytics-count').textContent).toContain('1');
    root.get('analytics-reset').click();
    expect(readAnalytics().length).toBe(0);
    expect(root.get('analytics-count').textContent).toContain('0');
    expect(root.get('a11y-live').textContent.trim()).toBe('Statistics cleared');
    client.setEnabled(false);
  });

  it('reset progress needs a confirmation step and focuses the safe choice', async () => {
    const { root } = await boot();
    root.get('title-settings').click();
    root.get('reset-progress').click();
    expect(root.find('reset-confirm')).not.toBeNull();
    expect(root.ownerDocument.activeElement?.getAttribute('data-testid')).toBe('reset-cancel');
  });
});
