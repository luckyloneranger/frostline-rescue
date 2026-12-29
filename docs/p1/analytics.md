# P1 analytics (P1-5, spec 11.10)

Owner: analytics. Files: `src/analytics/index.ts`, `src/analytics/allowlist.ts`, `src/analytics/provider.ts`, `tests/unit/analytics/*.test.ts`.

## What it does

- Implements `createTelemetry()` behind the frozen `TelemetryClient` contract in `src/contracts/telemetry.ts`. The returned `AnalyticsClient` adds `enable()`, `disable()`, `reset()`, `read()`, `capacity`, `dropped`, `observeActions()`, `noteInput()`, `observeFrame()` and `endLevel()`.
- **Off by default.** `SettingsData.analyticsOptIn` defaults to `false`; bootstrap calls `setEnabled(analyticsOptIn)` on load and after each settings change. While disabled every call returns immediately: nothing is derived or stored.
- **Bounded local buffer.** Events go into an in-memory array of fixed capacity (default 200, clamped to 1..1000). When full, the oldest events are dropped and `dropped` counts them.
- **No transport.** P1 passes no provider, so `flush()` is a no-op and events never leave the page.

## Recorded events (allowlist)

Only the spec 11.10 recommended events are accepted. Each event is rebuilt field by field in `sanitizeEvent()`, so extra fields are stripped and malformed ones are dropped.

| Event | Fields | Source |
|---|---|---|
| `level_start` | levelId, resumed | bootstrap `launch()` (existing call) |
| `level_complete` | levelId, ticks | `LevelCompleted` domain event |
| `level_fail` | levelId, reason (FailureReason enum), ticks | `LevelFailed` |
| `milestone` first-move | levelId, ticks | first non-zero `MOVE` action from the input adapter |
| `milestone` first-clear / first-rescue / first-build | levelId, ticks | first `SnowDepthReduced` to depth 0, `SurvivorRescued`, `BuildingCompleted` |
| `tutorial_step` | levelId, promptId, completed or abandoned | `TutorialPromptCompleted`; prompts still open at `LevelFailed`, `LevelCompleted`, `LevelRestarted`, a new level or `endLevel()` count as abandoned |
| `checkpoint_retry` | levelId, count | each `CheckpointRestored` in the level |
| `input_type` | touch, pointer or keyboard | `attachInputTypeProbe(window)`; reported when the class changes within a level |
| `perf_tier` | low, mid or high | median of the first 120 frame deltas per level (deltas above 250 ms ignored); high <= 20 ms, mid <= 34 ms |
| `setting_changed` | key name only, from the SettingsData key list | bootstrap `onSetting` (existing call) |

Level and prompt ids must match `^[a-z0-9][a-z0-9_-]{0,47}$` (authored content ids), so free text cannot pass. Times are simulation ticks only; there are no wall-clock timestamps.

## Privacy rules

- No user, device, install or session ids; no names, email, advertising ids, IP or location; no fingerprinting (the only input read is `PointerEvent.pointerType` and the fact that a key was pressed, never which key).
- No storage: nothing is written to localStorage, sessionStorage, IndexedDB or cookies. A reload starts with an empty buffer, so no data links one session to the next.
- No network: `tests/unit/analytics/no-network.test.ts` spies on fetch, XMLHttpRequest, sendBeacon, WebSocket and storage, and scans `src/analytics/*.ts` for network, storage, identity, clock and randomness APIs.

## Buffer clearing policy

- `disable()` / `setEnabled(false)` (opting out) clears the buffer and the dropped counter.
- `reset()` clears the buffer, the dropped counter and derived per-level state (milestones, open prompts, retry count, input class, perf samples) and keeps the opt-in as it is.
- Page reload or tab close clears everything, because nothing is persisted.
- Oldest events are dropped once the buffer reaches capacity.

## API for other workstreams

- Settings UI (access_i18n): the opt-in toggle writes `analyticsOptIn` through the existing `onSetting` path. For a "Clear analytics data" control call `resetAnalytics()` from `src/analytics`. `readAnalytics()` returns the buffered events if a "view collected data" panel is wanted. Copy goes under `settings.*` / `analytics.*` and is owned by access_i18n; this module registers no strings.
- `getAnalytics()`, `enableAnalytics()` and `disableAnalytics()` act on the most recently created client, which is the app's client.

## Provider contract (P2, not used in P1)

`src/analytics/provider.ts` defines `AnalyticsProvider` (extends `TelemetrySink`: `name`, `send(events)`). A P2 build passes it as `createTelemetry(provider)`. `flush()` then hands it the sanitised buffer and drains it, only while enabled. A provider must not add identifiers or persist events, and adding any network transport requires a privacy decision and an update to the no-network test and the P1 no-runtime-network rule.

## Wiring added to `src/app/bootstrap.ts` (product's file, additive)

1. Import `attachInputTypeProbe` and call `attachInputTypeProbe(window, telemetry)` after `createTelemetry()`.
2. `telemetry.endLevel()` at the start of `stopGame()`.
3. `telemetry.observeFrame(delta)` at the start of the Phaser STEP handler.
4. The input poll passed to `s.frame()` also calls `telemetry.observeActions(levelId, acts, () => s.sim.snapshot().tick)` when actions are non-empty. The tick is read lazily and only until the first move is seen; while analytics is off the call returns immediately.

All four are no-ops while analytics is disabled, so P0 behaviour is unchanged. Recorded in `docs/contract-requests/p1-analytics.md`.

## Known approximations

- `first-move` uses the tick on which the action was polled, one step before the sim applies it.
- Tutorial prompts shown while analytics was off and completed after opt-in are reported as completed; prompts restored from a checkpoint are not re-tracked as open.
- Milestone ticks are sim ticks since the level started (or since the saved run's start for resumed runs).

## Verification

- `npx vitest run`: 38 files, 401 tests passed (includes 19 new analytics tests and the existing contract seam test).
- `npx tsc --noEmit`: passed.
- `vite build` into a scratch out dir: passed (the shared `dist/` was not touched).
