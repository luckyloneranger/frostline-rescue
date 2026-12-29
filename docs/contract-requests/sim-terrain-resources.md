# Contract / integration requests from sim-terrain-resources

Owner files: `src/sim/systems/terrain.ts`, `src/sim/systems/resources.ts`, `tests/unit/terrain-resources/**`.
No change to `src/contracts/` is needed.

## 1. Wire the real systems into the step order (required)

`src/sim/systems/index.ts` imports the four systems from the stub `src/sim/systems/terrain-resources.ts`,
which still holds no-op bodies. My brief limits me to `terrain.ts` and `resources.ts`, so I did not edit the stub.
Smallest change (either one):

- Replace the body of `src/sim/systems/terrain-resources.ts` with:

  ```ts
  export { stepMovement, stepSnowClearing, stepReveal } from './terrain';
  export { stepPickups } from './resources';
  ```

- or change the import in `src/sim/systems/index.ts` to those two files.

## 2. Purity test rejects `../../contracts` from `src/sim/systems/` (integrator test bug)

`tests/unit/sim-purity.test.ts` only allows `./`, `../contracts` or single-level `../` imports, so a
file in `src/sim/systems/` importing `../../contracts` fails although it stays inside sim/contracts.
I worked around it by deriving contract types from `SystemContext` / `GameState` and mirroring
`MAX_SNOW_DEPTH` and `RESOURCE_TYPES` locally. `src/sim/systems/base.ts` and `flow.ts` (another
owner) currently fail this check for the same reason. Suggested fix: resolve the import path relative
to the file and accept any target under `src/sim` or `src/contracts`.

## 3. Ownership of SurvivorFound / deposit timing (for sim-survival and sim-base-flow)

- `stepReveal` performs the `hidden -> stranded` transition and emits `TileRevealed` and
  `SurvivorFound` (once). sim-survival should not emit `SurvivorFound` again.
  Survivors with `signalAfter` stay hidden until that pad/objective is complete, then reveal on a depth-0 tile.
- `resources.ts` exports `depositInventory(state)` (exact inventory -> camp storage transfer, returns the
  moved bag for `ResourcesDeposited`). The 0.4 s inner-zone timing stays with sim-base-flow's `stepDepositsAndBuild`.
- `stepPickups` sets `player.capacity` to `max(player.capacity, capacityByWorkshop[workshop level])` every step.

## Notes for balance (hud-ui-leveldata)

With `snowPointsPerLayer: 5` and clear power 10/s, walking straight through depth-3 snow leaves a
depth-1 trail (the player speeds up on partly cleared tiles and outruns the shovel); standing or
walking back clears it to 0. Lower `snowPointsPerLayer` if a fully cleared trail on the first pass is wanted.
Built buildings are not colliders in this module (pads must stay walkable); request a GameState/level field if needed.
