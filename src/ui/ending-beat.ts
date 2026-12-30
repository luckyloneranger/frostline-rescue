// The moment between the end of a run and its card: the world celebrates (or slumps) uncovered, then the
// card arrives and shows its parts in order. Pure timing, no DOM; the HUD supplies the clock.
export const WIN_BEAT_MS = 2200;
export const LOSE_BEAT_MS = 800;
/** Upgrade cards let what earned them (a caught wolf, a new building) play out first. */
export const OFFER_BEAT_MS = 700;
/** The player is still steering when the run ends, so presses in this first moment do not skip. */
export const SKIP_GUARD_MS = 350;
/** How long the finished beat waits for the save, so the card never changes after it is shown. */
export const READY_WAIT_MS = 1000;

/** When each part of the win card starts, counted from the card's arrival. */
export const STAR_FIRST_MS = 200;
export const STAR_STEP_MS = 160;
const ROWS_MS = 360;
const BUTTONS_MS = 180;

export interface RevealPlan {
  readonly rowsAt: number;
  readonly rowsMs: number;
  readonly buttonsAt: number;
  readonly doneAt: number;
}

export function revealPlan(stars: number): RevealPlan {
  const rowsAt = STAR_FIRST_MS + stars * STAR_STEP_MS;
  const buttonsAt = rowsAt + ROWS_MS - 60;
  return { rowsAt, rowsMs: ROWS_MS, buttonsAt, doneAt: buttonsAt + BUTTONS_MS };
}

/** A summary value on its way up from zero: the leading count, the clock or the percentage. `k` is 0..1. */
export function countUp(value: string, k: number): string {
  if (k >= 1) return value;
  const at = (n: string): string => String(Math.floor(Number(n) * Math.max(0, k)));
  const clock = /^(\d+):(\d\d)$/.exec(value);
  if (clock) {
    const s = Number(at(String(Number(clock[1]) * 60 + Number(clock[2]))));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
  if (/^\d+(?!\d*%)/.test(value)) return value.replace(/^\d+/, at);
  return value.replace(/\d+(?=\s?%)/, at);
}

export type EndKind = 'won' | 'failure';

export interface BeatOptions {
  /** Reduced motion: no beat, the card comes at once. */
  readonly calm: boolean;
  /** The card's buttons are known. */
  readonly ready: boolean;
}

export class EndingBeat {
  private kind: EndKind | null = null;
  private since = 0;
  /** True once play was seen: a run that is already over when it is opened shows its card at once. */
  private live = false;
  private over = true;

  /** Call every frame with how the run has ended, if it has. True while the card must wait. */
  update(end: EndKind | null, now: number, o: BeatOptions): boolean {
    if (end === null) {
      this.live = true;
      this.kind = null;
      this.over = true;
      return false;
    }
    if (end !== this.kind) {
      this.kind = end;
      this.since = now;
      this.over = !this.live;
      this.live = false;
    }
    if (this.over) return false;
    const past = now - this.since - (o.calm ? 0 : end === 'won' ? WIN_BEAT_MS : LOSE_BEAT_MS);
    if (past >= 0 && (o.ready || end === 'failure' || past >= READY_WAIT_MS)) this.over = true;
    return !this.over;
  }

  get holding(): boolean {
    return !this.over;
  }

  /** A press: the beat counts as played out. False when it came too early to be meant. */
  skip(now: number): boolean {
    if (this.over || now - this.since < SKIP_GUARD_MS) return false;
    this.since = Math.min(this.since, now - WIN_BEAT_MS);
    return true;
  }
}
