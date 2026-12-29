# Contract / integration requests: P1 analytics

No change to `src/contracts/` was needed.

## Additive edit made in `src/app/bootstrap.ts` (owner: product)

Four lines, all no-ops while analytics is off:

1. `import { attachInputTypeProbe, createTelemetry } from '../analytics';` and `attachInputTypeProbe(window, telemetry);` after `createTelemetry()` (input class for the `input_type` event).
2. `telemetry.endLevel();` at the start of `stopGame()` (open tutorial prompts become `abandoned`).
3. `telemetry.observeFrame(delta);` at the start of the Phaser STEP handler (coarse `perf_tier`).
4. The input poll passed to `s.frame()` now also calls `telemetry.observeActions(levelId, acts, () => s.sim.snapshot().tick)` when there are actions (first-move milestone).

Product: please keep these lines if you restructure `launch()` or the STEP handler.

## For access_i18n

The settings "clear analytics data" control should call `resetAnalytics()` from `src/analytics`. The opt-in toggle uses the existing `analyticsOptIn` key through `onSetting`.

## Resolution (P1 integration)
- Bootstrap lines kept as is.
- Settings 'clear analytics data' calls `resetAnalytics()` (src/ui/settings.ts). Resolved.
- e2e: analytics off by default, no network requests when on.
