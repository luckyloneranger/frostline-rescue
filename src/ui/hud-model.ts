// OWNER: hud-ui-leveldata
// Pure, deterministic HUD view model (spec 5.5, 5.11, 5.12, 7.2, 7.4, 7.5; docs/visual-direction.md).
// Reads ONLY SimSnapshot (+ optional LevelData for optional-cache counting). No DOM, no time.
import {
  RESOURCE_TYPES,
  type FailureReason,
  type FinaleKind,
  type GameAction,
  type LevelData,
  type ResourceType,
  type SimSnapshot,
  type UpgradeId,
} from '../contracts';
import { pt } from '../content/product-strings';
import type { LevelSummaryStats } from '../persist';
import { START_BLIZZARD_TARGET } from '../sim';
import { failureText, failureTitle, resourceLabel, t } from './strings';
import { highlightText, summaryRows, summaryStats, type SummaryRow } from './summary';

export type CapacityState = 'normal' | 'prominent' | 'full';
export type FuelWarning = 'ok' | 'low' | 'very-low' | 'critical' | 'out';
export type ConditionTrend = 'declining' | 'recovering' | 'steady';

export interface ObjectiveView {
  readonly id: string;
  readonly title: string;
  /** "1/3" style text, or null for single-step objectives. */
  readonly progressText: string | null;
  /** 0..1 */
  readonly ratio: number;
}

export interface ForecastView {
  readonly mode: 'forecast' | 'blizzard';
  readonly label: string;
  readonly seconds: number;
  /** e.g. "Blizzard in 0:20" / "Blizzard 0:30". */
  readonly text: string;
}

export interface CounterView {
  readonly resource: ResourceType;
  readonly label: string;
  readonly amount: number;
}

export interface FuelView {
  readonly ratio: number;
  readonly percent: number;
  readonly warning: FuelWarning;
  readonly text: string;
}

export interface CapacityView {
  readonly carried: number;
  readonly capacity: number;
  readonly ratio: number;
  readonly state: CapacityState;
  /** "6/8", plus " Full" at capacity so state is not colour-only. */
  readonly text: string;
  readonly breakdown: readonly CounterView[];
}

export interface ConditionView {
  readonly value: number;
  readonly trend: ConditionTrend;
  readonly low: boolean;
  /** Additive (levels with the constant cold): 0..1 for the warmth bar, which then always shows. */
  readonly ratio?: number;
}

export interface ButtonView {
  readonly id: string;
  readonly label: string;
  readonly enabled: boolean;
  readonly action: GameAction;
}

export interface UpgradeCardView {
  readonly id: UpgradeId;
  readonly title: string;
  readonly note: string;
}

export type OverlayView =
  | { readonly kind: 'upgrade'; readonly title: string; readonly cards: readonly UpgradeCardView[]; readonly buttons: readonly ButtonView[] }
  | { readonly kind: 'failure'; readonly title: string; readonly reason: FailureReason; readonly cause: string; readonly hint: string; readonly buttons: readonly ButtonView[] }
  | {
      readonly kind: 'won';
      readonly title: string;
      /** P0 stat list (kept for compatibility): rescued, time, caches, end fuel %. */
      readonly stats: readonly { readonly label: string; readonly value: string }[];
      readonly highlight: string;
      readonly buttons: readonly ButtonView[];
      /** P1: the run's persisted summary and the rows the completion screen shows. */
      readonly summary: LevelSummaryStats;
      readonly rows: readonly SummaryRow[];
      /** Additive (star goals): the level's time goal in seconds; absent on levels without stars. */
      readonly parSec?: number;
      /** Additive (finales): how the level ended, when not in the storm. */
      readonly finale?: FinaleKind;
    }
  | { readonly kind: 'paused'; readonly title: string; readonly buttons: readonly ButtonView[] };

/** P1 sled chip: a hint when an available sled is near, or the capacity bonus while attached. */
export interface SledView {
  readonly state: 'nearby' | 'attached';
  readonly text: string;
}

/** P2 portable heater chip (FR-16): pickup hint, carried prompt, or time left once placed. Text, never colour alone. */
export interface PortableHeaterView {
  readonly state: 'nearby' | 'carried' | 'placed';
  readonly text: string;
}

/** P2 hazard chip (FR-17): icon, text and a data-state, never colour alone. */
export interface HazardView {
  readonly state: 'avalanche' | 'ice-cracked' | 'ice-critical';
  readonly text: string;
}

