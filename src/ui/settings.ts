// P1 access_i18n: the Settings screen (spec 5.2 accessibility, FR-15, 11.9, 11.10).
// The control list is a pure model (settingsControls) so it is unit-tested without a DOM; the
// renderer turns it into real labelled checkboxes, range sliders, selects and buttons.
// Every change goes out through onSetting and is persisted by the shell (settings contract).
import { readAnalytics, resetAnalytics } from '../analytics';
import { SUPPORTED_LOCALES, resolveLocale } from '../i18n/runtime';
import type { MessageKey } from '../i18n/keys';
import type { SettingsModel } from '../app/shell';
import { TEXT_SCALES, type SettingsData, type TextScale } from '../persist';
import { tk } from './strings';

export type SettingsSection = 'sound' | 'display' | 'gameplay' | 'language' | 'privacy';

export type SettingsControl =
  | { readonly kind: 'toggle'; readonly id: string; readonly section: SettingsSection; readonly key: BoolKey; readonly label: string; readonly value: boolean; readonly disabled: boolean; readonly describedBy?: string }
  | { readonly kind: 'range'; readonly id: string; readonly section: SettingsSection; readonly key: 'musicVolume' | 'effectsVolume'; readonly label: string; readonly value: number; readonly valueText: string }
  | { readonly kind: 'select'; readonly id: string; readonly section: SettingsSection; readonly key: 'textScale'; readonly label: string; readonly value: string; readonly options: readonly ChoiceOption[] }
  /** Radio group: arrow keys change it the same way on every platform (a closed <select> does not). */
  | { readonly kind: 'radio'; readonly id: string; readonly section: SettingsSection; readonly key: 'locale'; readonly label: string; readonly value: string; readonly options: readonly ChoiceOption[] };

export interface ChoiceOption {
  readonly value: string;
  readonly label: string;
  readonly lang?: string;
}

type BoolKey = 'muted' | 'haptics' | 'reducedMotion' | 'reducedParticles' | 'highContrast' | 'tutorials' | 'analyticsOptIn';

export const SECTION_ORDER: readonly SettingsSection[] = ['sound', 'display', 'gameplay', 'language', 'privacy'];

const SECTION_KEYS: Readonly<Record<SettingsSection | 'progress', MessageKey>> = {
  sound: 'settings.section.sound',
  display: 'settings.section.display',
  gameplay: 'settings.section.gameplay',
  language: 'settings.section.language',
  privacy: 'settings.section.privacy',
  progress: 'settings.section.progress',
};

const TEXT_SCALE_KEYS: Readonly<Record<TextScale, MessageKey>> = {
  1: 'settings.textSize.normal',
  1.25: 'settings.textSize.large',
  1.5: 'settings.textSize.largest',
};

export const volumePercent = (v: number): number => Math.round(Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0)) * 100);

/** Pure list of settings controls, in screen order, with labels in the active language. */
export function settingsControls(m: SettingsModel): SettingsControl[] {
  const s = m.settings;
  const toggle = (id: string, section: SettingsSection, key: BoolKey, label: MessageKey, disabled = false, describedBy?: string): SettingsControl => ({
    kind: 'toggle', id, section, key, label: tk(label), value: s[key], disabled, ...(describedBy ? { describedBy } : {}),
  });
  const range = (id: string, key: 'musicVolume' | 'effectsVolume', label: MessageKey): SettingsControl => ({
    kind: 'range', id, section: 'sound', key, label: tk(label), value: volumePercent(s[key]), valueText: tk('settings.volumeValue', { pct: volumePercent(s[key]) }),
  });
  return [
    toggle('mute', 'sound', 'muted', 'settings.mute'),
    range('music-volume', 'musicVolume', 'settings.musicVolume'),
    range('effects-volume', 'effectsVolume', 'settings.effectsVolume'),
    toggle('haptics', 'sound', 'haptics', 'settings.haptics'),
    toggle('reduced-motion', 'display', 'reducedMotion', 'settings.reducedMotion'),
    toggle('reduced-particles', 'display', 'reducedParticles', 'settings.reducedParticles'),
    toggle('high-contrast', 'display', 'highContrast', 'settings.highContrast'),
    {
      kind: 'select', id: 'text-size', section: 'display', key: 'textScale', label: tk('settings.textSize'), value: String(s.textScale),
      options: TEXT_SCALES.map((sc) => ({ value: String(sc), label: tk(TEXT_SCALE_KEYS[sc]) })),
    },
    toggle('tutorials', 'gameplay', 'tutorials', m.canDisableTutorials ? 'settings.tutorials' : 'settings.tutorialsLocked', !m.canDisableTutorials),
    {
      kind: 'radio', id: 'language', section: 'language', key: 'locale', label: tk('settings.language'), value: resolveLocale(s.locale),
      options: SUPPORTED_LOCALES.map((l) => ({ value: l.id, label: l.name, lang: l.id })),
    },
    toggle('analytics', 'privacy', 'analyticsOptIn', 'settings.analytics', false, 'set-analytics-note'),
  ];
}

