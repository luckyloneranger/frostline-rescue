// Deterministic fixed-step simulation core (spec 11.1-11.3). Zero Phaser/DOM/wall-clock deps.
import {
  SIM_TICK_MS,
  STATE_SCHEMA_VERSION,
  type ActionResult,
  type Checkpoint,
  type DomainEvent,
  type GameAction,
  type Sim,
  type SimOptions,
  type SimSnapshot,
} from '../contracts';
import { validateAction } from './actions';
import type { EventPayload, SystemContext } from './context';
import { bindRng } from './rng';
import { deserializeState, hashString, serializeState } from './serialization';
import { buildSnapshot } from './snapshot';
import { effectiveLevel } from './open-tiles';
import { createInitialState, type GameState } from './state';
import { SYSTEM_ORDER } from './systems';
import { stepTutorial } from './tutorial';
import { chooseUpgrade, offerUpgrade, upgradedBalance } from './upgrades';

const DT = SIM_TICK_MS / 1000;

export function createSim(options: SimOptions): Sim {
  const { level, balance } = options;
  const initial = () => createInitialState(level, balance.player.startCapacity, balance.player.conditionMax, options.seed);

  let state: GameState = initial();
  let queue: GameAction[] = [];
  let pendingEvents: DomainEvent[] = [];
  let retryCheckpoint: Checkpoint | null = null;

  const makeCheckpoint = (): Checkpoint => {
    const data = serializeState(state);
    return { schemaVersion: STATE_SCHEMA_VERSION, levelId: state.levelId, tick: state.tick, data, hash: hashString(data) };
  };

  const restoreFrom = (cp: Checkpoint): void => {
    if (cp.schemaVersion !== STATE_SCHEMA_VERSION) throw new Error(`Checkpoint schema ${cp.schemaVersion} unsupported`);
    if (cp.levelId !== level.id) throw new Error(`Checkpoint is for level ${cp.levelId}, not ${level.id}`);
    if (hashString(cp.data) !== cp.hash) throw new Error('Checkpoint hash mismatch (corrupt data)');
    state = deserializeState(cp.data);
    queue = [];
  };

  let latest: SimSnapshot = buildSnapshot(state, level, balance, [], false);

  const enqueue = (action: GameAction): ActionResult => {
    const result = validateAction(state, level, action, retryCheckpoint !== null);
    if (result.ok) queue.push(action);
    else {
      const t = (action as { type?: unknown } | null)?.type;
      pendingEvents.push({
        type: 'ActionRejected',
        tick: state.tick,
        action: typeof t === 'string' ? (t as GameAction['type']) : 'unknown',
        reason: result.reason,
      });
    }
    return result;
  };

  const step = (actions?: readonly GameAction[]): SimSnapshot => {
    if (actions) for (const a of actions) enqueue(a);
    const events: DomainEvent[] = pendingEvents;
    pendingEvents = [];
    const applied = queue;
    queue = [];

    // 1. Apply queued player actions (core-owned ones). Others pass to systems via ctx.actions.
    const forSystems: GameAction[] = [];
    let timeFlows = state.phase === 'playing' || state.phase === 'blizzard';
    // Retry/restart consume the step so the resulting state is byte-identical to its source.
    let reset = false;
    for (const a of applied) {
      switch (a.type) {
        case 'MOVE': {
          state.player.intent = { x: a.x, y: a.y };
          const m = Math.hypot(a.x, a.y);
          if (m > 0) state.player.facing = { x: a.x / m, y: a.y / m };
          break;
        }
        case 'STOP_MOVE':
          state.player.intent = { x: 0, y: 0 };
          break;
        case 'PAUSE':
          if (state.phase === 'playing' || state.phase === 'blizzard') {
            state.resumePhase = state.phase;
            state.phase = 'paused';
            events.push({ type: 'Paused', tick: state.tick });
          }
          break;
        case 'RESUME':
          if (state.phase === 'paused') {
            state.phase = state.resumePhase;
            events.push({ type: 'Resumed', tick: state.tick });
          }
          break;
        case 'CHOOSE_UPGRADE':
          if (chooseUpgrade(state, a.upgrade)) events.push({ type: 'UpgradeChosen', tick: state.tick, upgrade: a.upgrade });
          break;
        case 'RETRY_FROM_CHECKPOINT':
          if (retryCheckpoint) {
            restoreFrom(retryCheckpoint);
            reset = true;
            events.push({ type: 'CheckpointRestored', tick: state.tick });
          }
          break;
        case 'RESTART_LEVEL':
          state = initial();
          retryCheckpoint = null;
          reset = true;
          events.push({ type: 'LevelRestarted', tick: state.tick });
          break;
        default:
          forSystems.push(a);
      }
      timeFlows = !reset && (state.phase === 'playing' || state.phase === 'blizzard');
      if (reset) {
        // Actions queued before/after a reset targeted the old state; drop them.
        forSystems.length = 0;
        break;
      }
    }

    // A waiting upgrade choice holds the world still, so choosing never costs warmth or time.
    if ((state.upgrades?.offer.length ?? 0) > 0) timeFlows = false;
    // Paused, won and failed phases freeze simulation time entirely.
    if (timeFlows) {
      state.tick += 1;
      let checkpointRequested = false;
      const ctx: SystemContext = {
        level: effectiveLevel(level, state.openedTiles, state.hazards?.broken),
        balance: upgradedBalance(balance, state),
        rng: bindRng(state),
        dt: DT,
        actions: forSystems,
        emit: (e: EventPayload) => {
          events.push({ ...e, tick: state.tick } as DomainEvent);
        },
        requestCheckpoint: () => {
          checkpointRequested = true;
        },
      };
      // 2-12. Fixed system order.
      for (const sys of SYSTEM_ORDER) sys.run(state, ctx);
      offerUpgrade(state, ctx);
      stepTutorial(state, level, [...events], ctx.emit);
      if (checkpointRequested) {
        retryCheckpoint = makeCheckpoint();
        events.push({ type: 'CheckpointCreated', tick: state.tick });
      }
    }

    // 13-14. Emit events with an immutable snapshot.
    latest = buildSnapshot(state, level, balance, events, retryCheckpoint !== null);
    return latest;
  };

  return {
    enqueue,
    step,
    snapshot: () => latest,
    checkpoint: makeCheckpoint,
    restore: (cp, retry) => {
      restoreFrom(cp);
      if (retry !== undefined) {
        if (retry !== null) {
          if (retry.levelId !== level.id || retry.schemaVersion !== STATE_SCHEMA_VERSION || hashString(retry.data) !== retry.hash) {
            throw new Error('Retry checkpoint is invalid for this level');
          }
          deserializeState(retry.data);
        }
        retryCheckpoint = retry;
      }
      latest = buildSnapshot(state, level, balance, [], retryCheckpoint !== null);
    },
    stateHash: () => hashString(serializeState(state)),
  };
}