/** Show the sled hint when an available sled is within this many tiles. */
export const SLED_HINT_RADIUS = 4;

export interface HudModel {
  readonly objective: ObjectiveView | null;
  readonly forecast: ForecastView | null;
  readonly counters: readonly CounterView[];
  readonly fuel: FuelView | null;
  readonly capacity: CapacityView;
  readonly condition: ConditionView | null;
  readonly contextAction: ButtonView | null;
  readonly overlay: OverlayView | null;
  readonly showPause: boolean;
  /** P1: sled chip, or null for levels without a sled and while no hint applies. */
  readonly sled: SledView | null;
  /** P2: portable heater chip, or null for levels without portable heaters and while no hint applies. */
  readonly heater: PortableHeaterView | null;
  /** P2: hazard warning chip, or null for levels without hazards and while nothing needs attention. */
  readonly hazard: HazardView | null;
  /** One-line accessible announcements for events in this snapshot (aria-live). */
  readonly announcements: readonly string[];
}

/** Cross-snapshot memory the model needs (previous condition, collapse history). */
export interface HudHistory {
  readonly prevCondition: number | null;
  readonly collapses: number;
}

export const EMPTY_HISTORY: HudHistory = { prevCondition: null, collapses: 0 };

export const CAPACITY_PROMINENT_RATIO = 0.75; // spec 5.5
export const DEFAULT_FUEL_THRESHOLDS: readonly number[] = [0.3, 0.15, 0.05]; // spec 5.11
const LOW_CONDITION_RATIO = 0.3;

