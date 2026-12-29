// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { initNative, initNativeShell, type NativeDeps } from '../../src/native';

function fakeDoc() {
  const listeners: Array<() => void> = [];
  const doc = {
    visibilityState: 'visible',
    hidden: false,
    dispatchEvent: () => {
      listeners.forEach((l) => l());
      return true;
    },
  };
  return { doc: doc as unknown as Document, listeners };
}

function setup(native: boolean, haptics = true) {
  const { doc, listeners } = fakeDoc();
  let cb: (s: { isActive: boolean }) => void = () => undefined;
  const vibrate = vi.fn(async () => undefined);
  const nav: { vibrate?: unknown } = {};
  const state = { haptics };
  const deps: NativeDeps = {
    isNative: () => native,
    loadApp: async () => ({ addListener: (_e, f) => void (cb = f) }),
    loadHaptics: async () => ({ vibrate }),
    doc,
    nav,
    hapticsEnabled: () => state.haptics,
  };
  return { deps, doc, listeners, nav, vibrate, state, fire: (a: boolean) => cb({ isActive: a }) };
}

// Event ctor is global in node >= 15.
describe('native adapter', () => {
  it('is a no-op outside the native shell', async () => {
    const s = setup(false);
    expect((await initNative(s.deps)).active).toBe(false);
    expect(s.nav.vibrate).toBeUndefined();
  });

  it('is a no-op in a plain browser entry point', async () => {
    expect((await initNativeShell(() => true)).active).toBe(false);
  });

  it('maps app pause/resume to visibilitychange', async () => {
    const s = setup(true);
    const seen: string[] = [];
    s.listeners.push(() => seen.push(s.doc.visibilityState));
    await initNative(s.deps);
    s.fire(false);
    s.fire(false); // duplicate is ignored
    s.fire(true);
    expect(seen).toEqual(['hidden', 'visible']);
  });

  it('routes haptics through the setting', async () => {
    const s = setup(true);
    await initNative(s.deps);
    const v = s.nav.vibrate as (p: number | number[]) => boolean;
    expect(v([30, 40, 30])).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(s.vibrate).toHaveBeenCalledWith({ duration: 60 });
    s.state.haptics = false;
    expect(v(20)).toBe(false);
    expect(s.vibrate).toHaveBeenCalledTimes(1);
  });
});
