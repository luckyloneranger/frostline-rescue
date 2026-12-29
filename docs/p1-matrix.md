# P1 requirement matrix and workstream ownership (audit, 2026-12-29)

Source: `docs/frostline-rescue-spec.md` section 14 "P1 — Strong first release", FR-14 and FR-15 (section 10), and the spec text each item depends on (5.2 Accessibility, 8 Audio, 7.5, 11.9, 11.10, 13 browser test 10). Compared against `src/`, `tests/` and `docs/`.

## Baseline (before any P1 change)

| Check | Command | Result | Log |
|---|---|---|---|
| Typecheck | `npm run typecheck` | pass | `docs/logs/p1-baseline-typecheck.log` |
| Unit, simulation, content, integration | `npm test` | 35 files, 371 tests pass | `docs/logs/p1-baseline-test.log` |
| Build | `npx vite build` | pass, one JS chunk 1,600 kB (377 kB gzip) | `docs/logs/p1-baseline-build.log` |

After the additive contract changes below:

| Check | Result | Log |
|---|---|---|
| typecheck + `npm test` + `npm run build` | pass, 36 files, 382 tests | `docs/logs/p1-contracts-check.log` |
| `PW_CHANNEL=chrome npx playwright test` (127.0.0.1:4173) | 21/21 pass | `docs/logs/p1-baseline-e2e.log` (run after the contract changes; e2e was not run before them) |

## Matrix

Status: Missing, Partial or Done (updated 2026-12-29 after P1 integration; Done only with an evidence path). The "Missing" column is the original audit text and is kept for history.

