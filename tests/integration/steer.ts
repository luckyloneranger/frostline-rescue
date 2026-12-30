// How the scripted players find their way round buildings and tents: they see where those stand, like
// anyone looking at the screen, and aim beside them. Test aid only.
import type { LevelData, SimSnapshot, Vec2 } from '../../src/contracts';
import { clearance, coveredTiles, pushedOut, solidsSeen, type Solid } from '../../src/sim/footprints';

/** Room kept between the middle of the player and a building. */
const ROOM = 0.33;

export class Around {
  private solids: readonly Solid[] = [];
  private covered: ReadonlySet<number> = new Set();
  /** Changes when something is built, so a planned way is planned again. */
  key = '';
  look(snap: SimSnapshot, level: LevelData): void {
    const now = solidsSeen(snap, level);
    if (now === this.solids) return;
    this.solids = now;
    this.covered = coveredTiles(now, level.width);
    this.key = now.map((s) => s.id).join();
  }
  /** Tile that cannot be walked through. */
  blocks(tile: number): boolean {
    return this.covered.has(tile);
  }
  free(p: Vec2): boolean {
    return clearance(this.solids, p) >= ROOM;
  }
  /** Where to stand for `spot`: there, or beside what is built on it, on the side the player comes from. */
  beside(spot: Vec2, from: Vec2 = spot): Vec2 {
    const d = Math.hypot(from.x - spot.x, from.y - spot.y);
    for (let k = 0; k < d; k += 0.05) {
      const p = { x: spot.x + ((from.x - spot.x) * k) / d, y: spot.y + ((from.y - spot.y) * k) / d };
      if (clearance(this.solids, p) >= ROOM) return p;
    }
    return pushedOut(this.solids, spot, ROOM);
  }
}