/** The patch a control change produces (range values are 0..100 on screen, 0..1 in settings). */
export function patchFor(c: SettingsControl, raw: boolean | string | number): Partial<SettingsData> {
  if (c.kind === 'toggle') return { [c.key]: raw === true } as Partial<SettingsData>;
  if (c.kind === 'range') return { [c.key]: Math.min(100, Math.max(0, Number(raw) || 0)) / 100 } as Partial<SettingsData>;
  if (c.kind === 'select') {
    const n = Number(raw) as TextScale;
    return TEXT_SCALES.includes(n) ? { textScale: n } : {};
  }
  return { locale: resolveLocale(String(raw)) };
}

/** Screen-reader confirmation for a change ("Music volume: 40%", "Vibration: off"). */
export function changeAnnouncement(c: SettingsControl, raw: boolean | string | number): string {
  if (c.kind === 'toggle') return tk(raw === true ? 'a11y.setting.on' : 'a11y.setting.off', { name: c.label });
  if (c.kind === 'range') return tk('a11y.setting.value', { name: c.label, value: tk('settings.volumeValue', { pct: Number(raw) }) });
  const opt = c.options.find((o) => o.value === String(raw));
  return tk('a11y.setting.value', { name: c.label, value: opt?.label ?? String(raw) });
}

export interface SettingsRenderDeps {
  readonly onSetting: (patch: Partial<SettingsData>) => void;
  readonly onReset: (confirmed: boolean) => void;
  readonly onBack: () => void;
  readonly announce: (text: string) => void;
  /** P2-8 additive seam (owner: cloud): draws the Cloud saves section above Reset progress. */
  readonly renderCloud?: (parent: HTMLElement) => void;
  /** Real <button> factory from screens (testid, label, click with audio unlock). */
  readonly button: (parent: HTMLElement, id: string, label: string, onClick: () => void, secondary?: boolean) => HTMLButtonElement;
}

