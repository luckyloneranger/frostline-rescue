# Additive contract changes

Each change is optional or additive. Level 1 data, its tests and its checkpoint bytes are unchanged.

## Level 2 (owner level2-content, 2026-12-29)

Landed by level2-content because Level 2 cannot run without them. progression-persistence keeps ownership of these files and should not re-add them.

1. `ObjectiveDef` variant `{ type: 'meals', count }` (`src/contracts/level-schema.ts`). Satisfied when `camp.meals >= count` (`src/sim/systems/flow.ts`); progress shown in `src/sim/snapshot.ts`. Trigger: FR-12 "Prepare five meals".
2. `BuildPadDef.opensTiles?: Vec2[]` (`src/contracts/level-schema.ts`) and optional `GameState.openedTiles?: number[]` (`src/sim/state.ts`). Building the pad appends row-major tile indices (`src/sim/systems/base.ts`). `src/sim/open-tiles.ts#effectiveLevel` turns opened `'x'` tiles into `'.'` in `ctx.level` each step (`src/sim/sim.ts`), so movement, snow clearing and follower pathing all see the bridge. A missing field means none, so Level 1 state and checkpoints are byte-identical. Trigger: FR-12 "Repair the bridge".
3. Cook role consumed (`src/sim/systems/base.ts#stepCookJobs`): `cookMealSec` was not consumed before. A worker with role `cook` and a built kitchen turns 1 stored food into 1 meal every `cookMealSec`. No new event or snapshot field. Trigger: FR-08 and Level 2 meals.
4. Localisation keys for Level 2 added to `src/ui/strings.ts` (`level2.name`, `obj2.*`, `tut2.*`).

Not changed: `BuildingType` has no `bridge`. The bridge pad uses `building: 'shelter'` with `opensTiles` set; the renderer should draw any pad with `opensTiles` as a bridge.
Not needed yet: `heaters`, `whiteout` (Level 3). Landed in Phase D, see items 7-9.

## Phase C (owner ux-audio-controls, 2026-12-29)

5. `Sim.restore(checkpoint, retryCheckpoint?)` (`src/contracts/sim-api.ts`, `src/sim/sim.ts`). The optional second argument reinstates the pre-finale retry checkpoint after a refresh (FR-11). Omitting it behaves as before. Trigger: persisted checkpoint retry.
6. (Superseded by Phase D items 7-9.) Not changed at Phase C: `heaters` and `whiteout` contract fields. Whiteout is rendered from the level's own `weather.whiteout` flag by the UI (`src/ui/whiteout.ts`); the station heater has no sim effect yet (open issue for progression-persistence).

## Phase D (integrator, 2026-12-29)

