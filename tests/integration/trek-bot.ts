// A scripted player that can play any level from its goals alone: it reads the snapshot and the level's
// objectives, and decides what to fetch, whom to rescue and when to go back to a fire. Test aid only.
import type { GameAction, LevelData, ResourceBag, ResourceType, SimSnapshot, Vec2 } from '../../src/contracts';
import { Lasso, lostPerson } from './finale-moves';
import { looseSupply, pickUpgrade } from './cold-sense';
import { Around } from './steer';

const WAITING = new Set(['hidden', 'stranded', 'warming', 'separated', 'collapsed']);
const HOME = new Set(['resting', 'worker']);
const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

export class TrekBot {
  /** Stops feeding the fire (used to provoke a failure). */
  sabotage = false;
  /** Every `restEvery` ticks stand still for `restFor`: a slower, more human pace. */
  restEvery = 0;
  restFor = 0;
  private tick = 0;
  private readonly lasso = new Lasso();
  private readonly around = new Around();
  private warming = false;
  private path: Vec2[] = [];
  private pathKey = '';
  private avoid = new Set<number>();
  private avoidKey = '';
  constructor(private readonly level: LevelData) {}

  private open(snap: SimSnapshot, x: number, y: number): boolean {
    const c = this.level.collision[y]?.[x];
    if (c === 'x') return this.level.pads.some((p) => p.opensTiles && snap.camp.pads.some((q) => q.id === p.id && q.state === 'built'));
    return c === '.' && !this.avoid.has(y * this.level.width + x);
  }

  /** Walking distance in tiles and the route, or null when there is no way on foot. */
  private route(snap: SimSnapshot, from: Vec2, to: Vec2): Vec2[] | null {
    // Round buildings where there is a way, else past them through whatever lane is left.
    this.around.look(snap, this.level);
    const at = this.around.beside(to, from);
    return this.search(snap, from, at, true) ?? this.search(snap, from, at, false);
  }

