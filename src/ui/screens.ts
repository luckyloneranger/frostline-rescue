// DOM screens: loading, title, settings, level select, resume overlay, notices (spec 7.1, 7.3, 7.4).
// All controls are real buttons, checkboxes, sliders or selects, so touch, pointer and keyboard
// (Tab, Enter, Space, arrows) work. P1 access_i18n: every string comes from the string table,
// an aria-live status region announces screen and setting changes, focus is visible and kept
// inside the top-most layer (src/input/focus.ts), Escape goes Back from Settings and Level select,
// and the active language follows SettingsData.locale.
import type { LevelRow, SettingsModel, ShellView, TitleModel } from '../app/shell';
import { installFocusManager } from '../input/focus';
import type { MessageKey } from '../i18n/keys';
import { getLocale, setLocale } from '../i18n/runtime';
import { NOTICES, type SettingsData } from '../persist';
import { renderSettings } from './settings';
import { tk } from './strings';

export interface ScreenHandlers {
  onPlay(): void;
  onContinue(): void;
  onSettings(): void;
  onLevels(): void;
  /** P2 stage B additive seam: opens the level editor (title screen button `title-editor`). */
  onEditor?(): void;
  /** P2 stage B additive seam: opens the Daily Challenge (title screen button `title-daily`). */
  onDaily?(): void;
  /** P2-7 additive seam: opens the Cosmetics screen (title screen button `title-cosmetics`). */
  onCosmetics?(): void;
  /** P2-8 additive seam: draws the Cloud saves section inside Settings. */
  renderCloud?(parent: HTMLElement, announce: (text: string) => void, button: (parent: HTMLElement, id: string, label: string, onClick: () => void, secondary?: boolean) => HTMLButtonElement): void;
  onStartLevel(id: string): void;
  onBack(): void;
  onSetting(patch: Partial<SettingsData>): void;
  onReset(confirmed: boolean): void;
  onResume(): void;
  onUnlockAudio(): void;
  /**
   * P1 additive seam (owner: product): custom level-select body. When set, it renders the rows into
   * `card` (title and Back button are drawn by screens). `start` launches an unlocked level.
   */
  renderLevels?(card: HTMLElement, rows: readonly LevelRow[], start: (id: string) => void): void;
}

export interface Screens extends ShellView {
  showResume(): void;
  hideResume(): void;
  readonly resumeVisible: boolean;
  /** P1 additive: speak a short status message through the polite aria-live region. */
  announce(text: string): void;
  destroy(): void;
}

const NOTICE_KEYS: readonly (readonly [string, MessageKey])[] = [
  [NOTICES.runRecovered, 'menu.notice.runRecovered'],
  [NOTICES.runLost, 'menu.notice.runLost'],
  [NOTICES.profileRecovered, 'menu.notice.profileRecovered'],
  [NOTICES.profileLost, 'menu.notice.profileLost'],
  [NOTICES.settingsLost, 'menu.notice.settingsLost'],
];

/** Translate the persistence layer's English save notices (joined by the shell) into the UI language. */
export function localizeNotice(text: string): string {
  let out = text;
  for (const [en, key] of NOTICE_KEYS) out = out.split(en).join(tk(key));
  return out;
}

