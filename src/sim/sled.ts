// P1 sled mechanic (spec 6 "future level ingredients", P1-6). Owner: product.
// A level may author one sled. The player attaches it by walking onto it once its requirements
// are met. While attached it raises carrying capacity and limits how fast the player can turn.
// Sled state is created only on attach, so runs that never touch the sled (and every level without
// one) keep byte-identical state, checkpoints and hashes. Pure and deterministic: no clock, no RNG.
import type { BalanceConfig, LevelData, SledBalance, SledDef } from '../contracts';
import { bumps, shortSide, type BodyPart, type Solid } from './footprints';
import type { GameState, MutVec2 } from './state';

/** Player centre within this distance of the sled centre attaches it (tiles). */
export const SLED_ATTACH_REACH = 0.75;
/** Distance the attached sled trails behind the player (tiles, render only). */
export const SLED_TRAIL = 0.6;
const TWO_PI = Math.PI * 2;
const EPS = 1e-9;

/** Sled tuning for a level, or null when the level has no sled or the balance lacks sled values. */
export function sledConfig(level: LevelData, balance: BalanceConfig): { def: SledDef; tuning: SledBalance } | null {
  return level.sled && balance.sled ? { def: level.sled, tuning: balance.sled } : null;
}

export function sledAttached(state: GameState): boolean {
  return state.player.sled?.attached === true;
}

/** Extra capacity in force right now (0 without an attached sled). */
export function sledCapacityBonus(state: GameState, balance: BalanceConfig): number {
  return sledAttached(state) && balance.sled ? Math.max(0, Math.floor(balance.sled.capacityBonus)) : 0;
}

/** Movement speed multiplier in force right now (1 without an attached sled). */
export function sledSpeedFactor(state: GameState, balance: BalanceConfig): number {
  if (!sledAttached(state) || !balance.sled) return 1;
  const f = balance.sled.speedFactor;
  return Number.isFinite(f) && f > 0 ? f : 1;
}

function requirementDone(state: GameState, id: string): boolean {
  const pad = state.camp.pads.find((p) => p.id === id);
  if (pad) return pad.built;
  const obj = state.objectives.find((o) => o.id === id);
  return obj ? obj.complete : false;
}

/** Attachable now: the level has a sled, it is not attached, and its requirements are met. */
export function sledAvailable(state: GameState, level: LevelData, balance: BalanceConfig): boolean {
  const cfg = sledConfig(level, balance);
  if (!cfg || sledAttached(state)) return false;
  return (cfg.def.requires ?? []).every((id) => requirementDone(state, id));
}

/**
 * Travel speed while the sled is still swinging round: full speed when the heading matches the
 * intent, easing down to this fraction at 90 degrees or more. Tightens the turning circle so the
 * sled can be steered in corridors and onto pads (a hard U-turn is a slow pivot, not a wide loop).
 */
export const SLED_MIN_TURN_SPEED = 0.25;

export function turnSpeedScale(remainingRad: number): number {
  const c = Math.cos(Math.min(Math.PI, Math.abs(remainingRad)));
  return SLED_MIN_TURN_SPEED + (1 - SLED_MIN_TURN_SPEED) * Math.max(0, c);
}

/** Wrap an angle to (-PI, PI]. */
export function wrapAngle(a: number): number {
  let r = a % TWO_PI;
  if (r <= -Math.PI) r += TWO_PI;
  else if (r > Math.PI) r -= TWO_PI;
  return r;
}

/** Rotate `heading` toward `target` by at most `maxStep` radians (shortest way). */
export function turnToward(heading: number, target: number, maxStep: number): number {
  const diff = wrapAngle(target - heading);
  const step = Math.abs(diff) <= maxStep + EPS ? diff : Math.sign(diff) * maxStep;
  return wrapAngle(heading + step);
}

/**
 * Attach the sled if the player is standing on it. Returns true on the step it attaches, so the
 * caller can emit SledAttached. The heading starts at the player's facing so nothing jumps.
 */