| ID | Requirement | Status | Current source | Current tests / evidence | Missing | Owner |
|---|---|---|---|---|---|---|
| P1-1 / FR-14 | Installable and offline PWA. Acceptance: reloading all shipped levels works in browser offline mode; browser test 10 "load after the service worker is installed with network disabled". | Done. Evidence: `tests/e2e/offline.spec.ts` (offline reload of title and Levels 1-3, manifest), `docs/logs/p1-final-e2e.log`, `docs/logs/p1-final-b.log` (77 precached files), `docs/p1/pwa.md` | None. `index.html` has no manifest link; no service worker; `src/main.ts` only boots. | None | Web app manifest, icons, same-origin service worker that precaches the built `dist/` (JS, `assets/*.png`), registration in production builds only, offline e2e for Levels 1-3, install prompt behaviour that never appears before gameplay (spec 7.1). | pwa |
| P1-2a | Production art pass. | Done for world art. Evidence: `docs/evidence/p1/*-level-1-play.png`, `*-level-2-play.png`, `*-level-3-play.png`, `docs/p1/art-contact-sheet.png`, `docs/asset-provenance.md`. Gaps in `docs/p1/art.md` (rocks/water/debris not drawable, bridge found by pad id) | `public/assets/*.png` (16 generated placeholders), `tools/gen-placeholder-assets.py`, `src/game/render-config.ts` (ASSETS map), `src/game/game-scene.ts`, `src/game/effects.ts` | `docs/evidence/p0/*.png`, `docs/evidence/screenshots/` | Production sprites per `docs/visual-direction.md`; no kitchen, signal tower, heater, bridge or sled sprites (drawn as shapes or reused); required animation set (spec 8) not complete; spec says placeholders live under `src/assets/placeholder/` but they are in `public/assets/`. High-contrast world rendering (`RenderOptions.highContrast`, contract ready). | art |
| P1-2b | Complete audio pass. | Done (automated checks only; not listened to). Evidence: `tests/unit/audio/`, `docs/logs/p1-final-t.log`, `docs/p1/audio.md` | `src/audio/plan.ts` (8 one-shots: shovel, 4 pickups, rescue, low-fuel, complete), `src/audio/audio.ts` (Web Audio, wind and furnace loops, master mute) | `tests/unit/audio/plan.test.ts` | Music layer and short musical lift (rescue/complete exist as tones), layered wind by weather stage, shovel variation, separate music and effects buses wired to `musicVolume`/`effectsVolume` (contract ready: `AudioEngine.applySettings?`), haptics on cues honouring `haptics`. | audio |
| P1-3 | Improved level select and completion summaries. | Done. Evidence: `docs/evidence/p1/phone-390x844-level-select.png`, `docs/evidence/p1/desktop-1280x800-level-select.png`, `docs/evidence/p1/*-completion-summary.png` | Level select: `src/ui/screens.ts#showLevels` (one button per level, "(done)/(locked)"). Completion: `src/ui/hud.ts` (survivors, time, caches, fuel, highlight; keys `won.*`), `src/persist/progression.ts` (`bestTicks`, `completions`, `checkpointRetries`). | `tests/unit/hud-level/*`, `tests/unit/persist/progression.test.ts`, `docs/evidence/p0/*level-select*.png`, `*-complete.png` | Level cards with best time and last/best summary, persisted summary stats (contract ready: `LevelRecord.lastSummary` / `bestSummary`, `LevelSummaryStats`), collapse count, renderer seam `ScreenHandlers.renderLevels` (ready). | product |
| P1-4a | More accessibility options. | Done. Evidence: `docs/evidence/p1/*-settings-en.png`, `tests/e2e/p1-acceptance.spec.ts` (FR-15 test), `docs/logs/p1-final-e2e.log` | `src/ui/screens.ts#showSettings` (mute, reduce motion, high contrast, text size, tutorials), `src/game/camera.ts` (reduced motion), `src/game/game-scene.ts` (prefers-reduced-motion) | `tests/unit/hud-level/shell-flow.test.ts`, `tests/e2e/ux-flow.spec.ts`, `tests/e2e/flow.spec.ts` (keyboard-only) | Spec 5.2 MUST items still absent in UI: reduced particles separate from motion, separate music/effects volume, haptic disable (all contract ready as settings keys). | access_i18n |
| P1-4b | Localisation framework. | Done (Spanish). Evidence: `docs/evidence/p1/*-settings-es.png`, `tests/e2e/p1-acceptance.spec.ts` (Spanish test: title, settings, HUD, pause), `tests/unit/access-i18n/a11y.test.ts`. Browser check does not cover complete/failure screens | `src/ui/strings.ts` (`STRINGS_EN`, `t()`, `registerStrings()`), level keys in `src/content/level3.ts` | `tests/unit/hud-level/level1.test.ts` (word counts) | Locale tables and switching, `locale` setting UI (key ready, default `en`), fallback to English, hard-coded English in `src/ui/screens.ts` (10 literals), `src/ui/hud.ts` (3), `src/ui/workers.ts` (2), `src/app/bootstrap.ts` (button labels), validator for unknown keys (spec 11.8). | access_i18n (framework), each owner moves its own literals to keys |
| P1-5 | Optional privacy-safe analytics. | Done. Evidence: `tests/e2e/p1-acceptance.spec.ts` (off by default, no network requests when on), `docs/p1/analytics.md`, `docs/logs/p1-final-e2e.log` | `src/contracts/telemetry.ts` (event union, `TelemetrySink`, `TelemetryClient`), `src/analytics/index.ts` (no-op, disabled by default), wired in `src/app/bootstrap.ts` | `tests/unit/contracts/p1-contracts.test.ts` (disabled by default) | Spec 11.10 events derived from domain events (first move/clear/rescue/build, failure reason, tutorial completion, retry count, input type, perf tier), opt-in UI (`analyticsOptIn` key ready; UI by access_i18n), local-only sink (no runtime network requests allowed), privacy note. | analytics |
| P1-6 | One additional mechanic: sled (raises capacity, reduces turning speed; spec 6). Portable heater is FR-16 P2 and out of scope. | Done. Evidence: `docs/evidence/p1/phone-390x844-sled.png`, `docs/evidence/p1/desktop-1280x800-sled.png`, `tests/e2e/p1-acceptance.spec.ts` (sled test injects a built Workshop 1) | `LevelData.sled?`, `SledDef`, `BalanceConfig.sled?`, `SledBalance` (`src/contracts/level-schema.ts`); `PlayerState.sled?`, `SledState` (`src/sim/state.ts`); `SimSnapshot.sled?`, `SledSnapshot` (`src/contracts/snapshots.ts`); event `SledAttached` (`src/contracts/events.ts`) | `tests/unit/contracts/p1-contracts.test.ts` (no level has sled data in state, checkpoint or snapshot) | Sim system (attach, capacity bonus, turn-rate limit, speed factor), balance values, placement in level data off the mandatory path, HUD hint, rendering (art), determinism and replay tests. | product (sim, data), art (sprite) |
| FR-15 | Reduce motion, particles and audio independently; settings apply immediately and survive reload. | Done. Evidence: `tests/e2e/p1-acceptance.spec.ts` (each setting applies at once and survives reload), `docs/logs/p1-final-e2e.log` | `SettingsData.reducedMotion`, `muted` persisted; `reducedParticles`, `musicVolume`, `effectsVolume` added (`src/persist/schema.ts`); `src/app/bootstrap.ts` passes `reducedParticles` to the scene | `tests/unit/contracts/p1-contracts.test.ts` (defaults, P0 save migration, round-trip) | Settings UI toggles and sliders (access_i18n), audio buses (audio), drop the interim `reducedParticles \|\| reducedMotion` in bootstrap once the particles toggle ships (product), e2e that each setting applies immediately and survives reload (tests). | access_i18n, audio, product, tests |

