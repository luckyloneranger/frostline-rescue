/**
 * Thin native (Capacitor) adapter. A no-op in the browser: it makes no network calls and loads
 * no plugin code unless the page runs inside the native shell.
 *
 * - Native app pause/resume is mapped onto the EXISTING `visibilitychange` pause path in
 *   `src/app/bootstrap.ts` (no separate pause logic).
 * - Haptics reuse `navigator.vibrate`, which `src/audio/audio.ts` already gates on the haptics
 *   setting; the shim also checks the setting itself, so "off" is respected on every path.
 */

export type HapticsPlugin = {
  vibrate(opts: { duration: number }): Promise<void>;
};
export type AppPlugin = {
  addListener(event: 'appStateChange', cb: (s: { isActive: boolean }) => void): unknown;
};

export interface NativeDeps {
  readonly isNative: () => boolean;
  readonly loadApp: () => Promise<AppPlugin>;
  readonly loadHaptics: () => Promise<HapticsPlugin>;
  readonly doc: Document;
  readonly nav: { vibrate?: unknown };
  /** Current value of the haptics setting. */
  readonly hapticsEnabled: () => boolean;
}

export interface NativeHandle {
  readonly active: boolean;
}

const INACTIVE: NativeHandle = { active: false };

/** Force `document.visibilityState` and fire `visibilitychange`, so existing listeners run. */
export function emitVisibility(doc: Document, hidden: boolean): void {
  const state = hidden ? 'hidden' : 'visible';
  if (doc.visibilityState === state) return;
  Object.defineProperty(doc, 'visibilityState', { configurable: true, get: () => state });
  Object.defineProperty(doc, 'hidden', { configurable: true, get: () => hidden });
  doc.dispatchEvent(new Event('visibilitychange'));
}

export async function initNative(deps: NativeDeps): Promise<NativeHandle> {
  if (!deps.isNative()) return INACTIVE;
  try {
    const app = await deps.loadApp();
    app.addListener('appStateChange', (s) => emitVisibility(deps.doc, !s.isActive));
  } catch {
    /* plugin unavailable: the web visibility events still apply */
  }
  // Installed synchronously: the audio engine checks for navigator.vibrate when it is created.
  let haptics: Promise<HapticsPlugin> | undefined;
  deps.nav.vibrate = (pattern: number | number[]): boolean => {
    if (!deps.hapticsEnabled()) return false;
    const total = (Array.isArray(pattern) ? pattern : [pattern]).reduce((a, b, i) => (i % 2 === 0 ? a + b : a), 0);
    haptics ??= deps.loadHaptics();
    haptics.then((h) => h.vibrate({ duration: Math.max(1, Math.round(total)) })).catch(() => undefined);
    return true;
  };
  return { active: true };
}

/** Browser entry point: resolves immediately in a normal browser. */
let hapticsOn = true;
/** Mirror of the haptics setting (the audio engine also gates on it). */
export function setNativeHaptics(on: boolean): void {
  hapticsOn = on;
}

export async function initNativeShell(hapticsEnabled: () => boolean = () => hapticsOn): Promise<NativeHandle> {
  if (typeof window === 'undefined') return INACTIVE;
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (!cap?.isNativePlatform?.()) return INACTIVE;
  return initNative({
    isNative: () => true,
    loadApp: async () => (await import('@capacitor/app')).App as unknown as AppPlugin,
    loadHaptics: async () => (await import('@capacitor/haptics')).Haptics as unknown as HapticsPlugin,
    doc: document,
    nav: navigator as unknown as { vibrate?: unknown },
    hapticsEnabled,
  });
}
