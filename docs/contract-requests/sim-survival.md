# Contract requests and integration notes: sim-survival

Owner: sim-survival (`src/sim/systems/survival.ts`, `tests/unit/survival/`). No contract file was changed.

## Requests (integrator decision)

1. **`SurvivorState.rescued: boolean`** (state.ts). Today `SurvivorRescued` is emitted every time a
   follower enters the inner warm zone. A worker who collapses outside, is re-warmed and escorted back
   emits it again. A flag would let the event fire once per survivor. Workaround: none needed for
   Level 1 (one survivor, rarely collapses), telemetry may see a duplicate.
2. **Fuel ownership.** Survival only burns `camp.fuel`. Who adds coal to `camp.fuel` (the Stoker job,
   and whether Furnace 1's 2-coal cost seeds the first fuel) belongs to sim-base-flow. If Furnace 1 is
   built with `fuel = 0`, survival emits `FuelLow(0.05)` and `FurnaceOut` immediately and the warm
   zone shrinks over 5 s.
3. **Checkpoint timing.** Survival calls `ctx.requestCheckpoint()` on the last forecast tick, so the
   stored checkpoint is the state one tick before `BlizzardStarted`. sim-base-flow should not request
   a second, later checkpoint for the finale (the later one would overwrite it).

## Behaviour other modules rely on

- Reveal: if a survivor is still `hidden` when step 6 runs and its tile has depth 0, survival sets it
  to `stranded` and emits `SurvivorFound`. If sim-terrain-resources reveals survivors in step 4, this
  is a no-op (idempotent).
- Movement: a collapsed player (`player.collapsed`) should not move; survival does not zero `intent`.
- Early finale: `CONTEXT_ACTION` with `targetId` `'start-blizzard'` during the forecast
  starts the blizzard next tick. Without a targetId it only feeds the furnace (Space at camp).
- Phase: survival sets `phase = 'blizzard'` at `BlizzardStarted` and back to `'playing'` at
  `BlizzardEnded` (stage `'cleared'`). Win/fail evaluation stays in sim-base-flow; `fuelOutTicks`
  counts consecutive ticks at 0 fuel for the 15 s furnace-out rule.

## Spec gaps filled with defaults

- Outside both zones, condition declines only during the blizzard: mild level = 1/s, severe level =
  3/s. Calm, forecast and cleared weather do not drain condition. Outer zone: stable. Inner: +8/s.
- Collapsed characters revive at 25% of max condition. Player: inner zone at 8/s, elsewhere 1/s when
  no cold loss applies. Survivors: inner zone only, or re-warmed by the player (1.5 s hold).
- Hold timer pauses while the player moves inside the radius and resets on leaving it.
- Wind drift: depth 1 on cleared `driftTiles` outside the inner zone, 5 s into the blizzard and every
  10 s after.
