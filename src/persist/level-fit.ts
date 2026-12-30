// Does a saved run still belong to the level as it is now? A save holds snow, people and supplies for
// one particular map, so resuming it on a redrawn map would strand them in rocks or lose them.
import type { Checkpoint, LevelData } from '../contracts';
import { deserializeState, hashString } from '../sim/serialization';
import type { RunData } from './schema';

/** Changes when anything a save depends on is moved, added or removed. Tuning and texts do not count. */
export function levelMapId(level: LevelData): string {
  const { width, height, collision, camp, rope, entities, pads, objectives, heaters, sled, portableHeaters, fragileIce, avalancheZones, wolves } = level;
  return hashString(JSON.stringify([width, height, collision, camp, rope, entities, pads, objectives.map(({ labelKey: _, ...o }) => o), heaters, sled, portableHeaters, fragileIce, avalancheZones, wolves]));
}

const sameIds = (a: readonly { readonly id: string }[], b: readonly { readonly id: string }[]): boolean =>
  a.length === b.length && a.every((x) => b.some((y) => y.id === x.id));

/** For saves made before maps were stamped: everything in them must exist in the level, on open ground. */
function looksRight(cp: Checkpoint, level: LevelData): boolean {
  try {
    const s = deserializeState(cp.data);
    if (s.snow.length !== level.width * level.height) return false;
    const survivors = level.entities.filter((e) => e.kind === 'survivor');
    const supplies = level.entities.filter((e) => e.kind === 'resource');
    if (!sameIds(s.survivors, survivors) || !sameIds(s.camp.pads, level.pads) || !sameIds(s.objectives, level.objectives) || !sameIds(s.wolves ?? [], level.wolves ?? [])) return false;
    if (!supplies.every((e) => s.resources.some((r) => r.id === e.id && r.pos.x === e.x && r.pos.y === e.y))) return false;
    const open = (p: { readonly x: number; readonly y: number }): boolean => {
      const c = level.collision[Math.floor(p.y)]?.[Math.floor(p.x)];
      return c === '.' || (c === 'x' && (s.openedTiles ?? []).includes(Math.floor(p.y) * level.width + Math.floor(p.x)));
    };
    return open(s.player.pos) && s.survivors.every((q) => open(q.pos));
  } catch {
    return false;
  }
}

export function runFitsLevel(run: RunData, level: LevelData): boolean {
  if (run.levelId !== level.id) return false;
  if (run.map !== undefined) return run.map === levelMapId(level);
  return looksRight(run.current, level) && (run.retry === null || looksRight(run.retry, level));
}