7. `LevelData.heaters?: readonly HeaterDef[]` with `HeaterDef { id, x, y, requires }` (`src/contracts/level-schema.ts`). A heater is lit while all `requires` ids are met and the camp furnace is built and has fuel. It adds a warm zone with furnace level 1 radii (`src/sim/snapshot.ts#litHeaters`, used by `zoneAt` in `src/sim/systems/survival.ts` and the all-collapsed check in `src/sim/systems/flow.ts`) and burns furnace level 1 `burnPerSec` from the shared camp fuel (`stepFurnace`). No new state field: lit status is derived, so checkpoints of every level are unchanged. Trigger: FR-09 and Level 3 "keep both the main furnace and the station heater fuelled".
8. `WeatherTimelineDef.whiteout?: boolean` (`src/contracts/level-schema.ts`). Level 3 already set it by spreading; it is now typed. Trigger: FR-10 / Level 3 whiteout finale.
9. `SimSnapshot.heaters?: readonly HeaterSnapshot[]` (`{ id, position, lit, innerRadius, outerRadius }`) and `SimSnapshot.visibilityFactor?: number` (`src/contracts/snapshots.ts`, `src/sim/snapshot.ts`). Both are attached only for levels that use heaters or a whiteout, so Level 1 and Level 2 snapshots have no new keys. Visibility eases from 1 to 0.35 over the first 3 s of a whiteout blizzard; it is render-only. `src/ui/whiteout.ts` reads it, and `src/game/game-scene.ts` draws lit heater glows. Trigger: FR-09 rendering, FR-10.
10. Gatherer role consumed (`src/sim/systems/base.ts#stepGathererJobs`). `gathererTripSec` was not consumed before. A `gatherer` worker walks from its camp post to the nearest revealed node with stock within 6 tiles of camp and back over one trip, then moves 1 unit into camp storage (emits `ResourcesDeposited`). Gatherers on a trip skip post navigation. Assigning a role now also resets the worker's job timer. Trigger: FR-08 (each role changes sim state with a visible world action). Stoker, cook (item 3) and builder (existing confirm-time factor) were already consumed.
11. Not a contract change: worker role selector (`src/ui/workers.ts`, mounted in `src/app/bootstrap.ts`). Spec 5.10 requires a non-pausing role selector; without it the shipped game had no way to send `ASSIGN_WORKER`, so the Level 2 cook and meals objectives could not be completed in the browser.
12. Not a contract change: `src/content/validate-level.ts` now also checks heater ids, bounds, reachability and `requires` references and dependency cycles. All registered levels validate (`tests/content/registry-validate.test.ts`).
13. Not a contract change: a mute set on the loading screen is applied on top of the loaded settings and saved (`src/app/shell.ts`, `src/ui/screens.ts`). Trigger: spec 7.1.

## P1 audit and contracts (integrator, 2026-12-29)

All additive. `SAVE_SCHEMA_VERSION` and `STATE_SCHEMA_VERSION` stay 1. P0 saves and checkpoints load unchanged (`tests/unit/contracts/p1-contracts.test.ts`). Ownership and extension points: `docs/p1-matrix.md`.

14. `SettingsData` keys `reducedParticles`, `musicVolume`, `effectsVolume`, `haptics`, `locale`, `analyticsOptIn` with defaults `false`/`1`/`1`/`true`/`'en'`/`false` (`src/persist/schema.ts`). A P0 save without `reducedParticles` inherits `reducedMotion`, matching P0 behaviour. Volumes are clamped to 0..1; an invalid locale falls back to `en`. Trigger: FR-15, spec 5.2, 11.10.
15. `LevelSummaryStats` and optional `LevelRecord.lastSummary` / `bestSummary`, plus `validateSummary` (`src/persist/schema.ts`). A damaged summary is dropped without invalidating the profile. Trigger: P1 completion summaries, spec 7.5.
16. Sled: `SledDef`, `LevelData.sled?`, `SledBalance`, `BalanceConfig.sled?` (`src/contracts/level-schema.ts`); `SledState`, `PlayerState.sled?` (`src/sim/state.ts`); `SledSnapshot`, `SimSnapshot.sled?` (`src/contracts/snapshots.ts`); event `SledAttached` (`src/contracts/events.ts`). No level defines a sled yet, so no state, snapshot or checkpoint changes. Trigger: P1 "one additional mechanic", spec 6.
17. Telemetry contract `src/contracts/telemetry.ts` (exported from `src/contracts/index.ts`) and a no-op, disabled-by-default client `src/analytics/index.ts`. Trigger: P1 optional analytics, spec 11.10.
18. `RenderOptions.highContrast?` (`src/game/game-scene.ts`) and `AudioEngine.applySettings?` with `AudioSettings` (`src/audio/audio.ts`). Both optional; current implementations ignore or omit them.
19. `ScreenHandlers.renderLevels?` seam (`src/ui/screens.ts`): when set, it draws the level-select body; otherwise the P0 buttons render.
20. `src/app/bootstrap.ts` wiring: passes `reducedParticles || reducedMotion` and `highContrast` to the scene, calls `audio.applySettings?.(settings)` on load and after each settings change, creates the telemetry client and calls `track` / `observeEvents` / `setEnabled(analyticsOptIn)`. With analytics off and no particles toggle yet, behaviour is unchanged.

