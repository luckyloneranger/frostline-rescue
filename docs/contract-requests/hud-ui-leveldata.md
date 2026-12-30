# Contract / integration requests from hud-ui-leveldata

None of these block my module; each has a workaround in place.

1. **Point the app at the authored level (required to play Level 1).** The authored Level 1 lives in `src/data/level1.ts` (export `LEVEL_1`, same name as the placeholder). `src/app/bootstrap.ts` and `tests/simulation/sim-core.test.ts` still import the tiny boot level from `src/content/level1.ts`. Integrator: either change those imports to `../data/level1`, or replace the body of `src/content/level1.ts` with `export { LEVEL_1 } from '../data/level1';`. (My brief scopes me to `src/data/level1.ts`, so I did not edit `src/content/`.)

2. **Wire HUD buttons to the sim.** `createHud(root, options?)` keeps its signature and adds an optional second argument. Pass `{ dispatch: (a) => sim.enqueue(a), level: LEVEL_1, fuelThresholds: DEFAULT_BALANCE.furnace.lowFuelThresholds, conditionMax: DEFAULT_BALANCE.player.conditionMax }` from `bootstrap.ts`. Without `dispatch`, the failure overlay's Retry/Restart, the pause/resume buttons and "Start storm now" do nothing.

3. **Starting companion (spec 6 step 1).** The level schema has no "already-a-worker" companion entity. Level 1 places a campfire clue at spawn and the single rescuable survivor; a pre-rescued companion would need a new `LevelEntityDef` variant (for example `{ kind: 'survivor', ..., initialStatus: 'worker' }`).

4. **Visual spec overlap.** `docs/visual-direction.md` gives the capacity bar 95..295 px and the contextual button 286..378 px, which overlap. `src/ui/layout.ts` narrows them to 100..290 and 294..378 (button 84 px, tap target still >= 44). Visual-direction owner may want to update the doc.

5. **Tutorial pause of the forecast.** (Superseded 2026-12-30: hints never pause the countdown, see `src/sim/tutorial.ts`.) sim-survival pauses the forecast countdown while any tutorial prompt is active. `tut-stoker` shows on `SurvivorRecovered` and completes on `WorkerAssigned`, so if the player has not assigned the Stoker when the forecast starts, the countdown waits until they do. This matches spec 6 step 9 ordering; flagging in case the timeline owner prefers it not to block.
