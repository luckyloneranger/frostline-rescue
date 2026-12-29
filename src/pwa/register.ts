// Service-worker registration and update lifecycle, written against minimal structural types so
// it is unit-testable without a browser (tests/unit/pwa/register.test.ts).
//
// - The first install activates on its own and claims the page; that controllerchange must NOT
//   reload the page (the player may already be playing).
// - An update waits. `onUpdateReady(apply)` is called once a new worker is installed while an old
//   one controls the page; the UI shows a prompt and calls `apply()` only when the player accepts.
// - `apply()` asks the waiting worker to skipWaiting and reloads exactly once when it takes over.

export interface WorkerLike {
  state: string;
  postMessage(msg: unknown): void;
  addEventListener(type: 'statechange', fn: () => void): void;
}

export interface RegistrationLike {
  installing: WorkerLike | null;
  waiting: WorkerLike | null;
  addEventListener(type: 'updatefound', fn: () => void): void;
  update(): Promise<unknown>;
}

export interface ContainerLike {
  controller: unknown;
  register(url: string, opts: { scope: string }): Promise<RegistrationLike>;
  addEventListener(type: 'controllerchange', fn: () => void): void;
}

export interface RegisterOptions {
  container: ContainerLike;
  reload: () => void;
  onUpdateReady: (apply: () => void) => void;
  /** Subscribe to "page became visible" to re-check for updates; returns nothing. */
  onVisible?: (fn: () => void) => void;
  swUrl?: string;
  scope?: string;
}

export const SKIP_WAITING_MESSAGE = { type: 'FR_SKIP_WAITING' } as const;

export async function registerServiceWorker(opts: RegisterOptions): Promise<RegistrationLike | null> {
  const { container } = opts;
  let applying = false;
  let reloaded = false;
  let notified: WorkerLike | null = null;

  container.addEventListener('controllerchange', () => {
    // Only reload for an update the player accepted; the first install's claim is silent.
    if (!applying || reloaded) return;
    reloaded = true;
    opts.reload();
  });

  const notify = (worker: WorkerLike): void => {
    if (notified === worker) return;
    notified = worker;
    opts.onUpdateReady(() => {
      applying = true;
      worker.postMessage(SKIP_WAITING_MESSAGE);
    });
  };

  let reg: RegistrationLike;
  try {
    reg = await container.register(opts.swUrl ?? './sw.js', { scope: opts.scope ?? './' });
  } catch {
    return null; // e.g. private mode or unsupported scheme: the game still runs online
  }

  // An update that finished installing in an earlier visit is already waiting.
  if (reg.waiting && container.controller) notify(reg.waiting);

  reg.addEventListener('updatefound', () => {
    const worker = reg.installing;
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed' && container.controller) notify(worker);
    });
  });

  opts.onVisible?.(() => {
    reg.update().catch(() => {
      /* offline: try again next time */
    });
  });
  return reg;
}