const CSS = `
.fr-screen{position:absolute;inset:0;z-index:30;display:flex;align-items:flex-start;justify-content:center;background:linear-gradient(#dfe9f2,#b8cde2);font-family:Nunito,system-ui,sans-serif;color:#1D3142;overflow:auto}
.fr-screen[hidden]{display:none}
.fr-card{display:flex;flex-direction:column;gap:12px;align-items:stretch;margin:auto;box-sizing:border-box;padding:24px;min-width:240px;max-width:min(92vw,420px);text-align:center}
.fr-card h1{margin:0;font-size:calc(34px*var(--fr-ts,1))}
.fr-card h2{margin:0;font-size:calc(24px*var(--fr-ts,1))}
.fr-card p,.fr-card label{font-size:calc(16px*var(--fr-ts,1));font-weight:700;margin:0}
.fr-menu-btn{min-height:48px;border:0;border-radius:14px;font:800 calc(18px*var(--fr-ts,1)) Nunito,system-ui,sans-serif;background:#FFB347;color:#1D3142;cursor:pointer;padding:8px 16px}
.fr-menu-btn.secondary{background:#E8EEF5}
.fr-menu-btn[disabled]{opacity:.45;cursor:not-allowed}
.fr-row{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:44px;text-align:left}
.fr-row input[type=checkbox],.fr-row input[type=radio]{width:24px;height:24px;flex:none}
.fr-radios{display:flex;flex-direction:column;gap:2px}
.fr-row select{min-height:40px;font:700 calc(15px*var(--fr-ts,1)) Nunito,system-ui,sans-serif;border-radius:8px}
.fr-range{display:flex;align-items:center;gap:8px;flex:none}
.fr-range input[type=range]{width:120px;min-height:32px}
.fr-range-value{min-width:3.2em;text-align:right;font-weight:800;font-size:calc(14px*var(--fr-ts,1))}
.fr-set-group{border:0;border-top:2px solid rgba(29,49,66,.25);margin:0;padding:6px 0 0;display:flex;flex-direction:column;gap:6px}
.fr-set-group legend{font-weight:800;font-size:calc(13px*var(--fr-ts,1));text-transform:uppercase;letter-spacing:.06em;padding:0 6px 0 0;text-align:left}
.fr-card p.fr-set-note{font-size:calc(13px*var(--fr-ts,1));font-weight:600;text-align:left;line-height:1.35}
.fr-notice{font-size:calc(14px*var(--fr-ts,1));font-weight:700;color:#7a3b00;background:#fff3d6;border-radius:10px;padding:8px}
.fr-notice::before{content:"\\26A0\\FE0E ";}
.fr-toast{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);z-index:50;background:#1D3142;color:#fff;border-radius:12px;padding:8px 14px;font:700 14px Nunito,system-ui,sans-serif}
.fr-resume{position:absolute;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;background:rgba(14,27,38,.55)}
.fr-resume[hidden],.fr-toast[hidden]{display:none}
.fr-resume .fr-card{background:#1D3142;color:#fff;border-radius:16px;padding:16px 20px}
.fr-a11y-sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
.fr-high-contrast .fr-screen{background:#000;color:#fff}
.fr-high-contrast .fr-menu-btn{background:#fff;color:#000;border:2px solid #fff}
.fr-high-contrast .fr-set-group{border-top-color:#fff}
.fr-reduced-motion *{animation:none!important;transition:none!important}
/* Visible focus everywhere: a two-colour ring that shows on light snow and dark panels alike. */
.fr-a11y-root :is(button,input,select,a,[tabindex]):focus-visible,[data-testid=pwa-update] button:focus-visible{outline:3px solid #FFD27A!important;outline-offset:2px!important;box-shadow:0 0 0 6px #1D3142!important}
/* Disabled buttons differ by pattern, not only by fading. */
.fr-a11y-root :is(.fr-menu-btn,.fr-btn,.fr-level-card)[disabled]{background-image:repeating-linear-gradient(135deg,transparent 0 6px,rgba(29,49,66,.14) 6px 9px)}
/* Colour-independent warnings and states (spec 5.2): an icon or text marks each state. */
.fr-a11y-root .fr-fuel:is([data-warning=low],[data-warning=very-low])::before{content:"\\26A0\\FE0E ";}
.fr-a11y-root .fr-fuel:is([data-warning=critical],[data-warning=out])::before{content:"\\26A0\\FE0E\\26A0\\FE0E ";}
.fr-a11y-root .fr-fuel:is([data-warning=critical],[data-warning=out]){text-decoration:underline wavy;text-underline-offset:3px}
.fr-a11y-root .fr-cond[data-low=true]::before{content:"\\26A0\\FE0E ";}
.fr-a11y-root .fr-forecast[data-mode=blizzard]::before{content:"\\2744\\FE0E ";}
.fr-a11y-root .fr-capacity[data-state=full]{outline:2px dashed currentColor;outline-offset:-3px}
.fr-a11y-root .fr-role[aria-pressed=true]::before{content:"\\2713 ";}
.fr-a11y-root .fr-level-card[data-status=done] .fr-level-title::before{content:"\\2713 ";}
.fr-a11y-root .fr-level-card[data-status=locked] .fr-level-title::before{content:"\\1F512\\FE0E ";}
`;

