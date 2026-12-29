// Browser-side helpers over the `window.__frostline` test hook (sim, session, shell).
import { expect, type Page } from '@playwright/test';
import type { Checkpoint } from '../../../src/contracts';

export interface PageSnap {
  levelId: string;
  tick: number;
  phase: string;
  failure: { reason: string } | null;
  checkpointAvailable: boolean;
  player: { position: { x: number; y: number } };
  survivors: { id: string; status: string; role: string | null }[];
  camp: { fuel: number; storage: Record<string, number>; pads: { id: string; state: string }[] };
  weather: { stage: string };
}

type Hook = {
  sim: { snapshot(): PageSnap; stateHash(): string; checkpoint(): Checkpoint; restore(cp: Checkpoint, retry?: Checkpoint | null): void };
  shell: { run: { current: { tick: number; hash: string } } | null; profile: { completedLevels: string[] } };
};
declare global {
  interface Window {
    __frostline?: Hook;
  }
}

export const VIEWPORTS = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
] as const;

export function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

export const snap = (page: Page): Promise<PageSnap> => page.evaluate(() => window.__frostline!.sim.snapshot());
export const stateHash = (page: Page): Promise<string> => page.evaluate(() => window.__frostline!.sim.stateHash());

/** Wait until a level is running in the page (optionally a specific one). */
export async function waitForLevel(page: Page, levelId?: string): Promise<void> {
  await expect(page.locator('#game canvas')).toBeVisible();
  await page.waitForFunction(
    (id) => {
      const f = window.__frostline;
      if (!f) return false;
      const s = f.sim.snapshot();
      return (id === null || s.levelId === id) && s.tick > 2;
    },
    levelId ?? null,
  );
}

/** Replace the running sim state with a checkpoint (and optionally its retry checkpoint). */
export async function inject(page: Page, current: Checkpoint, retry?: Checkpoint | null): Promise<void> {
  await page.evaluate(([c, r]) => window.__frostline!.sim.restore(c as Checkpoint, r as Checkpoint | null | undefined), [current, retry] as const);
}

/** Emulate the tab going hidden or visible (Playwright pages are always visible). */
export async function setTabHidden(page: Page, hidden: boolean): Promise<void> {
  await page.evaluate((h) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

/** Wait until the shell has persisted a run whose current checkpoint is at `tick`. */
export async function waitForSavedTick(page: Page, tick: number): Promise<void> {
  await page.waitForFunction((t) => window.__frostline?.shell.run?.current.tick === t, tick);
}