  private search(snap: SimSnapshot, from: Vec2, to: Vec2, round: boolean): Vec2[] | null {
    const W = this.level.width;
    const goal = Math.floor(to.y) * W + Math.floor(to.x);
    const q = [Math.floor(from.y) * W + Math.floor(from.x)];
    const prev = new Map<number, number>([[q[0]!, -1]]);
    for (let h = 0; h < q.length && !prev.has(goal); h++) {
      const c = q[h]!;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = (c % W) + dx;
        const ny = Math.floor(c / W) + dy;
        const n = ny * W + nx;
        if (prev.has(n) || !this.open(snap, nx, ny) || (round && n !== goal && this.around.blocks(n))) continue;
        prev.set(n, c);
        q.push(n);
      }
    }
    if (!prev.has(goal)) return null;
    const out: Vec2[] = [];
    for (let c = goal; c !== -1; c = prev.get(c)!) out.push(this.around.beside({ x: (c % W) + 0.5, y: Math.floor(c / W) + 0.5 }));
    out.reverse();
    out.shift();
    out.push(to);
    return out;
  }

  private goto(snap: SimSnapshot, spot: Vec2, reach = 0.3): GameAction {
    this.around.look(snap, this.level);
    const p = snap.player.position;
    const key = `${spot.x},${spot.y}|${this.avoidKey}|${snap.camp.pads.filter((q) => q.state === 'built').length}|${this.around.key}`;
    if (key !== this.pathKey || this.path.length === 0) {
      this.pathKey = key;
      this.path = this.route(snap, p, spot) ?? [spot];
    }
    while (this.path.length > 1 && dist(this.path[0]!, p) < (snap.finale?.front != null ? 0.8 : 0.3)) this.path.shift();
    const w = this.path[0]!;
    const d = dist(w, p);
    if (this.path.length === 1 && d < reach) return { type: 'STOP_MOVE' };
    return { type: 'MOVE', x: (w.x - p.x) / d, y: (w.y - p.y) / d };
  }

  private nearest<T extends { readonly position: Vec2 }>(snap: SimSnapshot, items: readonly T[], from = snap.player.position): T | undefined {
    let best: T | undefined;
    let len = Infinity;
    for (const it of items) {
      const r = this.route(snap, from, it.position);
      if (r && r.length < len) { best = it; len = r.length; }
    }
    return best;
  }

  private fires(snap: SimSnapshot): Vec2[] {
    return [
      { x: snap.camp.position.x, y: snap.camp.position.y + 0.8 },
      ...(snap.heaters ?? []).filter((h) => h.lit).map((h) => ({ x: h.position.x, y: h.position.y + 0.8 })),
      ...(snap.portableHeaters ?? []).filter((h) => h.status === 'placed' && h.remainingSec > 8).map((h) => h.position),
    ];
  }

  act(snap: SimSnapshot): GameAction[] {
    if (snap.phase === 'failed' || snap.phase === 'won') return [];
    if (snap.upgrades?.offer) return [{ type: 'CHOOSE_UPGRADE', upgrade: pickUpgrade(snap.upgrades.offer) }];
    this.tick += 1;
    // Nobody stands around that long once the ending is on.
    if (this.restEvery > 0 && this.tick % this.restEvery < this.restFor * (snap.finale?.active ? 0.3 : 1)) return [{ type: 'STOP_MOVE' }];
    const p = snap.player.position;
    const ice = (snap.hazards?.ice ?? []).filter((i) => i.crossingsLeft < 2);
    this.around.look(snap, this.level);
    this.avoidKey = ice.map((i) => i.id).join();
    this.avoid = new Set(ice.map((i) => Math.floor(i.position.y) * this.level.width + Math.floor(i.position.x)));

    // Orders that need no walking: feed the fire at camp, give people jobs.
    const out: GameAction[] = [];
    const furnace = this.level.pads.find((q) => q.building === 'furnace')!.id;
    const has = snap.camp.storage;
    if (!this.sabotage) {
      if (snap.camp.buildings.furnace > 0 && snap.camp.fuel < 1 && (has.coal ?? 0) > 0) out.push({ type: 'CONTEXT_ACTION', targetId: furnace });
      const free = snap.survivors.find((s) => s.status === 'worker' && s.role === null) ?? snap.survivors.find((s) => s.status === 'worker' && s.role !== 'cook' && s.role !== 'stoker');
      const needCook = snap.camp.buildings.kitchen > 0 && !snap.survivors.some((s) => s.role === 'cook');
      const stokeNow = snap.weather.stage !== 'calm' || snap.camp.buildings.furnace >= 2;
      if (free && needCook) out.push({ type: 'ASSIGN_WORKER', survivorId: free.id, role: 'cook' });
      else if (free && stokeNow && !snap.survivors.some((s) => s.role === 'stoker')) out.push({ type: 'ASSIGN_WORKER', survivorId: free.id, role: 'stoker' });
    }

    // Stay out of a slope that is about to let go.
    const warn = snap.hazards?.avalanches.find((a) => a.phase === 'warning')?.rect;
    if (warn) {
      const near = (m: number): boolean => p.x >= warn.x - m && p.x < warn.x + warn.width + m && p.y >= warn.y - m && p.y < warn.y + warn.height + m;
      if (near(0)) {
        const up = p.y - warn.y < warn.y + warn.height - p.y && this.level.collision[warn.y - 1]?.[Math.floor(p.x)] === '.';
        return [{ type: 'MOVE', x: 0, y: up ? -1 : 1 }];
      }
      if (near(1)) return [{ type: 'STOP_MOVE' }];
    }

    // Warmth: turn back while there is still enough for the walk.
    const fires = this.fires(snap);
    const fire = this.nearest(snap, fires.map((position) => ({ position })))?.position ?? fires[0]!;
    const way = this.route(snap, p, fire)?.length ?? 1;
    const loss = 2.5 * (this.level.exposure ?? 0);
    if (snap.cold?.losing && snap.player.condition < 10 + (way * loss) / 2.6) this.warming = true;
    else if (snap.player.condition >= 92) this.warming = false;
    if (this.warming) return [...out, this.goto(snap, fire, 0.4)];
    if (snap.finale?.waiting) return [...out, this.goto(snap, fires[0]!)];
    if (snap.finale?.active && snap.finale.kind === 'wolves') return [...out, this.goto(snap, this.lasso.next(snap, this.level, this.around) ?? fires[0]!)];

    const target = this.aim(snap);
    const home = { x: snap.camp.position.x, y: snap.camp.position.y + 0.8 };
    // Portable heaters: plant one on the way to anything far from every fire.
    const held = snap.portableHeaters?.find((h) => h.status === 'carried');
    const far = target && Math.min(...fires.map((f) => dist(f, target)));
    if (held && fires.every((f) => dist(f, p) > 8)) out.push({ type: 'CONTEXT_ACTION', targetId: held.id });
    if (!held && far && far > 11 && dist(p, home) < 6 && snap.weather.stage === 'calm') {
      const h = snap.portableHeaters?.find((q) => q.status === 'available');
      if (h) return [...out, this.goto(snap, h.position, 0.2)];
    }
    return [...out, this.goto(snap, target ?? home)];
  }

  /** Where to go next, or null for the camp. */
  private aim(snap: SimSnapshot): Vec2 | null {
    const pl = snap.player;
    const free = pl.capacity - pl.carried;
    if (this.sabotage && snap.weather.stage !== 'calm') return null;
    const loose = looseSupply(snap);
    if (loose && this.route(snap, pl.position, loose.position)) return loose.position;
    if (snap.finale?.active) return lostPerson(snap)?.position ?? snap.finale.exit;
    if (snap.weather.stage === 'blizzard') return null;
    const goal = this.level.objectives.find((o) => o.type !== 'survive-blizzard' && !snap.objectives.some((s) => s.id === o.id && s.complete));
    if (!goal) return null;
    const have = (r: ResourceType): number => (snap.camp.storage[r] ?? 0) + (pl.inventory[r] ?? 0);
    const fetch = (want: ResourceBag): Vec2 | null | undefined => {
      const short = (Object.entries(want) as [ResourceType, number][]).filter(([r, n]) => have(r) < n).map(([r]) => r);
      if (short.length === 0) return undefined;
      if (free <= 0) return null;
      const pile = this.nearest(snap, snap.resources.filter((r) => r.remaining > 0 && short.includes(r.resource)));
      return pile?.position ?? null;
    };
    switch (goal.type) {
      case 'rescue': {
        const following = snap.survivors.filter((s) => s.status === 'following').length;
        const home = snap.survivors.filter((s) => HOME.has(s.status)).length;
        if (following > 0 && (home + following >= goal.count || following >= 3)) return null;
        const signalled = (id: string): boolean => {
          const e = this.level.entities.find((q) => q.id === id);
          return e?.kind !== 'survivor' || !e.signalAfter || snap.objectives.some((o) => o.id === e.signalAfter && o.complete);
        };
        const who = this.nearest(snap, snap.survivors.filter((s) => WAITING.has(s.status) && signalled(s.id)));
        return who ? { x: who.position.x, y: who.position.y } : null;
      }
      case 'storage':
        return fetch({ [goal.resource]: goal.amount }) ?? null;
      case 'meals':
        return fetch({ food: Math.max(0, goal.count - snap.camp.meals) }) ?? null;
      case 'building': {
        const pad = snap.camp.pads.find((q) => q.building === goal.building && q.level === goal.level)!;
        const pile = fetch(pad.cost);
        if (pile !== undefined) return pile;
        // Everything is carried or stored: drop it off first if the store alone is not enough.
        const stored = (Object.entries(pad.cost) as [ResourceType, number][]).every(([r, n]) => (snap.camp.storage[r] ?? 0) >= n);
        return stored ? pad.position : null;
      }
      default:
        return null;
    }
  }
}
