// Scripted player for Level 2. Reads only SimSnapshot + LevelData and sends typed GameActions.
// Test aid, not game code. Walkable tiles include bridge tiles once the bridge pad is built.
import type { GameAction, LevelData, SimSnapshot, Vec2, WorkerRole } from '../../src/contracts';
import { TrekBot } from './trek-bot';
import { ColdSense, looseSupply, missingCoal, pickUpgrade } from './cold-sense';
import { Around } from './steer';

export type Step =
  | { kind: 'trip'; ids: string[] }
  | { kind: 'rescue'; id: string }
  | { kind: 'build'; padId: string }
  | { kind: 'assign'; id: string; role: WorkerRole }
  | { kind: 'meals' }
  | { kind: 'hold' };

export const WIN_PLAN: Step[] = [
  { kind: 'trip', ids: ['wood-s-west', 'wood-s-east'] },
  { kind: 'trip', ids: ['coal-near', 'scrap-south'] },
  { kind: 'build', padId: 'pad-furnace-1' },
  { kind: 'rescue', id: 'survivor-ines' },
  { kind: 'trip', ids: ['wood-mid-west'] },
  { kind: 'build', padId: 'pad-workshop-1' },
  { kind: 'trip', ids: ['wood-mid-east', 'wood-s-far'] },
  { kind: 'trip', ids: ['scrap-central', 'wood-central'] }, // short route north through deep snow
  { kind: 'build', padId: 'pad-kitchen-1' },
  { kind: 'build', padId: 'pad-bridge' },
  { kind: 'rescue', id: 'survivor-tomas' },
  { kind: 'trip', ids: ['wood-nw', 'scrap-nw'] },
  { kind: 'trip', ids: ['coal-nw', 'food-s-west', 'food-s-east'] },
  { kind: 'rescue', id: 'survivor-bruno' }, // only reachable across the repaired bridge
  { kind: 'trip', ids: ['scrap-ne', 'wood-ne'] },
  { kind: 'trip', ids: ['food-ne', 'coal-ne'] },
  { kind: 'build', padId: 'pad-workshop-2' },
  { kind: 'assign', id: 'survivor-tomas', role: 'cook' },
  { kind: 'assign', id: 'survivor-ines', role: 'stoker' },
  { kind: 'meals' },
  { kind: 'hold' },
];

export class Level2Bot {
  /** When true the player stops feeding the furnace (used to provoke a failure). */
  sabotage = false;
  private ending: TrekBot | null = null;
  i = 0;
  private visited = 0;
  private waited = 0;
  private path: Vec2[] = [];
  private readonly cold = new ColdSense();
  private readonly around = new Around();
  private goalKey = '';
  private open = new Set<string>();
  constructor(private readonly level: LevelData, private readonly plan: Step[] = WIN_PLAN) {}

  private passable(x: number, y: number): boolean {
    const ch = this.level.collision[y]?.[x];
    return ch === '.' || (ch === 'x' && this.open.has(`${x},${y}`));
  }

  /** Round buildings where there is a way, else past them through whatever lane is left. */
  private bfs(from: Vec2, to: Vec2): Vec2[] {
    return this.search(from, to, true) ?? this.search(from, to, false) ?? [to];
  }

