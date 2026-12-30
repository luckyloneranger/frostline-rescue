// Scripted "player" for Level 4 integration tests. Reads only SimSnapshot + LevelData and sends
// typed GameActions, like the input adapter. Hazard-aware: it never crosses ice with one crossing
// left (or broken ice), and it stops outside an avalanche zone during the warning. A test aid only.
import type { GameAction, LevelData, SimSnapshot, Vec2 } from '../../src/contracts';
import { TrekBot } from './trek-bot';
import { ColdSense, looseSupply, missingCoal, pickUpgrade } from './cold-sense';
import { Around } from './steer';

export type Step =
  | { kind: 'gather'; ids: string[] }
  | { kind: 'rescue'; ids: string[] }
  | { kind: 'build'; padId: string }
  | { kind: 'pickHeater'; id: string }
  | { kind: 'placeHeater'; id: string; at: Vec2 }
  | { kind: 'stoker' }
  | { kind: 'hold' };

export const L4_WIN_PLAN: Step[] = [
  { kind: 'gather', ids: ['wood-shore-west', 'coal-camp'] },
  { kind: 'build', padId: 'pad-furnace-1' },
  { kind: 'rescue', ids: ['survivor-edda'] },
  { kind: 'gather', ids: ['scrap-wreck', 'wood-shore-east', 'wood-south'] },
  { kind: 'build', padId: 'pad-shelter-1' },
  { kind: 'gather', ids: ['coal-south', 'coal-shore'] },
  { kind: 'rescue', ids: ['survivor-nils', 'survivor-oskar'] },
  { kind: 'gather', ids: ['wood-north-east', 'wood-north-west', 'scrap-north'] },
  { kind: 'build', padId: 'pad-furnace-2' },
  { kind: 'pickHeater', id: 'heater-coast' },
  { kind: 'placeHeater', id: 'heater-coast', at: { x: 8.5, y: 4.5 } },
  { kind: 'gather', ids: ['coal-north-east', 'coal-north-cache'] },
  { kind: 'stoker' },
  { kind: 'hold' },
];

/** Plan used after a checkpoint retry: finish the coal run if needed and keep the camp fuelled. */
export const L4_FINALE_PLAN: Step[] = [
  { kind: 'gather', ids: ['coal-north-cache', 'coal-north-east'] },
  { kind: 'stoker' },
  { kind: 'hold' },
];

const WORKING = new Set(['hidden', 'stranded', 'warming', 'separated', 'collapsed']);

export class Level4Autoplay {
  /** When true the player stops stoking/feeding the furnace (used to provoke a failure). */
  sabotage = false;
  /** Ticks spent waiting out an avalanche warning (for tests). */
  avalancheWaitTicks = 0;
  private ending: TrekBot | null = null;
  private i = 0;
  private stepTicks = 0;
  private path: Vec2[] = [];
  private readonly cold = new ColdSense();
  private readonly around = new Around();
  private goalKey = '';
  private hazardKey = '';
  constructor(private readonly level: LevelData, private readonly plan: Step[] = L4_WIN_PLAN) {}

  get done(): boolean {
    return this.i >= this.plan.length;
  }
  get stepIndex(): number {
    return this.i;
  }

  private avoid = new Set<number>();

