# Implementation notes

## CONTRACTS-FROZEN

`src/contracts/` is frozen as of the foundation step (2026-12-29). **Only the integrator may change
files in `src/contracts/`.** Module owners consume these types but never edit them. To propose a
change, send the integrator the failing use case and the smallest required change (spec 15).

Also integrator-owned: root config (`package.json`, `tsconfig.json`, `vite.config.ts`,
`vitest.config.ts`, `playwright.config.ts`), `src/sim/sim.ts`, `src/sim/state.ts`,
`src/sim/serialization.ts`, `src/sim/context.ts`, `src/sim/actions.ts`, `src/sim/snapshot.ts`,
`src/sim/systems/index.ts` (update order), `src/app/**`, `src/main.ts`, `index.html`.
Owners needing a new GameState field ask the integrator.

## Module ownership (stub files created; keep exported names and signatures)

| Owner | Files |
|---|---|
| sim-terrain-resources | `src/sim/systems/terrain-resources.ts` (movement/collision, snow clearing, reveal, pickups), `tests/simulation/terrain-*.test.ts` |
| sim-survival | `src/sim/systems/survival.ts` (rescue/followers, furnace & warmth, weather & drift, condition), `tests/simulation/survival-*.test.ts` |
| sim-base-flow | `src/sim/systems/base-flow.ts` (deposits, build pads, workers, objectives/failure/completion, checkpoint request), `tests/simulation/base-flow-*.test.ts` |
| phaser-render-input | `src/render/**`, `src/input/**`, renderer tests |
| hud-ui-leveldata | `src/ui/**`, `src/content/**` (balance + Level 1 data), `tests/content/**` |

## Rules

- `src/sim/` and `src/contracts/` import nothing outside themselves (no Phaser, DOM, `Date`,
  `Math.random`, `performance.now`, timers). Randomness: `ctx.rng` (seeded mulberry32, state in
  `GameState.rngState`). Enforced by `tests/unit/sim-purity.test.ts`.
- Systems are `(state, ctx) => void`, run in the spec 11.3 order from `src/sim/systems/index.ts`.
  They emit events via `ctx.emit`, read non-core actions (INTERACT, BUILD, CONTEXT_ACTION,
  ASSIGN_WORKER) from `ctx.actions`, and call `ctx.requestCheckpoint()` right before the finale.
- The core handles MOVE/STOP_MOVE/PAUSE/RESUME/RETRY_FROM_CHECKPOINT/RESTART_LEVEL. Paused, won and
  failed phases do not advance ticks. Retry/restart consume their step and drop other queued actions.
- Checkpoints use the canonical serializer (`src/sim/serialization.ts`, sorted keys, FNV-1a hash).
- All servers bind to 127.0.0.1 (vite server/preview host, npm scripts, Playwright webServer).

## Deviations from spec 11.4 layout (per swarm brief)

- Simulation lives in `src/sim/` (spec shows `src/game/sim/`); renderer/input in `src/render/`, `src/input/`.
- Placeholder assets live in `public/assets/` (spec suggests `src/assets/placeholder/`) so Phaser loads them by URL.
- `src/content/level1.ts` is a tiny placeholder boot level; hud-ui-leveldata replaces it with the authored Level 1.

## Integration (2026-12-29)

Wiring decisions made by the integrator (no change to `src/contracts/` was needed):

- `src/sim/systems/terrain-resources.ts` and `base-flow.ts` now re-export the real systems from `terrain.ts`, `resources.ts`, `base.ts`, `flow.ts`.
- `src/content/level1.ts` re-exports `LEVEL_1` from `src/data/level1.ts` (authored level). Balance stays in `src/content/balance.ts`.
- **Weather ownership:** `stepWeather` (survival) owns forecast, blizzard, drift and the pre-finale checkpoint. The integrated objectives step is `stepObjectivesNoTimeline` (flow.ts) so the countdown does not run at double speed. The standalone `stepObjectives` still drives the timeline for base-flow unit tests.
- **Furnace seed fuel:** a newly built furnace starts with 2 fuel (`FURNACE_SEED_FUEL` in `base.ts`). Without it the 5 s shrink collapsed the warm zone right after building and the rescue could not complete. Further coal comes from the player (CONTEXT_ACTION on the furnace pad) or the Stoker.
- **`SurvivorRecovered`:** survival converts resting survivors to workers before base-flow runs, so it now emits the event (tutorial and HUD depend on it).
- `tests/unit/sim-purity.test.ts` resolves import paths, so `../../contracts` from `src/sim/systems/` is accepted.
- `bootstrap.ts` passes every stepped snapshot to `scene.ingestStep`, gives the HUD a dispatcher (retry, restart, pause, start storm), and feeds the input adapter a pause hint.
- Playwright config unchanged; `index.html` has an empty favicon to avoid a 404 console error.