  private search(from: Vec2, to: Vec2, round: boolean): Vec2[] | null {
    const W = this.level.width;
    const sx = Math.floor(from.x), sy = Math.floor(from.y), tx = Math.floor(to.x), ty = Math.floor(to.y);
    const prev = new Map<number, number>([[sy * W + sx, -1]]);
    const q = [sy * W + sx];
    for (let h = 0; h < q.length; h++) {
      const c = q[h]!;
      if (c === ty * W + tx) break;
      const cx = c % W, cy = Math.floor(c / W);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cx + dx, ny = cy + dy;
        if (!this.passable(nx, ny)) continue;
        const n = ny * W + nx;
        if (prev.has(n) || (round && n !== ty * W + tx && this.around.blocks(n))) continue;
        prev.set(n, c);
        q.push(n);
      }
    }
    let c: number | undefined = ty * W + tx;
    if (!prev.has(c)) return null;
    const out: Vec2[] = [];
    while (c !== undefined && c !== -1) {
      out.push(this.around.beside({ x: (c % W) + 0.5, y: Math.floor(c / W) + 0.5 }));
      c = prev.get(c);
    }
    out.reverse();
    out.shift();
    out.push(to);
    return out;
  }

  private goto(snap: SimSnapshot, spot: Vec2, reach = 0.35): [GameAction, boolean] {
    this.around.look(snap, this.level);
    const p = snap.player.position;
    const key = `${spot.x},${spot.y},${this.open.size}|${this.around.key}`;
    if (key !== this.goalKey) {
      this.goalKey = key;
      this.path = this.bfs(p, this.around.beside(spot, p));
    }
    while (this.path.length > 1 && Math.hypot(this.path[0]!.x - p.x, this.path[0]!.y - p.y) < 0.3) this.path.shift();
    const w = this.path[0] ?? spot;
    const d = Math.hypot(w.x - p.x, w.y - p.y);
    if (this.path.length <= 1 && d < reach) return [{ type: 'STOP_MOVE' }, true];
    return [{ type: 'MOVE', x: (w.x - p.x) / d, y: (w.y - p.y) / d }, false];
  }

  act(snap: SimSnapshot): GameAction[] {
    if (snap.phase === 'failed' || snap.phase === 'won') return [];
    if (snap.upgrades?.offer) return [{ type: 'CHOOSE_UPGRADE', upgrade: pickUpgrade(snap.upgrades.offer) }];
    if (snap.finale?.active && !this.sabotage) return (this.ending ??= new TrekBot(this.level)).act(snap);
    if (this.cold.needsFire(snap)) return [this.goto(snap, { x: this.level.camp.x, y: this.level.camp.y + 0.8 }, 0.4)[0]];
    const loose = this.sabotage && snap.phase === 'blizzard' ? undefined : looseSupply(snap);
    if (loose) return [this.goto(snap, loose.position, 0.3)[0]];
    this.open = new Set(
      this.level.pads.flatMap((d) => (snap.camp.pads.find((p) => p.id === d.id)?.state === 'built' ? (d.opensTiles ?? []).map((t) => `${t.x},${t.y}`) : [])),
    );
    const camp = this.level.camp;
    const step = this.plan[this.i];
    if (!step) return [{ type: 'STOP_MOVE' }];
    const next = (): GameAction[] => {
      this.i += 1; this.visited = 0; this.waited = 0; this.goalKey = '';
      return [{ type: 'STOP_MOVE' }];
    };
    const furnaceBuilt = snap.camp.buildings.furnace > 0;
    const feed: GameAction[] = !this.sabotage && furnaceBuilt && (snap.weather.stage !== 'calm' || snap.objectives.some((o) => o.id === 'obj-coal' && o.complete)) &&
      snap.camp.fuel < 1 && (snap.camp.storage.coal ?? 0) > 0
      ? [{ type: 'CONTEXT_ACTION', targetId: 'pad-furnace-1' }] : [];
    const toCamp = (): [GameAction, boolean] => this.goto(snap, { x: camp.x, y: camp.y + 0.8 }, 0.4);
    const atCamp = Math.hypot(snap.player.position.x - camp.x, snap.player.position.y - camp.y) <= Math.max(1.4, snap.camp.innerRadius - 0.3);

    switch (step.kind) {
      case 'trip': {
        const cur = step.ids[this.visited];
        const free = snap.player.capacity - snap.player.carried;
        if (cur !== undefined && free > 0) {
          const r = snap.resources.find((x) => x.id === cur);
          if (!r || r.remaining <= 0) { this.visited += 1; this.goalKey = ''; return []; }
          const [a, arrived] = this.goto(snap, r.position, 0.4);
          if (arrived) { this.waited += 1; if (this.waited > 120) { this.visited += 1; this.waited = 0; this.goalKey = ''; } }
          return [a];
        }
        const [a] = toCamp();
        if (atCamp && snap.player.carried === 0) return next();
        return [a, ...feed];
      }
      case 'rescue': {
        const s = snap.survivors.find((x) => x.id === step.id);
        if (!s) return next();
        if (s.status === 'worker') return next();
        if (s.status === 'following' || s.status === 'resting') {
          const [a] = toCamp();
          return [a, ...feed];
        }
        const [a] = this.goto(snap, { x: s.position.x, y: s.position.y + 0.6 }, 0.3);
        return [a];
      }
      case 'build': {
        const pad = snap.camp.pads.find((p) => p.id === step.padId);
        if (!pad || pad.state === 'built') return next();
        const coal = missingCoal(snap, pad.id);
        if (coal) return [this.goto(snap, coal.position, 0.3)[0]];
        const [a] = this.goto(snap, pad.position, 0.3);
        return [a, ...feed];
      }
      case 'assign': {
        const s = snap.survivors.find((x) => x.id === step.id);
        const [a] = toCamp();
        if (s?.status === 'worker') {
          if (s.role === step.role) return next();
          return [{ type: 'ASSIGN_WORKER', survivorId: s.id, role: step.role }, a, ...feed];
        }
        return [a, ...feed];
      }
      case 'meals': {
        const [a] = toCamp();
        if (snap.camp.meals >= 5) return next();
        return [a, ...feed];
      }
      case 'hold': {
        const [a] = toCamp();
        return [a, ...feed];
      }
    }
  }
}