export function tryAttachSled(state: GameState, level: LevelData, balance: BalanceConfig): boolean {
  const p = state.player;
  // Nobody wants to pick up a sled by accident while fighting wolves or searching against the clock.
  if (p.collapsed || state.weather.stage === 'finale' || !sledAvailable(state, level, balance)) return false;
  const def = level.sled as SledDef;
  if (Math.hypot(p.pos.x - def.x, p.pos.y - def.y) > SLED_ATTACH_REACH + EPS) return false;
  const fm = Math.hypot(p.facing.x, p.facing.y);
  const headingRad = fm > EPS ? wrapAngle(Math.atan2(p.facing.y, p.facing.x)) : Math.PI / 2;
  p.sled = { attached: true, headingRad };
  return true;
}

/**
 * While attached, turn the heading toward the movement intent at the sled's turn rate and return
 * the direction the player actually travels this step (magnitude kept from the intent, capped at 1).
 * Returns null when no sled is attached or there is no intent, so normal movement applies.
 */
export function steerSled(state: GameState, balance: BalanceConfig, dt: number, turnRate?: number): MutVec2 | null {
  const sled = state.player.sled;
  if (!sled?.attached || !balance.sled) return null;
  const { x, y } = state.player.intent;
  const mag = Math.hypot(x, y);
  if (mag <= EPS) return null;
  const rate = Math.max(0, turnRate ?? balance.sled.turnRateRadPerSec);
  const target = Math.atan2(y, x);
  sled.headingRad = turnToward(sled.headingRad, target, rate * dt);
  const m = Math.min(1, mag) * turnSpeedScale(wrapAngle(target - sled.headingRad));
  const dir = { x: Math.cos(sled.headingRad), y: Math.sin(sled.headingRad) };
  // The shovel and sprite face the way the sled is actually going.
  state.player.facing = { x: dir.x, y: dir.y };
  return { x: dir.x * m, y: dir.y * m };
}

/** Along the heading: where the middle of the sled is drawn, and how wide it is. */
const TOWED = [-1.15, 0.32] as const;
const RACING = [-1, 0.36] as const;
/** The dogs run this far ahead in the escape. */
const DOGS_AHEAD = 1.6;
const DOGS_WIDE = 0.4;
/** Hardest they swerve in one step (radians). */
const SWERVE = 0.5;

/**
 * The dogs do not run through a hut: with one right ahead they swerve to the side that has less of it in
 * the way. It only bends the heading, so the sled never stops for something the driver is steering round.
 */
export function swerve(state: GameState, solids: readonly Solid[]): void {
  const sled = state.player.sled;
  if (!sled?.attached) return;
  const { x, y } = state.player.pos;
  const c = Math.cos(sled.headingRad);
  const s = Math.sin(sled.headingRad);
  const at = bumps(solids, { x: x + c * DOGS_AHEAD, y: y + s * DOGS_AHEAD }, DOGS_WIDE);
  if (!at) return;
  const side = shortSide(at.solid, x, y, c, s);
  sled.headingRad = wrapAngle(sled.headingRad + side * Math.min(SWERVE, at.depth / DOGS_AHEAD));
}

/** What bumps into buildings: the player, and the sled with them. The first part is the player. */
export function heroBody(state: GameState, radius: number, racing: boolean): BodyPart[] {
  const out: BodyPart[] = [{ x: 0, y: 0, r: radius }];
  const sled = state.player.sled;
  if (!sled?.attached) return out;
  const c = Math.cos(sled.headingRad);
  const s = Math.sin(sled.headingRad);
  const [along, r] = racing ? RACING : TOWED;
  out.push({ x: c * along, y: s * along, r });
  return out;
}

/** Where the sled is drawn: its authored spot, or trailing behind an attached player. */
export function sledPosition(state: GameState, level: LevelData): MutVec2 {
  const sled = state.player.sled;
  const def = level.sled;
  if (sled?.attached) {
    return { x: state.player.pos.x - Math.cos(sled.headingRad) * SLED_TRAIL, y: state.player.pos.y - Math.sin(sled.headingRad) * SLED_TRAIL };
  }
  return { x: def?.x ?? 0, y: def?.y ?? 0 };
}