/** Render the settings body into `card` (screens draws the heading). */
export function renderSettings(card: HTMLElement, m: SettingsModel, deps: SettingsRenderDeps): void {
  const doc = card.ownerDocument;
  const mk = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    e.className = cls;
    parent.appendChild(e);
    return e;
  };
  const controls = settingsControls(m);
  const groups = new Map<SettingsSection | 'progress', HTMLElement>();
  const group = (section: SettingsSection | 'progress'): HTMLElement => {
    let g = groups.get(section);
    if (g) return g;
    g = mk('fieldset', 'fr-set-group', card);
    g.setAttribute('data-testid', `settings-section-${section}`);
    mk('legend', '', g).textContent = tk(SECTION_KEYS[section]);
    groups.set(section, g);
    return g;
  };
  for (const section of SECTION_ORDER) group(section);

  for (const c of controls) {
    const g = group(c.section);
    if (c.kind === 'radio') {
      // The section legend names the group; each option is a native radio with its own label.
      const radios = mk('div', 'fr-radios', g);
      radios.setAttribute('role', 'radiogroup');
      radios.setAttribute('aria-label', c.label);
      radios.setAttribute('data-testid', `setting-${c.id}`);
      radios.setAttribute('data-value', c.value);
      for (const o of c.options) {
        const row = mk('div', 'fr-row', radios);
        const lab = mk('label', '', row);
        lab.setAttribute('for', `set-${c.id}-${o.value}`);
        lab.textContent = o.label;
        if (o.lang) lab.setAttribute('lang', o.lang);
        const input = mk('input', '', row);
        input.type = 'radio';
        input.name = `set-${c.id}`;
        input.id = `set-${c.id}-${o.value}`;
        input.value = o.value;
        input.checked = o.value === c.value;
        input.setAttribute('data-testid', `setting-${c.id}-${o.value}`);
        input.addEventListener('change', () => {
          if (!input.checked) return;
          deps.onSetting(patchFor(c, o.value));
          deps.announce(changeAnnouncement(c, o.value));
        });
      }
      continue;
    }
    const row = mk('div', 'fr-row', g);
    const lab = mk('label', '', row);
    lab.setAttribute('for', `set-${c.id}`);
    lab.textContent = c.label;
    if (c.kind === 'toggle') {
      const input = mk('input', '', row);
      input.type = 'checkbox';
      input.id = `set-${c.id}`;
      input.setAttribute('data-testid', `setting-${c.id}`);
      input.checked = c.value;
      input.disabled = c.disabled;
      if (c.describedBy) input.setAttribute('aria-describedby', c.describedBy);
      input.addEventListener('change', () => {
        deps.onSetting(patchFor(c, input.checked));
        deps.announce(changeAnnouncement(c, input.checked));
      });
    } else if (c.kind === 'range') {
      const wrap = mk('span', 'fr-range', row);
      const input = mk('input', '', wrap);
      input.type = 'range';
      input.id = `set-${c.id}`;
      input.min = '0';
      input.max = '100';
      input.step = '5';
      input.value = String(c.value);
      input.setAttribute('data-testid', `setting-${c.id}`);
      input.setAttribute('aria-valuetext', c.valueText);
      const out = mk('output', 'fr-range-value', wrap);
      out.setAttribute('for', `set-${c.id}`);
      out.setAttribute('aria-hidden', 'true');
      out.textContent = c.valueText;
      // Live preview while dragging; the setting is saved once on release (change).
      input.addEventListener('input', () => {
        const text = tk('settings.volumeValue', { pct: Number(input.value) });
        out.textContent = text;
        input.setAttribute('aria-valuetext', text);
      });
      input.addEventListener('change', () => {
        deps.onSetting(patchFor(c, Number(input.value)));
        deps.announce(changeAnnouncement(c, Number(input.value)));
      });
    } else {
      const sel = mk('select', '', row);
      sel.id = `set-${c.id}`;
      sel.setAttribute('data-testid', `setting-${c.id}`);
      for (const o of c.options) {
        const opt = mk('option', '', sel);
        opt.value = o.value;
        opt.textContent = o.label;
        if (o.lang) opt.setAttribute('lang', o.lang);
        opt.selected = o.value === c.value;
      }
      sel.addEventListener('change', () => {
        deps.onSetting(patchFor(c, sel.value));
        deps.announce(changeAnnouncement(c, sel.value));
      });
    }
  }

  // Privacy copy and the local-data reset (spec 11.10: off by default, local only, never sent).
  const privacy = group('privacy');
  const note = mk('p', 'fr-set-note', privacy);
  note.id = 'set-analytics-note';
  note.setAttribute('data-testid', 'analytics-note');
  note.textContent = tk('settings.analytics.note');
  const count = mk('p', 'fr-set-note', privacy);
  count.setAttribute('data-testid', 'analytics-count');
  const showCount = (): void => {
    count.textContent = tk('settings.analytics.count', { n: readAnalytics().length });
  };
  showCount();
  deps.button(privacy, 'analytics-reset', tk('settings.analytics.reset'), () => {
    resetAnalytics();
    showCount();
    deps.announce(tk('settings.analytics.cleared'));
  }, true);

  deps.renderCloud?.(card);

  // Reset progress behind a confirmation step (spec 11.9).
  const progress = group('progress');
  const resetBox = mk('div', '', progress);
  deps.button(resetBox, 'reset-progress', tk('settings.reset'), () => {
    resetBox.textContent = '';
    const q = mk('p', '', resetBox);
    q.setAttribute('role', 'alert');
    q.textContent = tk('settings.reset.question');
    deps.button(resetBox, 'reset-confirm', tk('settings.reset.confirm'), () => deps.onReset(true));
    const cancel = deps.button(resetBox, 'reset-cancel', tk('settings.reset.cancel'), () => deps.onReset(false), true);
    cancel.focus?.();
  }, true);
  deps.button(card, 'settings-back', tk('menu.back'), deps.onBack);
}