Tests added: `tests/integration/playthrough.test.ts` (scripted full Level 1 win from snapshots only, determinism with action-log replay, furnace-out failure and byte-identical checkpoint retry) using `tests/integration/autoplay.ts`; `tests/e2e/smoke.spec.ts` (keyboard, pointer joystick, HUD, pause/resume in Chrome).

Known gaps: the HUD "contextual" furnace feed button is not verified in a browser; Level 1 data has no pre-rescued starting companion (the single survivor becomes the one visible worker after rescue); audio is not implemented; the 4 contract-request items about tutorial pause of the forecast and `SurvivorState.rescued` are left as is.

## Usability-review critical fixes (2026-12-29)

Source: `docs/evidence/usability-review.md` (three critical findings). No change to `src/contracts/`.

- **Camp area never shrinks below the campfire.** New `campRadius()` in `src/sim/snapshot.ts` = max(furnace inner radius, level-0 campfire inner radius 1.5). Deposits, furnace feeding (`playerInInnerZone` in `base.ts`), follower arrival (`survival.ts`) and resting-to-worker use it, so a cold (0%) furnace still accepts carried supplies and still registers a rescue. Warmth/condition zones (`zoneAt`, `warmRadii`) are unchanged: a cold furnace still gives no warmth and still fails the blizzard.
- **Refuelling.** At camp, stored coal tops the furnace up one coal per tick while fuel is at or below 15% (`AUTO_REFUEL_RATIO`), so deposited coal relights a cold furnace without any button and only small amounts are taken from storage. A `CONTEXT_ACTION` with no target (tap/Space/Enter) at camp now also adds all stored coal that fits (previously it needed a furnace pad target that no UI emitted).
- **Burn rate.** Furnace 1 `burnPerSec` 0.05 -> 0.025 in `src/content/balance.ts` (placeholder value; the blizzard multiplier still doubles it). The seeded 2 fuel now lasts ~80 s instead of ~40 s.
- **Explanations.** Fuel readout appends "Bring coal to the fire" when low or out (`hud-model.ts`, `strings.ts`); the counters panel grows to 76 px and pause moves to y 108 while the hint shows (`layout.ts`). The rescue objective reads "Find the survivor, lead them to the fire".
- Tests: `tests/integration/usability-fixes.test.ts` (one or more regression tests per finding); `base-flow.test.ts` objective-order test now lights the furnace so auto-refuel does not take the stored coal; HUD label expectation updated.
- Rendered check: `tools/verify-usability-fixes.mjs` (Chrome, 390x844 touch and 1280x800) -> `docs/evidence/usability-fixes/`.

## P0 verification (2026-12-29)

All three levels (First Flame, Buried Road, Silent Station) are registered, selectable and completable in the browser. Existing Level 1 data, the deterministic simulation, the top-down diorama look, placeholder assets and 127.0.0.1-only servers are unchanged. Additive contract changes are listed in `docs/contract-changes.md` (items 1-13; Level 1 snapshots and checkpoints are byte-identical).

Observed results:

- `npm run typecheck`: exit 0.
- `npm test`: 35 files, 371 tests, 0 failures.
- `PW_CHANNEL=chrome npm run test:e2e`: 21 passed, 0 failed. Specs: boot, smoke, flow, persistence, ux-flow, level2, level3. Only the `chromium-portrait` project (390x844) exists and ran.
- `npm run build`: exit 0; one JS chunk of about 1,600 kB (377 kB gzip).
- Rendered evidence at 390x844 and 1280x800 in `docs/evidence/p0/` (title, level select, camp and completion screens for each level, two multi-level recordings). Its report JSON lists no console errors, no off-host requests and no DOM overlaps.

## P1 verification (2026-12-29)

P1 shipped: offline PWA, production world art, music and effects audio, level-select cards and completion summaries, extra accessibility settings (FR-15), English/Spanish localisation, opt-in local-only analytics and the Level 2 sled. Status per item with evidence paths: `docs/p1-matrix.md`.

Observed results:

- `npm run typecheck`: exit 0.
- `npm test`: 52 files, 685 tests, 0 failures.
- `PW_CHANNEL=chrome npm run test:e2e`: 27 passed (23 earlier + 4 in `tests/e2e/p1-acceptance.spec.ts`).
- `npm run build`: exit 0; 77 files precached; one JS chunk of 1,661 kB (396 kB gzip).
- Evidence: `docs/evidence/p1/` screenshots at 390x844 and 1280x800, `p1-flow-title-to-level-1-complete-phone.webm`, `report-*.json` (no console errors, no off-host requests). Script: `tools/evidence/capture-p1.spec.ts`.
- Security sweep: no `0.0.0.0` bind (only a warning comment in `vite.config.ts`); no runtime requests to other origins (the service worker bypasses cross-origin requests; URLs in `dist/` are Phaser licence/author strings and SVG namespaces); no secrets in source or config (the `password` hits in `dist/` are Phaser XHR loader option names).

## Remaining limitations

- P1 gaps (audio not listened to, sled and recording use injected checkpoints, Spanish browser check stops at the pause menu, art collision layer deferred to P2, phone labels cut off at the right edge in Level 2): see "Remaining P1 gaps" in `docs/p1-matrix.md`.

- E2E ran in the phone portrait project only. Desktop 1280x800 was captured by the evidence script, not by a Playwright project.
- Visual defects seen in the evidence screenshots, not fixed here: in Level 3 the "4 wood + 2 coal" cost label and a neighbouring "LOCKED" label overlap (`phone-390x844-level-3.png`); in Levels 2 and 3 the "COOK" and "STOKER" worker labels overlap the camp (`phone-390x844-level-2-camp.png`). The DOM overlap check does not cover canvas text.
- Bundle size: fixed in P2 stage C (Phaser is now its own chunk, see the stage C section).
- Audio is generated WebAudio and was not listened to or verified by an automated test beyond unit tests of its plan.
- Not run: no usability-review swarm (out of scope), no real-device touch test, no browsers other than installed Google Chrome. Playwright without `PW_CHANNEL` needs `npx playwright install chromium`.
- Placeholder values (balance, art) are not tuned. Combat, deployment and accounts are not implemented by design. P2 features and the test-only purchase flow are done; live monetization is not (see `docs/release-report.md`).

## P2 stage B: level editor and daily challenge (2026-12-29)

Stage B adds the level editor (P2-1) and the daily challenge (P2-2). Capacitor, cosmetics and cloud saves are not started. The sim, `src/contracts/` and the level hashes of Levels 1-3 are unchanged.

**Editor model** (`src/editor/model.ts`): pure and immutable. Edits are commands on the existing `LevelData` schema, with bounded undo/redo (100 steps) and no clock, randomness or DOM. Patches cannot set `__proto__`, `constructor`, `prototype`, `id`, `kind` or `type`. Every command result is re-checked by `checkLevel`.

**Validation**: live validation uses the shipped `validateLevel`, plus a strict structural parser in `src/editor/io.ts`. Caps are in `src/editor/limits.ts` (grid 4-64, 4096 cells, 400 objects, 256-entry lists, 128-character strings, 999 amounts, 12 nesting levels, 256 KB). Errors are typed codes with i18n keys `editor.import.<code>`.

**Import/export**: `{ format: "frostline-rescue-level", formatVersion: 1, level }`. Size checks (file size, then UTF-16 length, then UTF-8 bytes) run before `JSON.parse`; then a scan applies the depth cap and rejects polluted keys and non-plain objects; unknown keys are rejected. Export uses a Blob URL, a temporary anchor, a revoke after 1 s and a file name limited to `[a-z0-9-]`.

**Drafts** (`src/editor/drafts.ts`): IndexedDB database `frostline-rescue-editor`, behind an injectable string backend. Each record has a size cap before parse and an allowed-key check, and its stored id must match its key. The level is re-validated on load. Corrupt records are listed as `corruptIds`, never thrown. Quota errors are typed. At most 50 drafts.

**Playtest**: runs the draft through the normal game with a playtest banner. It does not register the level or touch saved progress.

**Daily selection** (`src/daily/select.ts`, `pool.ts`): keyed only by the local calendar date `YYYY-MM-DD`. Challenge = pool[FNV-1a(`frostline-daily:<date>`) mod pool size]; seed = FNV-1a of the date and the challenge salt. The pool has 9 challenges. Each applies a modifier to a copy of an existing level, so registered levels and hashes do not change.