## P2 stage A (owner: product, FR-16 portable heater)

All additive and optional. `SAVE_SCHEMA_VERSION` and `STATE_SCHEMA_VERSION` stay 1. Levels 1-3 have no portable heaters, so their state, checkpoints and hashes are unchanged (`tests/unit/product/portable-heater.test.ts`).

21. `PortableHeaterDef`, `LevelData.portableHeaters?`, `PortableHeaterBalance`, `BalanceConfig.portableHeater?` (`src/contracts/level-schema.ts`). Separate from the fixed station `HeaterDef`. A heater has an authored spot, optional `requires` and optional `fuel` (coal units burned at `burnPerSec`); a placed heater lasts the shorter of `durationSec` and `fuel / burnPerSec`. Default tuning in `src/content/balance.ts`.
22. Events `PortableHeaterPicked`, `PortableHeaterPlaced`, `PortableHeaterExpired` (`src/contracts/events.ts`).
23. `PortableHeaterSnapshot`, `SimSnapshot.portableHeaters?` (`src/contracts/snapshots.ts`, `src/sim/snapshot.ts`), attached only when the level defines portable heaters and the balance tunes them.
24. Optional `GameState.portableHeaters?: PortableHeaterState[]` (`src/sim/state.ts`), created on first pickup. Logic in `src/sim/portable-heater.ts`, run from `stepPickups`. Pickup is walking onto it (one carried at a time); placement is `CONTEXT_ACTION` with `targetId` = heater id (`knownTarget` in `src/sim/actions.ts` accepts it). Placed heaters add warm zones in `zoneAt` and the all-collapsed check; they burn no camp fuel.
25. HUD: `HudLayout.heater` chip at `{x:100,y:652,w:190,h:44}` above the sled chip, `HudModel.heater`, and the context button becomes "Place heater" while one is carried. Strings `heater.*` in English and Spanish. Validator checks id, bounds, reachability, `requires` and `fuel`. World sprite reuses the `heater` art with a warm glow while placed.

## P2 stage A (owner: product, FR-17 environmental hazards)

All additive and optional. `SAVE_SCHEMA_VERSION` and `STATE_SCHEMA_VERSION` stay 1. Levels 1-3 define no hazards, so their state, checkpoints and hashes are unchanged (`tests/unit/product/hazards.test.ts`).

26. `FragileIceDef`, `AvalancheZoneDef`, `LevelData.fragileIce?`, `LevelData.avalancheZones?`, `HazardBalance`, `BalanceConfig.hazards?` (`src/contracts/level-schema.ts`). Default tuning in `src/content/balance.ts`: ice breaks on the 3rd crossing, 6 s avalanche warning, trigger radius 5 tiles, new snow depth 3, a buried player loses 10 condition.
27. Events `IceStageChanged` (`cracked` | `critical` | `broken`), `AvalancheWarning`, `AvalancheFell` (`src/contracts/events.ts`).
28. `HazardsSnapshot`, `SimSnapshot.hazards?` (`src/contracts/snapshots.ts`, `src/sim/snapshot.ts`), attached only when the level defines hazards and the balance tunes them.
29. Optional `GameState.hazards?: HazardState` (`src/sim/state.ts`), created the first time the player steps on ice or comes within the trigger radius of a zone. Logic in `src/sim/hazards.ts`, run from `stepPickups` after the portable heater. A crossing is leaving an ice tile, so a tile never breaks under the player; broken tiles are listed in `hazards.broken` and `effectiveLevel` (`src/sim/open-tiles.ts`, new optional third argument) turns them into water. The avalanche is one-shot: warning, then new snow on the zone's open tiles; a player still inside loses condition (never collapses from it).
30. HUD: `HudLayout.hazard` chip `{x:100,y:596,w:190,h:48}`, `HudModel.hazard`, strings `hazard.*` in English and Spanish. Icon, text and a border style per state, never colour alone. Sounds `ice-crack`, `ice-break`, `avalanche-warning`, `avalanche-fall` (`src/audio/plan.ts`) and matching warning cues (`src/game/effects.ts`). World render in `src/game/game-scene.ts#renderHazards` (crack lines, "!" glyph, hatched outline with countdown; no pulsing with reduced motion, no particles).
31. Validator (`src/content/validate-level.ts`): ids, bounds, ice on ground and not on the spawn, mandatory camp, entities and pads still reachable with all ice broken, zones are whole-tile rectangles clear of spawn, camp, entities, pads and heaters, and narrow enough to walk out of during the warning. Also lists the sled and heater events and the new hazard events as known tutorial events.

