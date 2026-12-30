# Frostline Rescue (four-level build, P0 + P1 + P2 complete)

Original-IP, portrait-first browser game: clear snow, rescue survivors, build a warm camp, survive the blizzard.
Spec: `docs/frostline-rescue-spec.md`. Ownership and contract rules: `docs/implementation-notes.md`.

## Requirements

Node 20.19+ (tested on Node 24.21, npm 11.19).

## Commands

```sh
npm install           # install dependencies
npm run dev           # dev server at http://127.0.0.1:5173 (loopback only, strictPort)
npm run typecheck     # tsc --noEmit (strict, noUncheckedIndexedAccess)
npm test              # vitest: unit, sim, determinism, scripted playthroughs, content validation, purity
npm run build         # typecheck + production build to dist/
npm run preview       # serve dist/ at http://127.0.0.1:4173 (loopback only)
npm run test:e2e      # playwright; builds and previews on 127.0.0.1:4173
PW_CHANNEL=chrome npm run test:e2e   # use installed Google Chrome instead of downloaded browsers
```

## Playing

Play from the title screen; Level select is a map of the trek with a stop for each of the 14 levels (each unlocks after the previous one). Its pictures in `src/ui/level-art/` are rendered from the game's own models: after moving a stop or adding a level, edit `src/ui/level-map.ts` and `tools/art/level-map/bake.ts`, then run `node tools/art/level-map/render.mjs`. Progress and settings persist in browser storage.
`npm run dev`, then open http://127.0.0.1:5173 (portrait phone viewport works best).
Move with WASD/arrow keys or drag anywhere on the lower part of the screen (floating thumb stick). Snow clears
automatically in front of you; resources are picked up by walking over them. Walk into camp warmth to deposit,
stand on a build pad to build, escort the survivor home, and assign them as Stoker. Esc pauses. After a
failure, Retry restarts from the checkpoint taken just before the blizzard.
Some levels end differently: a wolf pack attacks the fire (2, 5, 13), lost people must be brought home
before the storm lands (4, 7, 11), or everyone flees an avalanche by dog sled (6, 8, 12).

First Playwright run without `PW_CHANNEL` needs `npx playwright install chromium`.

## Level editor and daily challenge (P2 stage B)

Both open from buttons on the title screen.

**Level editor**
- Edit a level on a grid, with live validation. Errors show in the editor and block playtest and export.
- Playtest runs your level in the normal game. Undo and redo are available.
- Drafts save in the browser (IndexedDB, separate from the save game). Up to 50 drafts.
- Export downloads a `.json` file. Import reads one back.

Import/export format: a JSON object `{ "format": "frostline-rescue-level", "formatVersion": 1, "level": { ... } }`, where `level` follows the game's level data schema.

Import limits (a file that breaks any limit is rejected with an error message and nothing is loaded):
- File size: 256 KB (UTF-8).
- Grid: 4 to 64 tiles per side, 4096 cells at most.
- Placed objects: 400 at most. Lists: 256 entries at most.
- Ids: letters, digits, `_`, `.`, `-`, up to 64 characters. Strings: up to 128 characters. Amounts: up to 999.
- JSON nesting: 12 levels at most.
- Unknown keys, `__proto__`, `constructor` and `prototype` keys, and wrong format or version are rejected.

**Daily challenge**
- One challenge per local calendar date, picked from a fixed pool of 9 (existing levels plus a modifier such as a longer blizzard). Everyone gets the same challenge and seed on the same date. No network is used.
- Finishing records a score and 0 to 3 stars. The last 60 days and the best run are kept in local storage.

## Cosmetics and test purchase mode (P2 stage C)

Title screen, Cosmetics. Outfits, sled skins and camp decorations, three each; one per slot is free. Items change appearance only and never change gameplay or saved progress hashes. Equipped items save on the device.
Paid items use a **test purchase mode**: a TEST MODE banner shows, and you choose Succeed, Cancel or Fail. No money moves and no store is contacted. Live purchases are not available (needs store accounts and a store provider; see `docs/release-report.md`). Details: `docs/cosmetics.md`.

## Cloud sync

Cloud sync is **off by default**, and the shipped build shows "Cloud sync is not available in this version" because no provider is configured. Tests use a mock server (`tests/mock-cloud/server.ts`) that binds to 127.0.0.1 only; the game uses it only on a page served from 127.0.0.1 with `?cloudMock=<port>`. Details: `docs/cloud-saves.md`.

## Native builds (Capacitor, iOS and Android)

App id `dev.frostline.rescue`, offline bundle from `dist/`, portrait locked. Details and block list: `docs/native-build.md`.

```sh
npm install
npm run cap:assets        # icons and splash from resources/
npm run cap:sync          # build web app, copy into ios/ and android/
```

Xcode (needs a Mac with full Xcode and CocoaPods): `cd ios/App && pod install`, then `npm run cap:open:ios`, set your Team under Signing, pick a simulator or device, Run.
Android Studio (needs a JDK 17): `npm run cap:open:android`, wait for Gradle sync, pick an emulator or device, Run. Release: Build > Generate Signed Bundle.
Not run on the development machine: iOS sync and build, Android build. Store publication needs your own Apple and Google accounts and signing keys.

## Layout

- `src/contracts/` typed actions, events, snapshots, level schema, sim API (frozen; integrator only)
- `src/sim/` deterministic 20 Hz fixed-step simulation, zero Phaser/DOM/clock deps (enforced by `tests/unit/sim-purity.test.ts`)
- `src/sim/systems/` per-owner system modules wired in spec order by `src/sim/systems/index.ts`
- `src/game/`, `src/render/`, `src/input/` Phaser scene, view model, camera, input adapters
- `src/render3d/` real-time three.js view of every level; every shape is generated in code. Devices without WebGL, and `?view=2d`, use the 2D scene
- `src/ui/` HUD/menus; `src/content/` balance, `src/data/level1.ts` authored Level 1
- `src/app/` bootstrap and fixed-step runner
- `public/assets/` original art (`docs/asset-provenance.md`); `src/pwa/`, `public/sw.js`, `public/manifest.webmanifest` offline PWA
- `src/editor/` level editor model, import/export, drafts, UI; `src/daily/` daily pool, date selection, history, UI
- `src/cosmetics/` catalogue, store, test purchase provider, UI; `src/cloud/` envelope, sync engine, providers, UI; `src/native/` Capacitor adapter
- `src/audio/` WebAudio music and effects; `src/analytics/` opt-in, local-only analytics; `src/i18n/` English and Spanish

## Verified state (2026-12-29, after P2 stage C)

`npm run typecheck` pass; `npm test` 70 files, 880 tests, no failures; `PW_CHANNEL=chrome npm run test:e2e` 51 passed (set `PW_PORT` if 127.0.0.1:4173 is in use); `npm run build` pass, 92 files precached, no chunk-size warning.
Full report, evidence index and limitations: `docs/release-report.md`. Earlier stages: `docs/p1-matrix.md`, `docs/p2-matrix.md`, `docs/milestone-status.json`.

Limitations: see "Known limitations" in `docs/release-report.md`.
