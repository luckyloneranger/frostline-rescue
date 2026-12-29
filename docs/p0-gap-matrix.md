# P0 gap matrix (Phase A, 2026-12-29)

Source: `docs/frostline-rescue-spec.md` sections 6, 7, 8, 10, 11.8, 11.9, 13, 14. Compared against `src/`, `tests/`, `docs/implementation-notes.md`.

## Commands (package.json)

| Purpose | Command |
|---|---|
| typecheck | `npm run typecheck` (tsc --noEmit) |
| unit + integration | `npm test` (vitest run; tests/unit, tests/simulation, tests/integration) |
| e2e | `PW_CHANNEL=chrome npm run test:e2e` (Playwright, webServer on 127.0.0.1:4173) |
| build | `npm run build` (tsc --noEmit && vite build) |
| dev | `npm run dev` (127.0.0.1:5173, strictPort) |
| preview | `npm run preview` (127.0.0.1:4173, strictPort) |

## Matrix

| Requirement | Status | Owner | Files |
|---|---|---|---|
| FR-01 move with touch, keyboard, pointer | Done (Level 1) | none | src/input/**, tests/e2e/smoke.spec.ts |
| FR-02 snow slows movement | Done | none | src/sim/systems/terrain.ts |
| FR-03 snow clears, reveals content | Done | none | terrain.ts |
| FR-04 pickup with capacity | Done | none | resources.ts |
| FR-05 deposit reconciles | Done | none | resources.ts |
| FR-06 build pads spend once | Done for furnace/shelter/workshop; kitchen, signal tower, bridge repair, Workshop 2 pads never authored or exercised | level2-content, level3-content | src/data/level2.ts, level3.ts |
| FR-07 survivors warmed, escorted, recovered | Done; follower cap 3 not exercised with 3-4 survivors | level2-content | tests/content/level2* |
| FR-08 worker roles change sim state | Partial: stoker verified; cook (meals), builder, gatherer not verified | level2-content (cook), progression-persistence (none) | src/sim/systems/base.ts (see contract changes) |
| FR-09 furnace heat changes condition | Done for one furnace; second heater (station) missing | level3-content | see contract changes |
| FR-10 forecast + blizzard finale | Done at 30 s; 45 s and 60 s data not authored; whiteout missing | level2-content, level3-content, ux-audio-controls (render) | data levels, src/game/game-scene.ts |
| FR-11 checkpoint retry, byte-identical | Done in memory; not persisted | progression-persistence | src/persist/** |
| FR-12 three complete levels | Level 1 only. Level 2 and 3 absent; bootstrap hard-wires LEVEL_1 | level2-content, level3-content, progression-persistence (registry, shell) | src/data/level2.ts, level3.ts, src/content/levels.ts |
| FR-13 progress and settings persist | Missing (no localStorage or IndexedDB anywhere) | progression-persistence | src/persist/** |
| Level validator 11.8 (dup ids, bounds, reachability, pad deps, resource margin, objective cycles, keys) | Missing; only hand checks in tests/unit/hud-level | level2-content (writes validator module) | src/content/validate-level.ts, tests/content/** |
| 6 Level 2: 2 routes, 3 survivors, Workshop 2, bridge repair (wood+scrap), 5 meals, 45 s blizzard | Missing | level2-content | src/data/level2.ts |
| 6 Level 3: station, 4 survivors in 2 areas, signal tower, 2 heaters, 60 s whiteout finale | Missing | level3-content | src/data/level3.ts |
| 7.1 Title: Play, Continue, Settings, Level Select; mute on load | Missing | ux-audio-controls | src/ui/menu.ts |
| 7.2 HUD portrait layout | Done | none | src/ui/hud.ts |
| 7.3 Tutorials, replay can disable | Done for L1; disable toggle missing | ux-audio-controls | src/ui/settings.ts |
| 7.4 Pause stops sim; visibility pause; resume overlay | Pause and visibility done; no compact resume overlay on return | ux-audio-controls | src/ui/hud.ts (see ownership) |
| 7.5 Completion: Next level, Replay, Level select, stats | Partial (L1 completion only) | progression-persistence (shell wiring), ux-audio-controls (screen) | src/ui/completion.ts |
| 8 Audio: wind, shovel, pickups, furnace loop, low-fuel, rescue/complete lift, playable muted | Missing | ux-audio-controls | src/audio/** (generated WebAudio, no files) |
| Core accessibility settings (reduced motion, high contrast, text size, tutorials, mute) | Partial: reduced motion follows OS only | ux-audio-controls | src/ui/settings.ts |
| 11.9 reset progress with confirmation; corrupt data fallback with plain message | Missing | progression-persistence, ux-audio-controls (confirm UI) | src/persist/**, src/ui/settings.ts |
| 13 tests: content tests, replay tests per level, browser acceptance per level | L1 only | level2-content, level3-content, progression-persistence, ux-audio-controls | tests/** |
| Responsive production build | Done for L1 | none | npm run build |

## Frozen shared contracts

Frozen: `src/contracts/**` (actions, events, snapshots, sim-api, common, level-schema), `src/sim/sim.ts`, `state.ts`, `serialization.ts` (STATE_SCHEMA_VERSION 1), `context.ts`, `actions.ts`, `snapshot.ts`, `systems/index.ts` order, root configs, `src/data/level1.ts`, `src/content/balance.ts` values already used by Level 1.

## Additive contract changes required (all optional fields, so Level 1 and its checkpoints stay unchanged; each is recorded in `docs/contract-changes.md` by its owner)

1. `ObjectiveDef` new variant `{ type: 'meals', count }` (Level 2 five meals). Needs `stepObjectives` case in `src/sim/systems/flow.ts`.
2. `BuildPadDef.opensTiles?: Vec2[]` so a bridge repair pad turns 'x' collision tiles into ground (Level 2). Needs a terrain collision override in GameState (optional field `openedTiles`, absent means none, default when deserializing).
3. `LevelData.heaters?: {id, x, y, requires}[]` for the station heater in Level 3, with fuel and warm zones reusing the furnace level 1 balance. Needs survival and snapshot support.
4. `WeatherTimelineDef.whiteout?: boolean` plus `SimSnapshot.visibilityFactor?: number` for the Level 3 finale (renderer dims view, no sim effect on movement).
5. Signal tower reveal uses existing `survivor.signalAfter` (pad id). No change expected; confirm in Level 3.
6. Kitchen cook role: verify `cookMealSec` is consumed. If not, small addition in `src/sim/systems/base.ts`.
7. Level registry and save schema are NEW modules, not contract edits.

## Ownership (non-overlapping)

See the JSON returned with this matrix. Rule: files not listed belong to nobody and must not change except by the listed owner of the area.

## Phase D status (integrator, 2026-12-29)

- All three levels load by id and are reachable in the shipped flow: Play -> Level 1 -> Next level / Level select -> Level 2 -> Level 3.
- FR-09: the Level 3 station heater is a second warm zone fuelled from camp fuel once the signal tower stands.
- FR-10: the Level 3 whiteout reduces visibility through `snapshot.visibilityFactor`.
- FR-08: cook, builder, stoker and gatherer each change sim state. A non-pausing role selector (`src/ui/workers.ts`) sends `ASSIGN_WORKER`. Before this, the browser had no way to assign roles.
- 7.1: the loading screen has a mute control.
- Validator: every registered level passes `validateLevel`, which now covers heaters.
- New tests: `tests/simulation/heaters-roles.test.ts`, `tests/simulation/persisted-refresh.test.ts`, `tests/content/registry-validate.test.ts`, `tests/integration/e2e-fixtures.test.ts`, `tests/unit/hud-level/workers-panel.test.ts`, `tests/unit/persist/shell-loading-mute.test.ts`. New Playwright specs: `tests/e2e/flow.spec.ts`, `tests/e2e/persistence.spec.ts`, `tests/e2e/level2.spec.ts`, with helpers in `tests/e2e/helpers/`. The Playwright specs were type-checked and listed but not run in Phase D, because running them starts the preview server.

## Final status (2026-12-29)

Phase A rows marked Missing or Partial above were closed in later phases and are covered by the passing runs below. The table above is the historical Phase A snapshot.

| FR / area | Final status | Evidence |
|---|---|---|
| FR-01 to FR-05, FR-07 | Done (all levels) | `npm test` 371 pass, e2e 21 pass |
| FR-06 build pads, FR-12 three levels | Done; Levels 1-3 completed in browser | `docs/evidence/p0/*-complete.png`, `tests/e2e/level2.spec.ts`, `level3.spec.ts` |
| FR-08 worker roles | Done; stoker, cook, builder, gatherer change sim state | `tests/simulation/heaters-roles.test.ts` |
| FR-09 heaters, FR-10 forecast and whiteout | Done | `tests/simulation/heaters-roles.test.ts`, Level 3 screenshots |
| FR-11, FR-13, 11.9 persistence | Done | `tests/e2e/persistence.spec.ts`, `persisted-refresh.test.ts` |
| 7.1 to 7.5 menus, HUD, completion | Done | `tests/e2e/flow.spec.ts`, `ux-flow.spec.ts` |
| 8 audio | Implemented (generated WebAudio); not listened to | `src/audio/` |
| Level validator 11.8 | Done; all levels validate | `tests/content/registry-validate.test.ts` |
| Responsive build | Done; 1,600 kB single chunk | `npm run build` exit 0 |

Open: label overlaps in Level 2/3 screenshots, phone-portrait-only Playwright project, no real-device check.