## P2 stage A (owner: product, frozen-coast biome and Level 4)

All additive and optional. `SAVE_SCHEMA_VERSION` and `STATE_SCHEMA_VERSION` stay 1. Levels 1-3 set no biome, so their look, state, checkpoints and hashes are unchanged.

32. `LevelData.biome?: string` (`src/contracts/level-schema.ts`). Render-only; the sim never reads it. Biome data in `src/content/biomes.ts`: `tundra` (default, all-white tints, the P1 look) and `frozen-coast` (ground and per-depth snow tints, three fixed-hash terrain variants `sea-ice` / `shingle` / `salt-drift`, a blue-grey storm overlay, stronger sideways wind on the streaks, lighter snowfall). Tints only, no new asset files, so the precache list is unchanged (77 files). The validator rejects an unknown biome id (`unknown-key`).
33. `RenderOptions.biome?: BiomeDef` (`src/game/game-scene.ts`), passed by `src/app/bootstrap.ts` from `biomeForLevel(level)`. High contrast still overrides the snow tints; reduced motion and reduced particles behave as before.
34. Level 4 "Driftwood Shore" (`src/data/level4.ts`, registered after Level 3 in `src/content/levels.ts`): frozen coast, 3 survivors, fragile-ice causeway, one avalanche zone on the long east passage, one portable heater unlocked by Furnace 2, severe 45 s storm. Strings `level4.name`, `l4.obj.*`, `tut4.*`, `levels.tagline.level-4` in English (`LEVEL_4_STRINGS`, joined in `src/i18n/catalog.ts`) and Spanish.

## P2 stage A summary (2026-12-29)

Schema fields added in stage A (items 21-34 above), all optional: `LevelData.portableHeaters?`, `LevelData.fragileIce?`, `LevelData.avalancheZones?`, `LevelData.biome?`, `BalanceConfig.portableHeater?`, `BalanceConfig.hazards?`, `GameState.portableHeaters?`, `GameState.hazards?`, `SimSnapshot.portableHeaters?`, `SimSnapshot.hazards?`, `RenderOptions.biome?`, `HudLayout.heater`, `HudLayout.hazard`, events `PortableHeaterPicked/Placed/Expired`, `IceStageChanged`, `AvalancheWarning`, `AvalancheFell`. `SAVE_SCHEMA_VERSION` and `STATE_SCHEMA_VERSION` stay 1. Levels 1-3 define none of them, so their state, snapshot, checkpoint and replay hashes are unchanged. Verified by `tests/unit/product/portable-heater.test.ts` and `hazards.test.ts`.

35. HUD layout (no schema change): the sled chip at y 704, heater chip at y 652 and hazard chip at y 596 are stacked and stay inside 390x844 in English and Spanish. Trigger: P1 gap "sled HUD clipped" (`tests/e2e/hud-fit.spec.ts`).


## Rope loop and 3D levels

