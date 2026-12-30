// Scripted "player" used by integration tests. It reads only SimSnapshot + LevelData and sends typed
// GameActions, exactly like the input adapter. It is a test aid, not game code.
import type { GameAction, LevelData, SimSnapshot, Vec2 } from '../../src/contracts';
import { ColdSense, looseSupply, pickUpgrade } from './cold-sense';
import { Around } from './steer';

type Step =
  | { kind: 'trip'; ids: string[] }
  | { kind: 'rescue' }
  | { kind: 'build'; padId: string }
  | { kind: 'stoker' }
  | { kind: 'hold' };

export const FINALE_PLAN: Step[] = [{ kind: 'stoker' }, { kind: 'hold' }];

export const WIN_PLAN: Step[] = [
  { kind: 'trip', ids: ['wood-near-west', 'wood-near-east'] },
  { kind: 'trip', ids: ['coal-near'] },
  { kind: 'rescue' },
  { kind: 'trip', ids: ['coal-cache', 'scrap-wreck'] },
  { kind: 'trip', ids: ['wood-mid-east'] },
  { kind: 'build', padId: 'pad-workshop-1' },
  { kind: 'trip', ids: ['wood-mid-west'] },
  { kind: 'trip', ids: ['wood-far'] },
  { kind: 'build', padId: 'pad-shelter-1' },
  { kind: 'stoker' },
  { kind: 'hold' },
];

export class Autoplay {
  /** When true the player stops stoking/feeding the furnace (used to provoke a failure). */
  sabotage = false;
  private i = 0;
  private visited = 0;
  private waited = 0;
  private path: Vec2[] = [];
  private readonly cold = new ColdSense();
  private readonly around = new Around();
  private goalKey = '';
  constructor(private readonly level: LevelData, private readonly plan: Step[] = WIN_PLAN) {}

  get done(): boolean {
    return this.i >= this.plan.length;
  }

  private passable(x: number, y: number): boolean {
    return this.level.collision[y]?.[x] === '.';
  }

  /** Round buildings where there is a way, else past them through whatever lane is left. */
  private bfs(from: Vec2, to: Vec2): Vec2[] {
    return this.search(from, to, true) ?? this.search(from, to, false) ?? [to];
  }

  private search(from: Vec2, to: Vec2, round: boolean): Vec2[] | null {
    const W = this.level.width;
    const sx = Math.floor(from.x), sy = Math.floor(from.y), tx = Math.floor(to.x), ty = Math.floor(to.y);
    const prev = new Map<number, number>();
    const q = [sy * W + sx];
    prev.set(q[0]!, -1);
    for (let h = 0; h < q.length; h++) {
      const c = q[h]!;
      if (c === ty * W + tx) break;
      const cx = c % W, cy = Math.floor(c / W);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = cx + dx, ny = cy + dy;
        if (!this.passable(nx, ny)) continue;
        // keep a 1-tile margin from blocked cells where possible is not needed: collision radius is 0.3
        const n = ny * W + nx;
        if (prev.has(n) || (round && n !== ty * W + tx && this.around.blocks(n))) continue;
        prev.set(n, c);
        q.push(n);
      }
    }
    const out: Vec2[] = [];
    let c: number | undefined = ty * W + tx;
    if (!prev.has(c)) return null;
    while (c !== undefined && c !== -1) {
      out.push(this.around.beside({ x: (c % W) + 0.5, y: Math.floor(c / W) + 0.5 }));
      c = prev.get(c);
    }
    out.reverse();
    out.shift();
    out.push(to);
    return out;
  }

  /** Move toward target; returns [action, arrived]. */
  private goto(snap: SimSnapshot, spot: Vec2, reach = 0.35): [GameAction, boolean] {
    this.around.look(snap, this.level);
    const p = snap.player.position;
    const key = `${spot.x},${spot.y}|${this.around.key}`;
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
    if (this.cold.needsFire(snap)) return [this.goto(snap, { x: this.level.camp.x, y: this.level.camp.y + 0.8 }, 0.4)[0]];
    const loose = this.sabotage && snap.phase === 'blizzard' ? undefined : looseSupply(snap);
    if (loose) return [this.goto(snap, loose.position, 0.3)[0]];
    const camp = this.level.camp;
    const inner = snap.camp.innerRadius;
    const step = this.plan[this.i];
    if (!step) return [{ type: 'STOP_MOVE' }];
    const next = (): GameAction[] => {
      this.i += 1; this.visited = 0; this.waited = 0; this.goalKey = '';
      return [{ type: 'STOP_MOVE' }];
    };
    const furnaceFeed: GameAction[] = this.sabotage ? [] : snap.camp.buildings.furnace > 0 && (snap.weather.stage !== 'calm' || snap.objectives.some((o) => o.id === 'obj-coal' && o.complete)) && snap.camp.fuel < 1 && (snap.camp.storage.coal ?? 0) > 0
      ? [{ type: 'CONTEXT_ACTION', targetId: 'pad-furnace-1' }] : [];
    const toCamp = (): [GameAction, boolean] => this.goto(snap, { x: camp.x, y: camp.y + 0.8 }, 0.4);
    const atCamp = Math.hypot(snap.player.position.x - camp.x, snap.player.position.y - camp.y) <= Math.max(1.4, inner - 0.3);

    switch (step.kind) {
      case 'trip': {
        const ids = step.ids;
        const cur = ids[this.visited];
        const free = snap.player.capacity - snap.player.carried;
        if (cur !== undefined && free > 0) {
          const r = snap.resources.find((x) => x.id === cur);
          if (!r || r.remaining <= 0) { this.visited += 1; this.goalKey = ''; return []; }
          const [a, arrived] = this.goto(snap, r.position, 0.4);
          if (arrived) { this.waited += 1; if (this.waited > 40) { this.visited += 1; this.waited = 0; this.goalKey = ''; } }
          return [a];
        }
        const [a] = toCamp();
        if (atCamp && snap.player.carried === 0) return next();
        return [a, ...furnaceFeed];
      }
      case 'rescue': {
        // Build furnace must have completed first (camp trips deposit). Wait at camp until the survivor is revealed.
        const s = snap.survivors[0];
        if (!s) return next();
        if (snap.camp.buildings.furnace < 1) {
          const [a] = toCamp();
          // Stand on the furnace pad to confirm the build once affordable.
          return [a, ...furnaceFeed];
        }
        if (s.status === 'worker') return next();
        if (s.status === 'hidden' || s.status === 'stranded' || s.status === 'warming') {
          const [a] = this.goto(snap, { x: s.position.x, y: s.position.y + 0.6 }, 0.3);
          return [a];
        }
        const [a] = toCamp();
        return [a, ...furnaceFeed];
      }
      case 'build': {
        const pad = snap.camp.pads.find((p) => p.id === step.padId);
        if (!pad || pad.state === 'built') return next();
        const [a] = this.goto(snap, pad.position, 0.3);
        return [a, ...furnaceFeed];
      }
      case 'stoker': {
        const s = snap.survivors[0];
        const out: GameAction[] = [];
        if (!this.sabotage && s && s.status === 'worker' && s.role !== 'stoker') out.push({ type: 'ASSIGN_WORKER', survivorId: s.id, role: 'stoker' });
        out.push(...furnaceFeed);
        const [a] = toCamp();
        out.push(a);
        if (s?.role === 'stoker') { this.i += 1; }
        return out;
      }
      case 'hold': {
        const [a] = toCamp();
        return [a, ...furnaceFeed];
      }
    }
  }
}