  private passable(x: number, y: number): boolean {
    return this.level.collision[y]?.[x] === '.' && !this.avoid.has(y * this.level.width + x);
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

  private goto(snap: SimSnapshot, spot: Vec2, reach = 0.35): [GameAction, boolean] {
    this.around.look(snap, this.level);
    const p = snap.player.position;
    const key = `${spot.x},${spot.y}|${this.hazardKey}|${this.around.key}`;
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

  /** Refresh the tiles to avoid from the hazard snapshot; true when an avalanche warning is active. */
  private readHazards(snap: SimSnapshot): { warning: { x: number; y: number; width: number; height: number } | null } {
    const hz = snap.hazards;
    if (!hz) return { warning: null };
    const W = this.level.width;
    const avoid = new Set<number>();
    for (const ice of hz.ice) if (ice.crossingsLeft < 2) avoid.add(Math.floor(ice.position.y) * W + Math.floor(ice.position.x));
    const warn = hz.avalanches.find((a) => a.phase === 'warning');
    const key = [...avoid].sort((a, b) => a - b).join(',') + '|' + hz.avalanches.map((a) => a.phase).join(',');
    if (key !== this.hazardKey) {
      this.hazardKey = key;
      this.avoid = avoid;
    }
    return { warning: warn ? warn.rect : null };
  }

  act(snap: SimSnapshot): GameAction[] {
    if (snap.phase === 'failed' || snap.phase === 'won') return [];
    if (snap.upgrades?.offer) return [{ type: 'CHOOSE_UPGRADE', upgrade: pickUpgrade(snap.upgrades.offer) }];
    if (snap.finale?.active && !this.sabotage) return (this.ending ??= new TrekBot(this.level)).act(snap);
    if (this.cold.needsFire(snap)) return [this.goto(snap, { x: this.level.camp.x, y: this.level.camp.y + 0.8 }, 0.4)[0]];
    const loose = this.sabotage && snap.phase === 'blizzard' ? undefined : looseSupply(snap);
    if (loose) return [this.goto(snap, loose.position, 0.3)[0]];
    const camp = this.level.camp;
    const step = this.plan[this.i];
    if (!step) return [{ type: 'STOP_MOVE' }];
    this.stepTicks += 1;
    if (this.stepTicks > 6000) throw new Error(`bot stuck on step ${this.i} (${JSON.stringify(step)})`);
    const next = (): GameAction[] => {
      this.i += 1; this.stepTicks = 0; this.goalKey = '';
      return [{ type: 'STOP_MOVE' }];
    };
    const furnaceFeed: GameAction[] = this.sabotage ? [] : snap.camp.buildings.furnace > 0 && snap.camp.fuel < 1 && (snap.camp.storage.coal ?? 0) > 0
      ? [{ type: 'CONTEXT_ACTION', targetId: 'pad-furnace-1' }] : [];

    // Avalanche warning: leave the zone if inside, otherwise wait at its edge until it falls.
    const { warning } = this.readHazards(snap);
    if (warning) {
      this.avalancheWaitTicks += 1;
      const p = snap.player.position;
      const inside = p.x >= warning.x && p.x < warning.x + warning.width && p.y >= warning.y && p.y < warning.y + warning.height;
      if (!inside) return [{ type: 'STOP_MOVE' }];
      const exit = { x: p.x, y: warning.y + warning.height + 0.6 };
      return [{ type: 'MOVE', x: (exit.x - p.x) || 0, y: 1 }];
    }

    const toCamp = (): [GameAction, boolean] => this.goto(snap, { x: camp.x, y: camp.y + 0.8 }, 0.4);
    const atCamp = Math.hypot(snap.player.position.x - camp.x, snap.player.position.y - camp.y) <= Math.max(1.4, snap.camp.innerRadius - 0.3);

    switch (step.kind) {
      case 'gather': {
        const open = step.ids.map((id) => snap.resources.find((r) => r.id === id)).filter((r) => r !== undefined && r.remaining > 0);
        const free = snap.player.capacity - snap.player.carried;
        if (open.length > 0 && free > 0) {
          const [a] = this.goto(snap, open[0]!.position, 0.3);
          return [a];
        }
        if (open.length === 0 && snap.player.carried === 0) return next();
        const [a] = toCamp();
        return [a, ...furnaceFeed];
      }
      case 'rescue': {
        const states = step.ids.map((id) => snap.survivors.find((s) => s.id === id)!);
        if (states.every((s) => s.status === 'resting' || s.status === 'worker')) return next();
        const need = states.find((s) => WORKING.has(s.status));
        if (need) {
          const [a] = this.goto(snap, { x: need.position.x, y: need.position.y + 0.6 }, 0.3);
          return [a];
        }
        const [a] = toCamp();
        return [a, ...furnaceFeed];
      }
      case 'build': {
        const pad = snap.camp.pads.find((p) => p.id === step.padId);
        if (!pad || pad.state === 'built') return next();
        const coal = missingCoal(snap, pad.id);
        if (coal) return [this.goto(snap, coal.position, 0.3)[0]];
        if (pad.state === 'locked' || pad.state === 'unaffordable') {
          const [a] = toCamp();
          return [a, ...furnaceFeed];
        }
        const [a] = this.goto(snap, pad.position, 0.3);
        return [a, ...furnaceFeed];
      }
      case 'pickHeater': {
        const h = snap.portableHeaters?.find((x) => x.id === step.id);
        if (!h) throw new Error(`no portable heater ${step.id} in snapshot`);
        if (h.status !== 'available' && h.status !== 'locked') return next();
        const [a] = this.goto(snap, h.position, 0.2);
        return [a, ...furnaceFeed];
      }
      case 'placeHeater': {
        const h = snap.portableHeaters?.find((x) => x.id === step.id);
        if (!h || h.status !== 'carried') return next();
        const [a, arrived] = this.goto(snap, step.at, 0.35);
        return arrived ? [a, { type: 'CONTEXT_ACTION', targetId: step.id }] : [a];
      }
      case 'stoker': {
        const out: GameAction[] = [];
        const w = snap.survivors.find((s) => s.status === 'worker' && s.role !== 'stoker');
        if (!this.sabotage && w && !snap.survivors.some((s) => s.role === 'stoker')) out.push({ type: 'ASSIGN_WORKER', survivorId: w.id, role: 'stoker' });
        out.push(...furnaceFeed);
        const [a] = toCamp();
        out.push(a);
        if (snap.survivors.some((s) => s.role === 'stoker') || this.sabotage) this.i += 1;
        return out;
      }
      case 'hold': {
        const [a] = toCamp();
        return [a, ...(atCamp ? furnaceFeed : [])];
      }
    }
  }
}
