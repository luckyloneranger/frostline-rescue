// P1 access_i18n: keyboard focus for menus and dialogs (spec 5.2 "keyboard-only completion").
// - When a dialog opens (pause, failure, completion, resume) and focus is outside it, focus moves
//   to its primary enabled button, so Enter works at once without hunting with Tab.
// - Tab and Shift+Tab stay inside the top-most open layer (resume overlay, menu screen, HUD dialog)
//   so focus never lands on controls hidden behind it.
// The DOM-free helpers are exported for unit tests; installFocusManager needs a browser.

const RESUME_LAYER = '[data-testid="resume-overlay"]';
const SCREEN_LAYER = '[data-testid="screen"]';
const HUD_LAYER = '[data-testid="hud-overlay"]';

/**
 * Layers that own focus while visible, from top-most to bottom-most. P2 stage B: the level editor
 * overlay sits above the menu screen and manages its own initial focus (the map canvas).
 */
export const FOCUS_LAYERS: readonly string[] = [RESUME_LAYER, '[data-testid="editor"]', '[data-testid="daily"]', '[data-testid="cosmetics"]', SCREEN_LAYER, HUD_LAYER];

export const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/** Index of the element Tab should move to inside a layer with `count` focusables. */
export function nextFocusIndex(current: number, count: number, backwards: boolean): number {
  if (count <= 0) return -1;
  if (current < 0) return backwards ? count - 1 : 0;
  return backwards ? (current - 1 + count) % count : (current + 1) % count;
}

function isShown(el: Element): boolean {
  for (let e: Element | null = el; e; e = e.parentElement) if ((e as HTMLElement).hidden) return false;
  return true;
}

export function topLayer(root: ParentNode): HTMLElement | null {
  for (const sel of FOCUS_LAYERS) {
    const el = root.querySelector(sel) as HTMLElement | null;
    if (el && isShown(el) && el.querySelector(FOCUSABLE)) return el;
  }
  return null;
}

function focusables(layer: HTMLElement): HTMLElement[] {
  return [...layer.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(isShown);
}

/**
 * Focus the dialog's primary action: the first enabled button not styled as secondary (Resume in
 * the pause dialog, Next or Retry on the result dialogs), else the first enabled button.
 */
export function focusPrimary(dialog: ParentNode): void {
  const buttons = [...dialog.querySelectorAll<HTMLElement>('button:not([disabled])')];
  const primary = buttons.find((b) => !b.classList.contains('fr-btn-secondary') && !b.classList.contains('secondary')) ?? buttons[0];
  primary?.focus();
}

/** Install on the game root. Returns an uninstall function. */
export function installFocusManager(root: HTMLElement): () => void {
  const doc = root.ownerDocument;
  if (typeof MutationObserver === 'undefined' || !doc.defaultView) return () => {};
  let scheduled = false;
  const check = (): void => {
    scheduled = false;
    const dialog = [RESUME_LAYER, HUD_LAYER]
      .map((sel) => root.querySelector(sel ?? '') as HTMLElement | null)
      .find((el): el is HTMLElement => el !== null && isShown(el) && el.querySelector('button:not([disabled])') !== null);
    if (!dialog) return;
    // A visible menu screen above the HUD dialog keeps its own focus (pause -> Settings).
    const screen = root.querySelector(SCREEN_LAYER) as HTMLElement | null;
    if (dialog.getAttribute('data-testid') === 'hud-overlay' && screen && isShown(screen)) return;
    const active = doc.activeElement;
    if (active && dialog.contains(active)) return;
    focusPrimary(dialog);
  };
  const schedule = (): void => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(check);
  };
  const obs = new MutationObserver(schedule);
  obs.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'disabled'] });

  const onKey = (ev: KeyboardEvent): void => {
    if (ev.key !== 'Tab') return;
    const layer = topLayer(root);
    if (!layer) return;
    const items = focusables(layer);
    if (items.length === 0) return;
    const i = items.indexOf(doc.activeElement as HTMLElement);
    const atEdge = i < 0 || (ev.shiftKey ? i === 0 : i === items.length - 1);
    if (!atEdge) return; // let the browser move focus normally inside the layer
    ev.preventDefault();
    items[nextFocusIndex(i, items.length, ev.shiftKey)]?.focus();
  };
  doc.addEventListener('keydown', onKey, true);
  return () => {
    obs.disconnect();
    doc.removeEventListener('keydown', onKey, true);
  };
}