All additive and optional. `SAVE_SCHEMA_VERSION` and `STATE_SCHEMA_VERSION` stay 1. Levels without `rope` keep their state, checkpoints and hashes (`tests/unit/rope3d/rope.test.ts`).

36. `LevelData.rope?: { x, y }` (`src/contracts/level-schema.ts`): the post the player's rope is tied to. Levels 1 to 4 set it.
37. Event `SnowRoped { tiles }` (`src/contracts/events.ts`) and `SimSnapshot.rope?` with the post and the flat x, y trail (`src/contracts/snapshots.ts`).
38. Optional `player.rope` state (`src/sim/state.ts`), checked on load. Logic in `src/sim/rope.ts`, run between snow clearing and reveals: crossing the trail, or bringing it back to camp, clears every open snow tile inside the loop. The rope holds 120 points; retracing a path clears nothing.
39. Level 1 gains three optional survivors (`survivor-tomas`, `survivor-sanna`, `survivor-okko`). The mandatory path and its resource budget are unchanged.
40. `src/render3d/` draws every level in 3D from the same snapshots and events as the 2D scene. The camera is turned by 0.3 rad, so `screenToWorld` turns MOVE input by the same angle before it reaches the sim. If WebGL is unavailable, or with `?view=2d`, the 2D scene opens instead. The 2D scene does not draw the rope.
41. HUD: `computeLayout` takes an optional `counterRows`, so the supplies panel grows when many supplies are held. Supply letters are covered by their icons. The whiteout veil sits behind the HUD panels and leaves the middle of the screen clearer.
42. `src/render3d/motion.ts` keeps the last two sim steps for blending, so the view must receive every step through `ingestStep`. It also picks the quality level from frame times, and returns to full quality when the screen itself is capped (for example by a phone's battery saver).
43. Workers: `SurvivorSnapshot.work` (only for status `worker`) says what the worker faces and carries, whether they are at their spot, and why they are idle (`WorkerIdleReason`). `src/sim/worker-jobs.ts` works it out. The stoker walks between a coal pile and the furnace, the cook stands at the kitchen pot, and the gatherer carries goods home. Job rates are unchanged. New behaviour: a builder walks to an unlocked, affordable pad within 6 tiles of camp and starts it without the player, spending the stored supplies.

## Hints, rope payoff and saved maps (2026-12-30)

All additive and optional.

- `src/sim/tutorial.ts` runs `LevelData.tutorials` (it was authored but never shown). `TutorialTriggerDef.requires?` holds a hint back until pads or objectives are done. Hints no longer pause the storm countdown. The HUD shows the newest hint for at most 20 seconds.
- `src/content/rope-feel.ts` grades a rope loop as small, big (10 tiles) or huge (24). Sound and picture both read it; the rules of the game do not.
- Survivor recovery is counted once, in `stepFollowers`, so it takes `rescue.recoverySec`. `stepWorkerNavigation` is gone.
- `RunData.map?` stamps a saved run with the map it was made on (`src/persist/level-fit.ts`). A run from an older map is dropped at start-up with a notice.

## Endings other than the storm (2026-12-30)

- `LevelData.finale?` (`src/contracts/level-schema.ts`): `wolves`, `rescue` or `sled`. Absent means the level ends in the storm as before, with byte-identical state. Rules in `src/sim/finale.ts` and `src/sim/raid.ts`, tuning in `BalanceConfig.finale`, looks in `src/render3d/finale.ts`.
- While one runs, `weather.stage` is `'finale'` and `phase` stays `'blizzard'`, so pausing, saving and the retry checkpoint work unchanged. The cold, the furnace and the gusts behave as in calm weather.
- `SimSnapshot.finale?`, events `FinaleStarted`, `FinaleWon`, `WolfPackArrived`, `FireRaided`, and failure reasons `pack-won`, `left-behind`, `swept`.
- `withStorm(level)` gives the same level with the plain storm. Daily challenges use it, because they change the storm itself.