**History storage** (`src/daily/history.ts`): localStorage key `daily-history`, version 1, newest first, one entry per date, at most 60, plus the best run. Corrupt data gives empty history. Stored text over 64 KB is ignored before parse, and `challengeId` must match an id pattern.

**Pad label fix**: the "LOCKED" pad label no longer clips at the right edge on phones (checked in `docs/evidence/p2b/phone-390x844-world-pad-labels-right-edge.png`).

**Security notes**: no `eval`, `new Function`, dynamic `import()`, `document.write` or string timers in `src`. No `innerHTML`, `outerHTML` or `insertAdjacentHTML`; draft names, imported keys and challenge ids are shown as text only. No `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon` or `EventSource` in non-test source. All dev, preview and test servers bind to 127.0.0.1 with `strictPort`.

## P2 stage C: native packaging, cosmetics, cloud saves (2026-12-29)

**Native adapter** (`src/native/index.ts`, `docs/native-build.md`): does nothing in a browser and loads no plugin code. In the Capacitor shell, `appStateChange` fires the existing `visibilitychange` event, so the existing pause logic handles it (no second pause path). `navigator.vibrate` is shimmed to the Haptics plugin and still obeys the haptics setting. App id `dev.frostline.rescue`; `capacitor.config.ts` has no server URL; portrait is locked on both platforms.

**Cosmetics** (`src/cosmetics/`, `docs/cosmetics.md`): outfits, sled skins and camp decorations, three each, one free per slot. Hash-invariance rule: `src/sim` and `src/contracts` never import `src/cosmetics`, and `src/cosmetics` never imports sim, contracts, app or game code. The renderer swaps texture keys only. `tests/unit/cosmetics/cosmetics.test.ts` checks both import rules and that the state hash and final snapshot of a scripted Level 1 run are identical with every catalogue item equipped (alone, all slots together, and changed mid-run). Saved in its own key `frostline:cosmetics` (schema version 1), so no existing save format or hash changed. Purchases go through the provider-neutral `PurchaseProvider`. Only the local test provider exists: no network, no store SDK, a TEST MODE banner, and the tester picks Succeed, Cancel or Fail. Nothing is granted unless the provider confirms exactly the requested product.

**Cloud saves** (`src/cloud/`, `docs/cloud-saves.md`): off by default; with it off or with no provider, the game makes no cloud request.
- Envelope: `{ schemaVersion: 1, deviceId, updatedAt, payload, checksum }`. Text over 512 KB, malformed data, unknown versions and checksum mismatches are rejected, and an unreadable cloud copy is never applied or replaced.
- Payload: campaign profile and cosmetics inventory, read and written through the existing formats. Settings and the in-progress run stay on the device.
- Sync rules: first upload; download when only the cloud changed; upload when only this device changed; no-op when equal. When both changed, sync stops and the player chooses Keep this device, Keep cloud or Keep newest. Uploads carry the revision last seen, so a changed cloud copy asks again. Keep newest compares the time this device first saw its data change with the cloud copy's time; a tie keeps the cloud copy. Before Keep cloud replaces local data, a copy is saved to `frostline:cloud-backup`. Sync state is in `frostline:cloud-sync`.
- Providers: `AuthProvider` and `StorageProvider` interfaces; the default fails closed ("not configured"). No provider SDK is bundled. Only a page served from `127.0.0.1` with `?cloudMock=<port>` gets the loopback test provider. The mock server (`tests/mock-cloud/server.ts`) is started by tests only, binds `127.0.0.1` on a free port, and makes a random token at start.

**Bundle**: `vite.config.ts` had `chunkSizeWarningLimit: 2000`, which hid a single 1,847.94 kB bundle. Phaser now builds into its own chunk via `rollupOptions.output.manualChunks: { phaser: ['phaser'] }`. App chunk 364.73 kB (111.41 kB gzip), Phaser chunk 1,481.77 kB (339.84 kB gzip). The limit is 1600 kB, just above Phaser, so app growth past it warns again. The precache list is generated from `dist/`, so the Phaser chunk is cached offline automatically (91 to 92 files).

**Security sweep**: `docs/evidence/p2c/security-sweep.md`. Loopback-only servers, no secrets, no third-party requests, no store or analytics SDKs. The Android manifest keeps the standard Capacitor `INTERNET` permission, unused at runtime.

**Remaining limitations (stage C)**: see `docs/release-report.md`.