## Milestone status

- P0: complete and unchanged. Three levels, deterministic sim, local saves; all unit and e2e suites pass.
- P1 audit and contracts: done (this document, `docs/contract-changes.md` items 14-20, `docs/milestone-status.json` phase `p1-audit-contracts`).
- P1 implementation: done (2026-12-29). Every matrix row is Done with an evidence path; known gaps are listed under "Remaining P1 gaps". Final run: typecheck pass, `npm test` 52 files / 685 tests, `PW_CHANNEL=chrome npm run test:e2e` 27 passed, build pass with 77 precached files (`docs/logs/p1-final-*.log`). Evidence: `docs/evidence/p1/` (capture script `tools/evidence/capture-p1.spec.ts`).
- Out of scope: usability-review swarm and all P2 items (level editor, daily challenge, biomes, Capacitor, cosmetic shop, cloud saves, portable heater FR-16).

## Remaining P1 gaps

- Audio was not listened to; only its plan and wiring are tested.
- The sled browser test and evidence inject a checkpoint with Workshop 1 built; no browser test plays through the build.
- The Spanish browser test does not cover the level-complete or failure screens (the unit a11y test does).
- The flow recording injects the scripted bot's won state after a few seconds of real input; it is not a full manual playthrough.
- Art: rocks, water and debris are not in `SimSnapshot`; the bridge is found by pad id. The collision layer and bridge flag are deferred to P2.
- Phone 390x844 in Level 2: the "LOCKED" pad label and an "L..." label at the right edge are cut off by the viewport (`docs/evidence/p1/phone-390x844-sled.png`).
- FIXED in P2 stage A: the sled HUD chip now fits at 390x844 in English and Spanish (`tests/e2e/hud-fit.spec.ts`, layout in `src/ui/layout.ts`). The world pad labels in the line above are not covered by this fix.
- The single JS chunk (1,661 kB, 396 kB gzip) still triggers the Vite chunk-size warning. No real-device touch test; Chrome only.

## Shared contracts

| Contract | Files | Owner | Rule |
|---|---|---|---|
| Simulation state, actions, events, snapshots, level and balance schema | `src/contracts/**` (integrator only), `src/sim/state.ts` (product, additive only) | integrator / product | Additive optional fields only. An absent field must leave every P0 checkpoint byte-identical (the serializer drops `undefined`). |
| Save schema (profile, run, envelope) | `src/persist/schema.ts` | product | `SAVE_SCHEMA_VERSION` stays 1. New fields are optional and validated; a damaged optional field is dropped, never fails the save. |
| Settings schema | `src/persist/schema.ts` (`SettingsData`, `DEFAULT_SETTINGS`, `validateSettings`) | product (file), access_i18n (UI for the keys) | Every key has a default; P0 saves load (tested). New keys go through a contract request to product. |
| Telemetry | `src/contracts/telemetry.ts` | integrator; implementation in `src/analytics/**` | Disabled unless `analyticsOptIn`; no PII; no network sink. |
| Strings | `src/ui/strings.ts` (`t`, `registerStrings`) | access_i18n | Signatures stay. Other owners register prefixed keys from their own modules. |

## Extension points per workstream

- pwa: no shared contract changes needed. Registers the service worker from `src/main.ts`. Strings under `pwa.*`.
- art: reads `SimSnapshot.sled` and `RenderOptions.highContrast?` (added). New textures via `src/game/render-config.ts#ASSETS`. Must keep `RenderOptions.reducedMotion` / `reducedParticles` behaviour.
- audio: implements `AudioEngine.applySettings?(AudioSettings)` (added; called by bootstrap on load and every settings change) using `muted`, `musicVolume`, `effectsVolume`, `haptics`. Subscribes to `CUE_EVENT` or snapshot events for haptics. Strings under `audio.*`.
- analytics: implements `createTelemetry()` in `src/analytics/index.ts` with the existing signature; bootstrap already calls `track(level_start)`, `track(setting_changed)`, `observeEvents(levelId, events)` and `setEnabled(analyticsOptIn)`. Strings under `analytics.*`.
- product: `LevelData.sled`, `BalanceConfig.sled`, `PlayerState.sled`, `SimSnapshot.sled`, `SledAttached`; `LevelRecord.lastSummary` / `bestSummary` (`LevelSummaryStats`); `ScreenHandlers.renderLevels` seam for the level-select body; may add optional `LevelRow` fields in `src/app/shell.ts`. Strings under `levels.*`, `summary.*`, `sled.*`.
- access_i18n: settings keys `reducedParticles`, `musicVolume`, `effectsVolume`, `haptics`, `locale`, `analyticsOptIn`; may add an optional `locale` parameter to `registerStrings`. Strings under `settings.*`, `a11y.*`.
- tests: `tests/unit/contracts/p1-contracts.test.ts` guards the contracts; new P1 acceptance e2e goes in `tests/e2e/p1-*.spec.ts`.

