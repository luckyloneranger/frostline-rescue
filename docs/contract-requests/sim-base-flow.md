# Contract requests from sim-base-flow

1. **Wire my modules (required).** `src/sim/systems/index.ts` imports `./base-flow`, which is a stub I do not own. My code lives in `src/sim/systems/base.ts` (`stepWorkerNavigation`, `stepDepositsAndBuild`, `stepWorkerJobs`) and `src/sim/systems/flow.ts` (`stepObjectives`, `stepTimeline`). Integrator: replace the body of `base-flow.ts` with
   `export { stepWorkerNavigation, stepDepositsAndBuild, stepWorkerJobs } from './base'; export { stepObjectives } from './flow';`
   (or import from `./base` and `./flow` in `index.ts`). My tests wire them through a mocked `SYSTEM_ORDER`.
2. **Weather ownership.** `stepObjectives` owns the forecast countdown, blizzard start/end, `phase = 'blizzard'`, the pre-finale checkpoint request, and a one-time snow drift on `weather.driftTiles` (only depth-0 tiles become 1). sim-survival's `stepWeather` must NOT also decrement `weather.ticksRemaining` or change `weather.stage`, or timers run double speed.
3. **Furnace-out counter.** Failure `furnace-out` reads `camp.fuelOutTicks >= furnace.outGraceSec` during the blizzard. sim-survival's `stepFurnace` must increment `camp.fuelOutTicks` each tick while fuel is 0 and reset it when fuel > 0 (my feeding code also resets it).
4. **Rescue hand-off.** sim-survival sets survivor status to `resting` inside the inner zone; I advance `timerTicks` for `resting` survivors and convert them to `worker` after `rescue.recoverySec`. Survival should not advance or convert resting survivors.
5. **Fuel burn is survival's.** I only add fuel (player `CONTEXT_ACTION`/`INTERACT` with the furnace pad id while in the inner zone; Stoker worker 1 coal per `1/stokerCoalPerSec`).
6. **Not implemented:** `objective-lost` failure (Level 1 defines no protected objective); tutorial pause of the forecast countdown.
