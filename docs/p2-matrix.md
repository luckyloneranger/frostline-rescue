# P2 matrix

All three P2 stages are complete (2026-12-29). Every row is Done. Rows with an operational block are finished in the repo, and the block is outside the repo (accounts, credentials or a native toolchain).

| ID | Item | Status | Evidence |
|---|---|---|---|
| P2-1 | Level editor | Done (stage B) | `src/editor/`, `docs/implementation-notes.md` (P2 stage B), `docs/evidence/p2b/phone-390x844-editor-valid-level.png`, `docs/evidence/p2b/phone-390x844-editor-playtest.png`, `docs/evidence/p2b/phone-390x844-editor-error-shown.png` |
| P2-2 | Daily challenge | Done (stage B) | `src/daily/`, `docs/implementation-notes.md` (P2 stage B), `docs/evidence/p2b/phone-390x844-daily-challenge-screen.png`, `docs/evidence/p2b/phone-390x844-daily-challenge-summary.png` |
| P2-3 | Biomes (frozen coast) | Done (stage A) | `src/content/biomes.ts`, `src/data/level4.ts`, `tests/content/level4-content.test.ts`, `tests/e2e/level4.spec.ts`, `docs/evidence/p2a/phone-390x844-level-4-select-entry.png`, `docs/contract-changes.md` item 32-34 |
| P2-4 | Portable heater (FR-16) | Done (stage A) | `src/sim/portable-heater.ts`, `tests/unit/product/portable-heater.test.ts`, `docs/evidence/p2a/phone-390x844-level-4-heater-placed-hud.png`, `docs/contract-changes.md` items 21-25 |
| P2-5 | Environmental hazards (FR-17) | Done (stage A) | `src/sim/hazards.ts`, `tests/unit/product/hazards.test.ts`, `tests/integration/level4-playthrough.test.ts`, `docs/evidence/p2a/phone-390x844-level-4-hazard-warning-ice.png`, `docs/evidence/p2a/phone-390x844-level-4-hazard-warning-avalanche.png`, `docs/contract-changes.md` items 26-31 |
| P2-6 | Native packaging (Capacitor) | Done (stage C), operational block: iOS sync and build need a Mac with full Xcode and CocoaPods; Android build needs Android Studio and a JDK; store publication needs the owner's Apple and Google accounts and signing keys | `capacitor.config.ts`, `src/native/`, `ios/`, `android/`, `resources/`, `docs/native-build.md`, `tests/unit/native.test.ts` |
| P2-7 | Cosmetics | Done (stage C), operational block: live purchases need Apple and Google store accounts, in-app products, tax and banking setup, and a store provider; the test provider only is shipped | `src/cosmetics/`, `public/assets/cosmetics/`, `docs/cosmetics.md`, `tests/unit/cosmetics/`, `tests/e2e/cosmetics.spec.ts`, `docs/evidence/p2c/phone-cosmetics-catalogue.png`, `docs/evidence/p2c/phone-equipped-cosmetic-gameplay.png`, `docs/evidence/p2c/phone-test-purchase-test-mode.png` |
| P2-8 | Cloud saves | Done (stage C), operational block: a live cloud service needs a chosen provider, its sign-in and credentials; the shipped build shows "Cloud sync is not available in this version" | `src/cloud/`, `tests/mock-cloud/server.ts`, `docs/cloud-saves.md`, `tests/unit/cloud/`, `tests/e2e/cloud.spec.ts`, `docs/evidence/p2c/phone-cloud-sync-settings-off.png`, `docs/evidence/p2c/phone-cloud-sync-conflict-choice.png` |

## Stage A verification

- `npm run typecheck`: exit 0.
- `npm test`: 56 files, 741 tests, 0 failures. i18n validator passes (English and Spanish). Levels 1-3 state, checkpoint and replay hash tests pass unchanged.
- `PW_CHANNEL=chrome npm run test:e2e`: 33 passed.
- `npm run build`: exit 0; 77 files precached; one JS chunk 1,683.88 kB (401.66 kB gzip), chunk-size warning remains.
- Evidence: `docs/evidence/p2a/` (390x844 and 1280x800 screenshots, Spanish HUD, `report-p2a.json`, `security-sweep.md`).

Also fixed: P1 sled HUD gap (`tests/e2e/hud-fit.spec.ts`).

## Stage B verification

- `npm run typecheck`: exit 0.
- `npm test`: 65 files, 802 tests, 0 failures. The English and Spanish i18n tests are part of these.
- `PW_CHANNEL=chrome npm run test:e2e`: 44 passed.
- `npm run build`: exit 0; 77 files precached.
- Evidence: `docs/evidence/p2b/` (390x844 and 1280x800 screenshots, `report-p2b.json`).

Also fixed: "LOCKED" pad label clipped at the right edge on phones.

## Stage C verification

- `npm run typecheck`: pass.
- `npm test`: 70 files, 880 tests, 0 failures. English and Spanish i18n tests are included.
- `PW_CHANNEL=chrome npm run test:e2e`: 51 passed. An existing loopback server held 127.0.0.1:4173, so the run used `PW_PORT=4183`. That server was left running.
- `npm run build`: pass, 92 files precached, no chunk-size warning (see `docs/release-report.md`).
- Evidence: `docs/evidence/p2c/` (390x844 and 1280x800 screenshots, `security-sweep.md`).
