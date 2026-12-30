// How the scripted players handle the endings that are not the storm. Test aid only.
import type { LevelData, SimSnapshot, Vec2 } from '../../src/contracts';
import type { Around } from './steer';

const WAITING = new Set(['hidden', 'stranded', 'warming', 'separated', 'collapsed']);
const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

const TOW_RING = 2;

/** Runs a ring round the nearest wolf, winded ones first, which closes the rope round it. */
export class Lasso {
  private way: Vec2[] = [];
  private prey = '';
  next(snap: SimSnapshot, level: LevelData, around: Around): Vec2 | null {
    const p = snap.player.position;
    const c = snap.camp.position;
    const inner = Math.max(snap.camp.innerRadius, 1.5);
    const wolves = (snap.wolves ?? []).filter((w) => w.mode !== 'caught' && dist(w.position, c) < inner + 5);
    const now = wolves.find((w) => w.id === this.prey);
    // Give up on one that ran off, or go for one that has just become easy.
    const easy = wolves.filter((w) => w.mode === 'dizzy').sort((a, b) => dist(a.position, p) - dist(b.position, p))[0];
    if (!now || (easy && now.mode !== 'dizzy')) this.way = [];
    while (this.way.length > 0 && dist(this.way[0]!, p) < 0.45) this.way.shift();
    if (this.way.length > 0) return this.way[0]!;
    const w = easy ?? wolves.sort((a, b) => dist(a.position, p) - dist(b.position, p))[0];
    if (!w) return null;
    this.prey = w.id;
    const start = Math.atan2(p.y - w.position.y, p.x - w.position.x);
    const round = (r: number): Vec2[] => Array.from({ length: 10 }, (_, i) => ({ x: w.position.x + Math.cos(start + i * 0.8) * r, y: w.position.y + Math.sin(start + i * 0.8) * r }));
    // A sled in tow cannot turn that tightly.
    this.way = round(snap.sled?.attached ? TOW_RING : 1.4).filter((q) => level.collision[Math.floor(q.y)]?.[Math.floor(q.x)] === '.' && around.free(q));
    return this.way[0] ?? null;
  }
}

/** Rescue: who to run to next, or null to lead the others home. */
export function lostPerson(snap: SimSnapshot): SimSnapshot['survivors'][number] | null {
  const party = snap.survivors.filter((s) => s.id.startsWith('finale-'));
  const out = party.filter((s) => WAITING.has(s.status));
  const following = party.filter((s) => s.status === 'following').length;
  if (out.length === 0 || following >= 3) return null;
  if (snap.finale?.kind === 'sled') return out.sort((a, b) => b.position.y - a.position.y)[0]!;
  return out.sort((a, b) => dist(a.position, snap.player.position) - dist(b.position, snap.player.position))[0]!;
}