## File ownership (non-overlapping)

Unlisted files are integrator-owned (`src/contracts/**`, `docs/contract-changes.md`, `docs/milestone-status.json`, this file, `package.json`, `tsconfig.json`). A workstream that needs a file it does not own makes the smallest additive change and reports it in `docs/contract-requests/p1-<workstream>.md`.

- pwa: `src/pwa/**`, `src/main.ts`, `index.html`, `vite.config.ts` (keep `127.0.0.1` binds), `public/manifest.webmanifest`, `public/icons/**`, `public/sw.js`, `tools/pwa/**`, `tests/unit/pwa/**`, `tests/e2e/offline.spec.ts`, `docs/p1/pwa.md`
- art: `public/assets/**`, `src/assets/**`, `src/game/**`, `src/render/**`, `tools/gen-placeholder-assets.py`, `tools/art/**`, `tests/unit/art/**`, `docs/p1/art.md`
- audio: `src/audio/**`, `tests/unit/audio/**`, `docs/p1/audio.md`
- analytics: `src/analytics/**`, `tests/unit/analytics/**`, `docs/p1/analytics.md`
- product: `src/app/bootstrap.ts`, `src/app/shell.ts`, `src/app/session.ts`, `src/app/fixed-step-runner.ts`, `src/ui/hud.ts`, `src/ui/hud-model.ts`, `src/ui/workers.ts`, `src/ui/layout.ts`, `src/ui/whiteout.ts`, `src/ui/level-select.ts`, `src/ui/summary.ts`, `src/persist/**`, `src/sim/**` (additive-only changes to `src/sim/state.ts` types), `src/content/**`, `src/data/**`, `tests/unit/product/**`, `docs/p1/product.md`
- access_i18n: `src/ui/screens.ts`, `src/ui/strings.ts`, `src/ui/settings.ts`, `src/i18n/**`, `src/input/**`, `tests/unit/access-i18n/**`, `docs/p1/access-i18n.md`
- tests: `tests/e2e/boot.spec.ts`, `tests/e2e/flow.spec.ts`, `tests/e2e/level2.spec.ts`, `tests/e2e/level3.spec.ts`, `tests/e2e/persistence.spec.ts`, `tests/e2e/smoke.spec.ts`, `tests/e2e/ux-flow.spec.ts`, `tests/e2e/helpers/**`, `tests/e2e/p1-*.spec.ts`, `tests/integration/**`, `tests/simulation/**`, `tests/content/**`, `tests/unit/contracts/**`, `tests/unit/hud-level/**`, `tests/unit/persist/**`, `tests/unit/render-input/**`, `tests/unit/survival/**`, `tests/unit/terrain-resources/**`, `tests/unit/base-flow/**`, `tests/unit/sim-purity.test.ts`, `tests/unit/fixed-step-runner.test.ts`, `playwright.config.ts`, `vitest.config.ts`, `tools/evidence/**`, `tools/verify-browser.mjs`, `tools/verify-usability-fixes.mjs`, `tools/bot-entry.ts`, `tools/bot.bundle.js`, `docs/evidence/**`, `docs/logs/**`, `docs/p1/tests.md`

## Coordination notes

- The sled must stay off every mandatory path. If product adds a sled to an existing level, all existing playthrough, determinism and golden-hash tests must pass unchanged; only the tests owner may update a fixture, and must say why.
- Bootstrap still treats reduced motion as also reducing particles (`reducedParticles || reducedMotion`). Product removes the `|| reducedMotion` in the same change set in which access_i18n ships the separate particles toggle.
- Hard-coded English in product-owned files (`src/ui/hud.ts`, `src/ui/workers.ts`, `src/app/bootstrap.ts`) moves to `t()` keys in product's change; access_i18n supplies the framework and the `en` table.
- Any service worker must be same-origin, register only in production builds, and add no CDN, font or runtime network request. Dev and preview stay on `127.0.0.1` with `strictPort`.
