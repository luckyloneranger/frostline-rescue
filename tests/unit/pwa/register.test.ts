import { describe, expect, it } from 'vitest';
import { registerServiceWorker, SKIP_WAITING_MESSAGE, type WorkerLike } from '../../../src/pwa/register';

function fakeWorker(state = 'installing') {
  const listeners: (() => void)[] = [];
  const sent: unknown[] = [];
  const w: WorkerLike & { sent: unknown[]; setState(s: string): void } = {
    state,
    sent,
    postMessage: (m) => sent.push(m),
    addEventListener: (_t, fn) => listeners.push(fn),
    setState(s: string) {
      w.state = s;
      listeners.forEach((f) => f());
    },
  };
  return w;
}

function setup(opts: { controller?: boolean; waiting?: WorkerLike | null; fail?: boolean } = {}) {
  const ctrlListeners: (() => void)[] = [];
  const updateListeners: (() => void)[] = [];
  const reg = {
    installing: null as WorkerLike | null,
    waiting: opts.waiting ?? null,
    addEventListener: (_t: 'updatefound', fn: () => void) => updateListeners.push(fn),
    updates: 0,
    update: async () => void reg.updates++,
  };
  const state = { reloads: 0, ready: [] as (() => void)[], registeredWith: null as unknown, visible: null as null | (() => void) };
  const container = {
    controller: opts.controller ? {} : null,
    register: async (url: string, o: { scope: string }) => {
      state.registeredWith = [url, o.scope];
      if (opts.fail) throw new Error('SecurityError');
      return reg;
    },
    addEventListener: (_t: 'controllerchange', fn: () => void) => ctrlListeners.push(fn),
  };
  const run = registerServiceWorker({
    container,
    reload: () => void state.reloads++,
    onUpdateReady: (apply) => state.ready.push(apply),
    onVisible: (fn) => (state.visible = fn),
  });
  return {
    run,
    reg,
    state,
    controllerChange: () => ctrlListeners.forEach((f) => f()),
    updateFound: (w: WorkerLike) => {
      reg.installing = w;
      updateListeners.forEach((f) => f());
    },
  };
}

describe('service worker registration lifecycle', () => {
  it('registers ./sw.js with a relative scope', async () => {
    const s = setup();
    await s.run;
    expect(s.state.registeredWith).toEqual(['./sw.js', './']);
  });

  it('first install (no controller) shows no prompt, and its claim does not reload the page', async () => {
    const s = setup({ controller: false });
    await s.run;
    const w = fakeWorker();
    s.updateFound(w);
    w.setState('installed');
    s.controllerChange();
    expect(s.state.ready).toHaveLength(0);
    expect(s.state.reloads).toBe(0);
  });

  it('an update installed under an old controller prompts; apply posts skip-waiting and reloads once', async () => {
    const s = setup({ controller: true });
    await s.run;
    const w = fakeWorker();
    s.updateFound(w);
    w.setState('installed');
    w.setState('installed');
    expect(s.state.ready).toHaveLength(1);
    expect(w.sent).toEqual([]);
    s.state.ready[0]!();
    expect(w.sent).toEqual([SKIP_WAITING_MESSAGE]);
    s.controllerChange();
    s.controllerChange();
    expect(s.state.reloads).toBe(1);
  });

  it('a worker already waiting from an earlier visit prompts right away', async () => {
    const waiting = fakeWorker('installed');
    const s = setup({ controller: true, waiting });
    await s.run;
    expect(s.state.ready).toHaveLength(1);
  });

  it('declining the prompt never activates the update', async () => {
    const s = setup({ controller: true });
    await s.run;
    const w = fakeWorker();
    s.updateFound(w);
    w.setState('installed');
    s.controllerChange();
    expect(w.sent).toEqual([]);
    expect(s.state.reloads).toBe(0);
  });

  it('rechecks for updates when the page becomes visible; registration failure is non-fatal', async () => {
    const s = setup();
    await s.run;
    s.state.visible!();
    expect(s.reg.updates).toBe(1);
    expect(await setup({ fail: true }).run).toBeNull();
  });
});
