// Verification-only: bundled and injected into the page to drive the sim like a player (extra steps for speed).
import { LEVEL_1 } from '../src/data/level1';
import { Autoplay } from '../tests/integration/autoplay';
type Sim = { snapshot(): any; step(a?: unknown[]): any; enqueue(a: unknown): void };
(window as any).__startBot = (stepsPerTick: number) => {
  const sim = (window as any).__frostline.sim as Sim;
  const bot = new Autoplay(LEVEL_1 as any);
  const log: string[] = [];
  (window as any).__botLog = log;
  const seen = new Set<string>();
  const t = setInterval(() => {
    for (let i = 0; i < stepsPerTick; i++) {
      const s = sim.snapshot();
      if (s.phase === 'won' || s.phase === 'failed') { clearInterval(t); return; }
      const next = sim.step(bot.act(s));
      for (const e of next.events) if (!seen.has(e.type)) { seen.add(e.type); log.push(e.type + '@' + next.tick); }
    }
  }, 50);
  (window as any).__stopBot = () => clearInterval(t);
};
