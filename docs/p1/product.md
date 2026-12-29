# P1 product: level select, completion summary and sled

Owner: product. Spec 6, 7.1, 7.5; P1-3 and P1-6 in `docs/p1-matrix.md`.

## Level-select cards (P1-3)

- `src/ui/level-select.ts` renders one `<button>` card per level through the existing `ScreenHandlers.renderLevels` seam (screens still draws the title and Back). Test ids `level-<id>` and the P0 `(done)`/`(locked)` suffix are kept, so existing e2e tests pass unchanged.
- Each card shows: level number, name, a one-line identity tagline, and for completed levels the best rescued count, best completion time, optional caches, camp condition and the best run's highlight. Locked cards say which level to finish first. Open levels say "Not cleared yet". A P0 save (best time, no summary) shows the time and "Play again to record your best run". Unlocked levels with a sled get a short note.
- Layout: stacked on phones; a responsive grid at 720 px wide and above.
- `LevelRow` gained optional `number`, `record`, `previousName` and `hasSled`; `ShellDeps.levelHasSled` is optional.

## Completion summary (P1-3)

- `src/ui/summary.ts` (pure): `summaryStats` builds `LevelSummaryStats` from the final snapshot and the HUD tracker's collapse count; `summaryRows`, `campCondition` (Blazing >= 60% fuel, Steady >= 30%, Low > 0, Down to embers), `highlightKey` (all optional caches > sled used > no collapse > blazing fire > default), `personalBestNote` ("First clear!", "New best time!", or the standing best), `summaryButtons` (Next when unlocked, Replay, Level select, in that order).
- The completion dialog (`src/ui/hud.ts`) shows the four rows, the highlight, the note and the three actions as large stacked buttons (Next is primary). The P0 `stats` list stays in the model for compatibility.
- Persistence: `recordCompletion(profile, id, ticks, summary?)` stores `lastSummary` and `bestSummary` (better = more rescued, then more caches, then faster). `LevelSummaryStats.sledUsed?` is a new optional field; anything but `true` is dropped on load. Save schema version is still 1.

## Sled (P1-6)

- Data: `LEVEL_2.sled` at (1.5, 23.5), available after Workshop 1; `LEVEL_3.sled` at (12.5, 25.5), available after Furnace 1. Both sit on cleared ground near camp, on tiles the scripted completions never touch.
- Balance (`DEFAULT_BALANCE.sled`): capacity +6, turn rate PI rad/s (a U-turn takes 1 s), speed x0.9.
- Sim (`src/sim/sled.ts`, called from `stepMovement` and `stepPickups`): walking within 0.75 tiles attaches the sled (emits `SledAttached` once; capacity applies the same step). While attached the travel heading turns toward the joystick at most `turnRate * dt` per step, and speed eases down to 25% while the heading is 90 degrees or more off the intent, so a hard reversal is a tight, slow pivot instead of a wide loop. The shovel faces the travel heading. The sled stays attached for the rest of the run (restart clears it; checkpoint retry restores whatever the checkpoint had).
- Additive state: `player.sled` is created only on attach. Runs that never touch the sled, and every Level 1 run, keep byte-identical state, checkpoints and hashes. `state.player.capacity` keeps the base value; the bonus is added on top (snapshot `player.capacity` includes it). P0 saves of Levels 2 and 3 load with the sled parked.
- Validator: sled id joins the duplicate-id check; position must be in bounds, on walkable ground and reachable; `requires` must name known pads or objectives.
- Presentation: art renders `snapshot.sled` (existing `sled` texture); audio plays the existing `sled` cue on `SledAttached`; the HUD shows a chip with the sled icon ("Walk onto the sled to carry more" within 4 tiles, "Sled +6" while attached) and an aria-live announcement.

## Strings

All new user-facing text is in `src/content/product-strings.ts` (`PRODUCT_STRINGS_EN`, `pt()` with `{placeholders}`), registered through `registerStrings`. It also replaces the former literals in `src/ui/workers.ts`, `src/app/shell.ts` notices and the bootstrap pause and completion buttons.

## Tests and evidence

- `tests/unit/product/sled.test.ts`: attach and capacity, turn-rate limit (fixed and random inputs), pivot speed, speed factor, determinism, attached-sled checkpoint round trip, P0 save compatibility, validator, and Levels 2 and 3 completed both without the sled (never attached) and with it attached as soon as it becomes available.
- `tests/unit/product/summary.test.ts`: stats, camp condition, highlight order, rows, notes, button order, best/last persistence, envelope round trip, card models, strings, and fake-DOM rendering of cards, dialog and sled chip.
- Screenshots: `docs/p1/product-shots/` (summary and level select on phone and desktop, sled hint and attached sled in Level 2).