export function formatClock(totalSec: number): string {
  const s = Math.max(0, Math.ceil(totalSec - 1e-9));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

function bagAmount(bag: Partial<Record<ResourceType, number>>, r: ResourceType): number {
  const v = bag[r] ?? 0;
  return Number.isFinite(v) ? v : 0;
}

export function objectiveView(snap: SimSnapshot): ObjectiveView | null {
  const active = snap.objectives.find((o) => o.available && !o.complete);
  if (!active) return null;
  const target = Math.max(0, active.target);
  const progress = Math.min(Math.max(0, active.progress), target);
  return {
    id: active.id,
    title: t(active.labelKey),
    progressText: target > 1 ? `${Math.floor(progress)}/${target}` : null,
    ratio: target > 0 ? progress / target : 0,
  };
}

/** Countdown to an ending other than the storm, then what is left of it. */
function finaleForecast(snap: SimSnapshot): ForecastView | null {
  const f = snap.finale;
  if (!f) return null;
  const count = snap.weather.countdownSec;
  if (snap.weather.stage === 'forecast' && count !== null) {
    const label = pt(f.waiting ? 'finale.sled.wait' : `finale.${f.kind}.in`);
    return { mode: 'forecast', label, seconds: count, text: f.waiting ? label : `${label} ${formatClock(count)}` };
  }
  if (!f.active) return null;
  const n = f.kind === 'sled' ? Math.max(0, Math.round((f.front ?? 0) - snap.player.position.y)) : f.total - f.done;
  const seconds = f.secondsLeft ?? 0;
  const text = pt(`finale.${f.kind}.left`, { n, time: formatClock(seconds) });
  return { mode: 'blizzard', label: text, seconds, text };
}

export function forecastView(snap: SimSnapshot): ForecastView | null {
  const ending = finaleForecast(snap);
  if (ending) return ending;
  const w = snap.weather;
  if (w.stage === 'forecast' && w.countdownSec !== null) {
    const label = t('hud.forecast');
    return { mode: 'forecast', label, seconds: w.countdownSec, text: `${label} ${formatClock(w.countdownSec)}` };
  }
  if (w.stage === 'blizzard' && w.blizzardRemainingSec !== null) {
    const label = t('hud.blizzard');
    return { mode: 'blizzard', label, seconds: w.blizzardRemainingSec, text: `${label} ${formatClock(w.blizzardRemainingSec)}` };
  }
  return null;
}

/** Deposited camp counters; zero rows hidden (visual-direction.md). */
export function counterViews(snap: SimSnapshot): CounterView[] {
  return RESOURCE_TYPES.map((r) => ({ resource: r, label: resourceLabel(r), amount: Math.floor(bagAmount(snap.camp.storage, r)) })).filter(
    (c) => c.amount > 0,
  );
}

export function fuelView(snap: SimSnapshot, thresholds: readonly number[] = DEFAULT_FUEL_THRESHOLDS): FuelView | null {
  if ((snap.camp.buildings.furnace ?? 0) <= 0 || snap.camp.maxFuel <= 0) return null;
  const ratio = Math.min(1, Math.max(0, snap.camp.fuel / snap.camp.maxFuel));
  const sorted = [...thresholds].sort((a, b) => b - a);
  const names: FuelWarning[] = ['low', 'very-low', 'critical'];
  let warning: FuelWarning = 'ok';
  if (snap.camp.fuel <= 0) warning = 'out';
  else sorted.forEach((th, i) => {
    if (ratio <= th) warning = names[Math.min(i, names.length - 1)] ?? 'critical';
  });
  const percent = Math.round(ratio * 100);
  // Low or out: tell the player how to refuel (usability fix: no refuel instructions existed).
  const hint = warning === 'ok' ? '' : ` · ${t('hud.refuelHint')}`;
  return { ratio, percent, warning, text: `${t('hud.fuel')} ${percent}%${hint}` };
}

export function capacityView(snap: SimSnapshot): CapacityView {
  const capacity = Math.max(0, snap.player.capacity);
  const carried = Math.max(0, snap.player.carried);
  const ratio = capacity > 0 ? Math.min(1, carried / capacity) : 0;
  const state: CapacityState = capacity > 0 && carried >= capacity ? 'full' : ratio >= CAPACITY_PROMINENT_RATIO ? 'prominent' : 'normal';
  const breakdown = RESOURCE_TYPES.map((r) => ({ resource: r, label: resourceLabel(r), amount: Math.floor(bagAmount(snap.player.inventory, r)) })).filter(
    (c) => c.amount > 0,
  );
  const text = `${carried}/${capacity}${state === 'full' ? ` ${t('hud.full')}` : ''}`;
  return { carried, capacity, ratio, state, text, breakdown };
}

/** Condition only while declining or recovering (spec 5.11), or while collapsed. */
export function conditionView(snap: SimSnapshot, prevCondition: number | null, conditionMax = 100): ConditionView | null {
  const value = snap.player.condition;
  const low = value <= conditionMax * LOW_CONDITION_RATIO;
  if (snap.player.collapsed) return { value, trend: 'declining', low: true };
  if (snap.cold) {
    const trend: ConditionTrend = snap.cold.losing ? 'declining' : value < conditionMax ? 'recovering' : 'steady';
    return { value, trend, low: snap.cold.danger, ratio: Math.min(1, Math.max(0, value / conditionMax)) };
  }
  if (prevCondition === null || prevCondition === value) return null;
  return { value, trend: value < prevCondition ? 'declining' : 'recovering', low };
}

export function contextActionView(snap: SimSnapshot): ButtonView | null {
  // P2 (FR-16): while carrying a portable heater the button places it.
  const carried = snap.portableHeaters?.find((h) => h.status === 'carried');
  if (carried && (snap.phase === 'playing' || snap.phase === 'blizzard')) {
    return { id: 'place-heater', label: pt('heater.place'), enabled: true, action: { type: 'CONTEXT_ACTION', targetId: carried.id } };
  }
  if (snap.phase === 'playing' && snap.weather.stage === 'forecast') {
    if (snap.finale?.waiting) return null;
    return { id: 'start-blizzard', label: snap.finale ? pt(`finale.${snap.finale.kind}.start`) : t('hud.startBlizzard'), enabled: true, action: { type: 'CONTEXT_ACTION', targetId: START_BLIZZARD_TARGET } };
  }
  return null;
}

function retryRestartButtons(snap: SimSnapshot): ButtonView[] {
  return [
    { id: 'retry', label: t('btn.retry'), enabled: snap.checkpointAvailable, action: { type: 'RETRY_FROM_CHECKPOINT' } },
    { id: 'restart', label: t('btn.restart'), enabled: true, action: { type: 'RESTART_LEVEL' } },
  ];
}

export function countRescued(snap: SimSnapshot): number {
  return snap.survivors.filter((s) => s.status === 'resting' || s.status === 'worker').length;
}

export function countOptionalCachesFound(snap: SimSnapshot, level: LevelData | null): number {
  if (!level) return 0;
  const optional = new Set(level.entities.filter((e) => e.kind === 'resource' && !e.mandatory).map((e) => e.id));
  return snap.resources.filter((r) => optional.has(r.id) && r.revealed).length;
}

/** Only for levels with the constant cold: how many people were reached before they froze. */
function inTimeRow(snap: SimSnapshot): SummaryRow[] {
  if (!snap.cold) return [];
  const home = snap.survivors.filter((s) => (s.status === 'resting' || s.status === 'worker') && !s.reachedTooLate).length;
  return [{ id: 'inTime', label: pt('summary.inTime'), value: pt('summary.count', { a: home, b: snap.survivors.length }) }];
}

/** A short message for things that happen to the player or the people out in the cold; null for everything else. */
export function noticeFor(snap: SimSnapshot): string | null {
  const kind = snap.finale?.kind;
  for (const e of snap.events) {
    if (e.type === 'FinaleStarted') return pt(`finale.${e.kind}.begin`);
    if (e.type === 'ForecastStarted' && kind) return pt(`finale.${kind}.warn`);
    if (e.type === 'FireRaided') return pt('finale.wolves.raid');
    if (e.type === 'WolfPackArrived') return pt('finale.wolves.more');
    if (e.type === 'WolfCaught' && snap.finale?.active) return pt('finale.wolves.caught');
    if (e.type === 'PlayerCarriedHome') return pt(Object.keys(e.dropped).length > 0 ? 'cold.carriedHomeLoad' : 'cold.carriedHome');
    if (e.type === 'WolfBit') return pt('wolf.bit');
    if (e.type === 'WolfCaught') return pt('wolf.caught');
    if (e.type === 'WolfStalks') return pt('wolf.stalks');
    if (e.type === 'GustHit') return pt(e.entityId ? 'gust.coal' : 'gust.fire');
    if (e.type === 'PlayerChilled') return pt('cold.danger');
    if (e.type === 'SurvivorFroze') return pt('cold.froze');
    if (e.type === 'CoalDugUp') return pt('cold.coalDug');
  }
  return null;
}

const wonTitle = (snap: SimSnapshot): string => (snap.finale ? pt(`finale.${snap.finale.kind}.won`) : t('won.title'));

/** The shout over the celebration. "Everyone" only when nobody is still out there. */
export function cheerFor(snap: SimSnapshot): string {
  if (snap.finale) return pt(`victory.${snap.finale.kind}`);
  return pt(snap.survivors.every((s) => s.status === 'resting' || s.status === 'worker') ? 'victory.everyone' : 'victory.storm');
}

export function overlayView(snap: SimSnapshot, history: HudHistory, level: LevelData | null): OverlayView | null {
  if (snap.phase === 'failed') {
    const reason: FailureReason = snap.failure?.reason ?? 'all-collapsed';
    const { cause, hint } = failureText(reason);
    return { kind: 'failure', title: failureTitle(reason), reason, cause, hint, buttons: retryRestartButtons(snap) };
  }
  if (snap.phase === 'won') {
    const fuelPct = snap.camp.maxFuel > 0 ? Math.round((Math.max(0, snap.camp.fuel) / snap.camp.maxFuel) * 100) : 0;
    const summary = summaryStats(snap, level, history.collapses);
    return {
      kind: 'won',
      title: wonTitle(snap),
      stats: [
        { label: t('won.survivors'), value: String(countRescued(snap)) },
        { label: t('won.time'), value: formatClock(snap.timeSec) },
        { label: t('won.caches'), value: String(countOptionalCachesFound(snap, level)) },
        { label: t('won.condition'), value: `${fuelPct}%` },
      ],
      highlight: highlightText(summary),
      buttons: [{ id: 'replay', label: t('btn.replay'), enabled: true, action: { type: 'RESTART_LEVEL' } }],
      summary,
      rows: [...summaryRows(summary), ...inTimeRow(snap)],
      ...(level?.parSec ? { parSec: level.parSec } : {}),
      ...(snap.finale ? { finale: snap.finale.kind } : {}),
    };
  }
  if (snap.phase !== 'paused' && snap.upgrades?.offer) {
    const cards = snap.upgrades.offer.map((id) => ({ id, title: pt(`upgrade.${id}`), note: pt(`upgrade.${id}.note`) }));
    return { kind: 'upgrade', title: pt('upgrade.title'), cards, buttons: cards.map((c) => ({ id: `upgrade-${c.id}`, label: c.title, enabled: true, action: { type: 'CHOOSE_UPGRADE', upgrade: c.id } })) };
  }
  if (snap.phase === 'paused') {
    return { kind: 'paused', title: t('pause.title'), buttons: [{ id: 'resume', label: t('btn.resume'), enabled: true, action: { type: 'RESUME' } }] };
  }
  return null;
}

export function announcementsFor(snap: SimSnapshot): string[] {
  const out: string[] = [];
  const notice = noticeFor(snap);
  if (notice) out.push(notice);
  for (const e of snap.events) {
    switch (e.type) {
      case 'InventoryFull':
        out.push(`${t('hud.capacity')}: ${t('hud.full')}`);
        break;
      case 'FuelLow':
        out.push(`${t('hud.fuel')} ${Math.round(e.threshold * 100)}%`);
        break;
      case 'FurnaceOut':
        out.push(`${t('hud.fuel')} 0%`);
        break;
      case 'ForecastStarted':
        out.push(`${snap.finale ? pt(`finale.${snap.finale.kind}.in`) : t('hud.forecast')} ${formatClock(e.blizzardInSec)}`);
        break;
      case 'BlizzardStarted':
        out.push(t('hud.blizzard'));
        break;
      case 'LevelFailed':
        out.push(failureText(e.reason).cause);
        break;
      case 'LevelCompleted':
        out.push(wonTitle(snap));
        break;
      // P1 access_i18n: announce the moments a sighted player sees on the canvas.
      case 'SurvivorFound':
        out.push(t('a11y.announce.survivorFound'));
        break;
      case 'SurvivorRescued':
        out.push(t('a11y.announce.survivorRescued'));
        break;
      case 'BuildStarted':
        out.push(t('a11y.announce.buildStarted').replace('{building}', t(`a11y.building.${e.building}`)));
        break;
      case 'BuildingCompleted':
        out.push(t('a11y.announce.buildCompleted').replace('{building}', t(`a11y.building.${e.building}`)));
        break;
      case 'CheckpointCreated':
        out.push(t('a11y.announce.checkpoint'));
        break;
      case 'Paused':
        out.push(t('a11y.announce.paused'));
        break;
      case 'Resumed':
        out.push(t('a11y.announce.resumed'));
        break;
      case 'SledAttached':
        out.push(pt('sled.attachedAnnounce'));
        break;
      case 'UpgradeOffered':
        out.push(`${pt('upgrade.title')}: ${e.options.map((id, i) => `${i + 1} ${pt(`upgrade.${id}`)}`).join(', ')}`);
        break;
      case 'PortableHeaterPicked':
        out.push(pt('heater.pickedAnnounce'));
        break;
      case 'PortableHeaterPlaced':
        out.push(pt('heater.placedAnnounce'));
        break;
      case 'PortableHeaterExpired':
        out.push(pt('heater.expiredAnnounce'));
        break;
      case 'IceStageChanged':
        out.push(pt(e.stage === 'cracked' ? 'hazard.iceCrackedAnnounce' : e.stage === 'critical' ? 'hazard.iceCriticalAnnounce' : 'hazard.iceBrokeAnnounce'));
        break;
      case 'AvalancheWarning':
        out.push(pt('hazard.avalancheWarningAnnounce'));
        break;
      case 'AvalancheFell':
        out.push(pt(e.buried ? 'hazard.buriedAnnounce' : 'hazard.avalancheFellAnnounce'));
        break;
      default:
        break;
    }
  }
  return out;
}

export function sledView(snap: SimSnapshot): SledView | null {
  const sl = snap.sled;
  if (!sl || snap.finale?.active || !(snap.phase === 'playing' || snap.phase === 'blizzard')) return null;
  if (sl.attached) return { state: 'attached', text: pt('sled.attached', { n: sl.capacityBonus }) };
  const p = snap.player.position;
  if (sl.available && Math.hypot(p.x - sl.position.x, p.y - sl.position.y) <= SLED_HINT_RADIUS) {
    return { state: 'nearby', text: pt('sled.hint') };
  }
  return null;
}

export function heaterView(snap: SimSnapshot): PortableHeaterView | null {
  const hs = snap.portableHeaters;
  if (!hs || !(snap.phase === 'playing' || snap.phase === 'blizzard')) return null;
  const carried = hs.find((h) => h.status === 'carried');
  if (carried) return { state: 'carried', text: pt('heater.carried') };
  const placed = hs.find((h) => h.status === 'placed');
  if (placed) return { state: 'placed', text: pt('heater.placed', { n: Math.ceil(placed.remainingSec) }) };
  const p = snap.player.position;
  const near = hs.find((h) => h.status === 'available' && Math.hypot(p.x - h.position.x, p.y - h.position.y) <= SLED_HINT_RADIUS);
  return near ? { state: 'nearby', text: pt('heater.hint') } : null;
}

/** Hazards within this many tiles of the player show their ice warning. */
export const HAZARD_HINT_RADIUS = 2.5;

export function hazardView(snap: SimSnapshot): HazardView | null {
  const hz = snap.hazards;
  if (!hz || !(snap.phase === 'playing' || snap.phase === 'blizzard')) return null;
  const warn = hz.avalanches.filter((a) => a.phase === 'warning').sort((a, b) => a.remainingSec - b.remainingSec)[0];
  if (warn) return { state: 'avalanche', text: pt('hazard.avalancheWarning', { n: Math.ceil(warn.remainingSec) }) };
  const p = snap.player.position;
  const near = hz.ice
    .filter((i) => (i.stage === 'cracked' || i.stage === 'critical') && Math.hypot(p.x - i.position.x, p.y - i.position.y) <= HAZARD_HINT_RADIUS)
    .sort((a, b) => a.crossingsLeft - b.crossingsLeft)[0];
  if (!near) return null;
  return near.stage === 'critical'
    ? { state: 'ice-critical', text: pt('hazard.iceCritical') }
    : { state: 'ice-cracked', text: pt('hazard.iceCracked', { n: near.crossingsLeft }) };
}

export interface BuildHudOptions {
  readonly level?: LevelData | null;
  readonly fuelThresholds?: readonly number[];
  readonly conditionMax?: number;
}

export function buildHudModel(snap: SimSnapshot, history: HudHistory = EMPTY_HISTORY, opts: BuildHudOptions = {}): HudModel {
  const overlay = overlayView(snap, history, opts.level ?? null);
  return {
    objective: objectiveView(snap),
    forecast: forecastView(snap),
    counters: counterViews(snap),
    fuel: fuelView(snap, opts.fuelThresholds),
    capacity: capacityView(snap),
    condition: conditionView(snap, history.prevCondition, opts.conditionMax),
    contextAction: overlay ? null : contextActionView(snap),
    overlay,
    showPause: snap.phase === 'playing' || snap.phase === 'blizzard',
    sled: sledView(snap),
    heater: heaterView(snap),
    hazard: hazardView(snap),
    announcements: announcementsFor(snap),
  };
}

/**
 * Deterministic history tracker. Collapse count resets on restart and returns to the value
 * recorded at the checkpoint when the checkpoint is restored.
 */
export class HudTracker {
  private history: HudHistory = EMPTY_HISTORY;
  private collapsesAtCheckpoint = 0;
  private last: { snap: SimSnapshot; model: HudModel } | null = null;

  constructor(private readonly opts: BuildHudOptions = {}) {}

  /**
   * The app may pass the same snapshot every rendered frame; it is processed once so events
   * are not double-counted and the condition trend does not flicker between steps.
   */
  update(snap: SimSnapshot): HudModel {
    if (this.last && this.last.snap === snap) return this.last.model;
    const model = this.process(snap);
    this.last = { snap, model };
    return model;
  }

  private process(snap: SimSnapshot): HudModel {
    let collapses = this.history.collapses;
    let prevCondition = this.history.prevCondition;
    for (const e of snap.events) {
      if (e.type === 'LevelRestarted') {
        collapses = 0;
        this.collapsesAtCheckpoint = 0;
        prevCondition = null;
      } else if (e.type === 'CheckpointRestored') {
        collapses = this.collapsesAtCheckpoint;
        prevCondition = null;
      } else if (e.type === 'CheckpointCreated') {
        this.collapsesAtCheckpoint = collapses;
      } else if (e.type === 'SurvivorCollapsed' || e.type === 'PlayerCollapsed') {
        collapses += 1;
      }
    }
    const model = buildHudModel(snap, { prevCondition, collapses }, this.opts);
    this.history = { prevCondition: snap.player.condition, collapses };
    return model;
  }

  get collapses(): number {
    return this.history.collapses;
  }
}
