# Frostline Rescue release report

Date: 2026-12-29. Scope: P0, P1 and P2 (stages A, B, C). Original IP; no Whiteout Survival branding or assets.

## What the product is

A portrait-first browser game, installable as an offline PWA and packaged for iOS and Android with Capacitor. The player clears snow, collects resources, rescues survivors, builds a heated camp and survives a blizzard. The simulation is deterministic (20 Hz fixed step) and does not depend on Phaser, the DOM or the clock.

## Features by priority

**P0** (`docs/p0-gap-matrix.md`)
- Movement by touch, keyboard and pointer; snow slows movement and clears as you walk.
- Pickup with capacity, deposit, build pads that spend once.
- Survivors warmed, escorted and recovered; worker roles; furnace heat and fuel.
- Forecast and blizzard finale; retry from a checkpoint taken just before the blizzard.
- Three levels (First Flame, Buried Road, Silent Station); progress and settings persist in browser storage.
- Level validator, title screen, HUD, pause, completion summary, audio.

**P1** (`docs/p1-matrix.md`)
- Installable offline PWA.
- Production art pass and a full generated-audio pass.
- Level select and completion summaries.
- Accessibility options (reduce motion, particles and audio independently).
- English and Spanish localisation.
- Opt-in, local-only analytics (off by default).
- Sled mechanic.

**P2** (`docs/p2-matrix.md`)
- Stage A: Level 4 Driftwood Shore (frozen coast biome), portable heater, environmental hazards.
- Stage B: level editor (validation, playtest, undo/redo, drafts, JSON import and export with limits) and daily challenge (9-challenge pool, local date, no network).
- Stage C: Capacitor packaging for iOS and Android; cosmetics (3 outfits, 3 sled skins, 3 camp decorations, one free per slot) with a test purchase mode; cloud saves (off by default, envelope with checksum, conflict choice, loopback mock server for tests).

## Test results (stage C run)

| Check | Result |
|---|---|
| `npm run typecheck` | pass |
| `npm test` (vitest) | 70 files, 880 tests, 0 failures, English and Spanish i18n tests included |
| `PW_CHANNEL=chrome npm run test:e2e` | 51 passed, 2 skipped (level-3 registry guard, evidence capture), Chrome, portrait project |
| `npm run build` | pass, 92 files precached, no chunk-size warning |

Notes on the run:
- Chunk size: `vite.config.ts` had `chunkSizeWarningLimit: 2000`, which hid a single 1,847.94 kB bundle. Phaser now has its own chunk through `manualChunks: { phaser: ['phaser'] }`. App chunk 364.73 kB (111.41 kB gzip); Phaser chunk 1,481.77 kB (339.84 kB gzip). The limit is now 1600 kB.
- Precache went from 91 to 92 files because of the separate Phaser chunk. The list is generated from `dist/`. The earlier growth from 77 to 91 came from stage C assets.
- e2e port: an existing loopback server (node PID 86337, 127.0.0.1:4173) held the default port and was left running. The final e2e run used `PW_PORT=4391` (the existing override in `playwright.config.ts`), still bound to 127.0.0.1.
- Security sweep (`docs/evidence/p2c/security-sweep.md`): servers loopback-only; no secrets, keystores or `.env` files; no third-party requests; no store, analytics or cloud SDKs. The Android manifest keeps the standard Capacitor `INTERNET` permission, unused at runtime.

Earlier stage counts: P1 52 files / 685 tests / 27 e2e / 77 precached; P2 stage A 56 / 741 / 33 / 77; stage B 65 / 802 / 44 / 77.

## Evidence index

- `docs/evidence/p0/`: phone and desktop screenshots of Levels 1-3, level select, title; multi-level flow recordings; reports.
- `docs/evidence/p1/`: title, settings in English and Spanish, level select, Levels 1-3, completion summary, sled; title-to-completion recording.
- `docs/evidence/p2a/`: Level 4 select entry, heater placed, ice and avalanche hazard warnings, Spanish HUD; `report-p2a.json`, `security-sweep.md`.
- `docs/evidence/p2b/`: editor (valid level, error shown, playtest), daily challenge screen and summary, pad label fix; `report-p2b.json`.
- `docs/evidence/p2c/` (390x844 `phone-*` and 1280x800 `desktop-*`): `cosmetics-catalogue`, `cosmetic-preview`, `equipped-cosmetic-gameplay`, `spanish-cosmetics-catalogue`, `test-purchase-test-mode`, `test-purchase-success`, `cloud-sync-settings-off`, `cloud-sync-conflict-choice`; `security-sweep.md`.
- `docs/evidence/motion/`, `docs/evidence/screenshots/`, `docs/evidence/usability-fixes/`, `docs/evidence/usability-review.md`, `docs/evidence/verification.md`: earlier foundation and fix evidence.
- Logs: `docs/logs/`.

## Known limitations

- Audio is generated WebAudio and was never listened to; it is covered by unit tests of its plan only.
- Some p2c screenshots show catalogue rows without item icons (for example `desktop-cosmetics-catalogue.png`). The cause was not investigated.
- In `desktop-equipped-cosmetic-gameplay.png` the top-left objective bar and the pause button are stretched wide. Not fixed.
- Playwright ran the phone portrait project only; desktop 1280x800 was captured by evidence scripts.
- No real-device touch test and no browser other than installed Google Chrome.
- No usability review was run in stage C.
- Balance values and some art are placeholders, not tuned.
- Earlier-listed P1 gaps remain in `docs/p1-matrix.md`.
- Icon and splash PNGs in `resources/` were made with `sips` from the 512 px icon. `npm run cap:assets` has not been run, so platform icon and splash sets are not generated.
- Real prices and currency do not exist: the test store shows abstract price tiers.

## Operational blocks (outside the repo)

1. **Store accounts (Apple and Google publication).** Publishing needs the owner's Apple Developer and Google Play accounts and signing keys.
2. **Payment setup (live purchases).** Needs Apple App Store Connect and Google Play Console accounts, in-app products, tax and banking setup, and a store provider that implements `PurchaseProvider`. Receipt validation needs a server, which does not exist. Until then only the test provider ships.
3. **Cloud provider and credentials (live cloud saves).** Needs a chosen provider, its sign-in and credentials. None are in the repo. The shipped build shows "Cloud sync is not available in this version".
4. **Native toolchain.**
   - iOS: `pod install` and `npx cap sync ios` cannot run here. Only Xcode Command Line Tools are installed, and CocoaPods is missing. The `ios/` project exists and `Info.plist` is locked to portrait, but it needs a Mac with Xcode and CocoaPods.
   - Android: `cap sync android` works. The Android build was not run because Android Studio and a JDK are not set up here.