export function createScreens(root: HTMLElement, h: ScreenHandlers): Screens {
  const doc = root.ownerDocument;
  const mk = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement): HTMLElementTagNameMap[K] => {
    const e = doc.createElement(tag);
    e.className = cls;
    parent.appendChild(e);
    return e;
  };
  root.classList?.add('fr-a11y-root');
  const style = mk('style', '', root);
  style.textContent = CSS;
  const screen = mk('div', 'fr-screen', root);
  screen.setAttribute('data-testid', 'screen');
  screen.setAttribute('data-no-game-keys', '');
  const toast = mk('div', 'fr-toast', root);
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');
  toast.hidden = true;
  const resume = mk('div', 'fr-resume', root);
  resume.setAttribute('data-testid', 'resume-overlay');
  resume.setAttribute('role', 'dialog');
  resume.setAttribute('aria-modal', 'true');
  resume.setAttribute('data-no-game-keys', '');
  resume.hidden = true;
  // App-level status region for screen changes and setting confirmations (the HUD has its own).
  const live = mk('div', 'fr-a11y-sr', root);
  live.setAttribute('role', 'status');
  live.setAttribute('aria-live', 'polite');
  live.setAttribute('aria-atomic', 'true');
  live.setAttribute('data-testid', 'a11y-live');
  let liveFlip = false;
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  let current = '';
  let lastSettings: SettingsModel | null = null;
  const uninstallFocus = installFocusManager(root);

  const announce = (text: string): void => {
    // Alternate a trailing no-break space so repeating the same message is announced again.
    liveFlip = !liveFlip;
    live.textContent = text + (liveFlip ? '\u00a0' : '');
  };

  const card = (name: string, title: string, level: 1 | 2 = 2): HTMLElement => {
    screen.hidden = false;
    screen.textContent = '';
    screen.setAttribute('data-screen', name);
    const c = mk('div', 'fr-card', screen);
    const heading = mk(level === 1 ? 'h1' : 'h2', '', c);
    heading.id = `fr-screen-${name}-title`;
    heading.textContent = title;
    screen.setAttribute('role', 'region');
    screen.setAttribute('aria-labelledby', heading.id);
    if (name !== current) {
      current = name;
      announce(tk(`a11y.screen.${name}` as MessageKey));
    }
    return c;
  };
  const button = (parent: HTMLElement, id: string, label: string, onClick: () => void, secondary = false, disabled = false): HTMLButtonElement => {
    const b = mk('button', 'fr-menu-btn' + (secondary ? ' secondary' : ''), parent);
    b.setAttribute('type', 'button');
    b.setAttribute('data-testid', id);
    b.textContent = label;
    if (disabled) b.setAttribute('disabled', '');
    b.addEventListener('click', () => {
      h.onUnlockAudio();
      if (!disabled) onClick();
    });
    return b;
  };
  const focusFirst = (c: HTMLElement): void => {
    const b = c.querySelector('button:not([disabled]), input:not([disabled]), select:not([disabled])') as HTMLElement | null;
    b?.focus?.();
  };
  // Escape goes Back from Settings and Level select (the game's own Escape is not used in menus).
  screen.addEventListener('keydown', (ev: Event) => {
    const e = ev as KeyboardEvent;
    if (e.key !== 'Escape') return;
    const name = screen.getAttribute('data-screen');
    if (name !== 'settings' && name !== 'levels') return;
    e.preventDefault?.();
    h.onUnlockAudio();
    h.onBack();
  });

  const showSettings = (m: SettingsModel): void => {
    lastSettings = m;
    // The shell re-renders after every change: keep keyboard focus on the same control.
    const active = doc.activeElement as HTMLElement | null;
    const keepId = current === 'settings' && active && screen.contains(active) ? active.getAttribute('data-testid') : null;
    const scroll = screen.scrollTop;
    const c = card('settings', tk('settings.title'));
    renderSettings(c, m, {
      onSetting: h.onSetting,
      onReset: h.onReset,
      onBack: h.onBack,
      announce,
      button: (parent, id, label, onClick, secondary) => button(parent, id, label, onClick, secondary),
      ...(h.renderCloud ? { renderCloud: (p: HTMLElement) => h.renderCloud?.(p, announce, button) } : {}),
    });
    if (keepId) (c.querySelector(`[data-testid="${keepId}"]`) as HTMLElement | null)?.focus?.();
    else focusFirst(c);
    screen.scrollTop = scroll;
  };

  return {
    get resumeVisible() {
      return !resume.hidden;
    },
    announce,
    showLoading() {
      const c = card('loading', tk('menu.gameTitle'), 1);
      const p = mk('p', '', c);
      p.textContent = tk('menu.loading');
      p.setAttribute('aria-busy', 'true');
      // Spec 7.1: a mute control is available before the game finishes loading.
      const mute = button(c, 'loading-mute', tk('menu.loadingMute'), () => {
        h.onSetting({ muted: true });
        mute.disabled = true;
        mute.textContent = tk('menu.loadingMuted');
        announce(tk('menu.loadingMuted'));
      }, true);
    },
    showTitle(m: TitleModel) {
      const c = card('title', tk('menu.gameTitle'), 1);
      if (m.notice) {
        const n = mk('div', 'fr-notice', c);
        n.setAttribute('data-testid', 'save-notice');
        n.setAttribute('role', 'alert');
        n.textContent = localizeNotice(m.notice);
      }
      button(c, 'title-play', tk('menu.play'), h.onPlay);
      button(c, 'title-continue', tk('menu.continue'), h.onContinue, true, !m.canContinue);
      button(c, 'title-settings', tk('menu.settings'), h.onSettings, true);
      if (m.canLevelSelect) button(c, 'title-levels', tk('menu.levelSelect'), h.onLevels, true);
      if (h.onDaily) button(c, 'title-daily', tk('daily.open'), h.onDaily, true);
      if (h.onCosmetics) button(c, 'title-cosmetics', tk('cosmetics.open'), h.onCosmetics, true);
      if (h.onEditor) button(c, 'title-editor', tk('editor.open'), h.onEditor, true);
      focusFirst(c);
    },
    showSettings,
    showLevels(rows: readonly LevelRow[]) {
      const c = card('levels', tk('menu.levelSelect'));
      if (h.renderLevels) h.renderLevels(c, rows, (id) => h.onStartLevel(id));
      else for (const r of rows) {
        const label = `${r.name}${r.completed ? tk('levels.suffix.done') : r.unlocked ? '' : tk('levels.suffix.locked')}`;
        button(c, `level-${r.id}`, label, () => h.onStartLevel(r.id), false, !r.unlocked);
      }
      button(c, 'levels-back', tk('menu.back'), h.onBack, true);
      focusFirst(c);
    },
    hideMenus() {
      screen.hidden = true;
      screen.textContent = '';
      screen.removeAttribute('data-screen');
      if (current !== 'playing') {
        current = 'playing';
        announce(tk('a11y.screen.playing'));
      }
    },
    applySettings(s: SettingsData) {
      const cl = root.classList;
      cl.toggle('fr-high-contrast', s.highContrast);
      cl.toggle('fr-reduced-motion', s.reducedMotion);
      root.style.setProperty('--fr-ts', String(s.textScale));
      const before = getLocale();
      const locale = setLocale(s.locale);
      const html = doc.documentElement as HTMLElement | null;
      if (html) html.lang = locale;
      root.setAttribute('lang', locale);
      // Language switched while a static screen is up: redraw it in the new language. Settings is
      // redrawn by the shell itself after the change is saved.
      if (locale !== before && current === 'settings' && lastSettings) showSettings({ ...lastSettings, settings: s });
    },
    notice(text) {
      if (toastTimer) clearTimeout(toastTimer);
      toast.hidden = text === null;
      toast.textContent = text ?? '';
      if (text) toastTimer = setTimeout(() => (toast.hidden = true), 4000);
    },
    showResume() {
      resume.textContent = '';
      const c = mk('div', 'fr-card', resume);
      const p = mk('p', '', c);
      p.id = 'fr-resume-title';
      p.textContent = tk('menu.paused');
      resume.setAttribute('aria-labelledby', p.id);
      const b = button(c, 'resume-btn', tk('menu.resume'), () => h.onResume());
      resume.hidden = false;
      b.focus?.();
    },
    hideResume() {
      resume.hidden = true;
      resume.textContent = '';
    },
    destroy() {
      uninstallFocus();
      style.remove();
      screen.remove();
      toast.remove();
      resume.remove();
      live.remove();
      root.classList?.remove('fr-a11y-root');
    },
  };
}
