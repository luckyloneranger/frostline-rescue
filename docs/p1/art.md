# P1-2a Art pass (owner: art)

Status: done for world art; HUD icons are produced and exported but wiring them into the HUD belongs to product (`src/ui/hud.ts`), see `docs/contract-requests/p1-art.md`.

## What shipped
- Original SVG art authored as code in `tools/art/gen-art.mjs` (Node stdlib, deterministic, seeded layout jitter, no network). 47 world assets in `public/assets/art/`, 19 HUD icons in `public/assets/icons/`, about 105 kB total, largest file under 16 kB.
- `public/assets/asset-manifest.json` lists every key, file, size, byte count and sha256. `docs/asset-provenance.md` (generated) records source script, tool, date and licence per file.
- The P0 geometric PNGs were removed. `python3 tools/gen-placeholder-assets.py` now calls the new generator, so the documented command still works.
- Style: Mockup A top-down three-quarter diorama, palette from `docs/visual-direction.md`. No Whiteout Survival names, art or layout.

## Asset set
- Terrain: snow depth 1-3 (two variants each, picked by a stable tile hash), sunken cleared path (two variants), bedrock ground, `snow-tile`. Deeper snow is drawn raised with a taller front-face shadow band, so depth reads from shape and shadow (spec 8).
- Characters: player idle/move, shovel, carry-full, collapsed; survivor cold (stranded/separated), warm (warming/following), rest, collapsed; worker plus stoker, cook, builder and gatherer variants.
- Buildings and construction: furnace lit/unlit, shelter, workshop, kitchen, signal tower, station heater, bridge, starting campfire, build pad, locked pad, scaffold overlay while building.
- Resources (world caches) wood, coal, food, scrap, with matching HUD icons. Route clues: signpost, footprints, smoke, structure edge. Sled (for the P1 sled mechanic). Contact shadow, blizzard streak overlay.
- HUD icons: wood, coal, food, scrap, survivor, worker, warmth, fuel, blizzard, forecast, shovel, capacity, build, lock, check, pause, sound, mute, sled (`HUD_ICONS` in `src/game/render-config.ts`).

## Renderer integration (no simulation change)
- `src/game/render-config.ts`: `ASSETS` now points at the SVGs (all P0 keys kept), plus `ART_TEXTURE_SCALE` (2x raster), `HUD_ICONS` and pure helpers `snowVariantKey`, `survivorArtKey`, `playerArtKey`, `padArtKey`, `clueArtKey`. `buildingTextureKey` maps kitchen and signal tower to their own art.
- `src/game/game-scene.ts`: loads SVGs with `load.svg(..., { scale: 2 })` and draws at 0.5. Adds contact shadows, state art for player/survivors/workers (role from the snapshot), furnace unlit art when out of fuel, scaffold during assembly, bridge art for the `pad-bridge` pad, campfire until the furnace is built, clue sprites, heater sprites, sled sprite when `SimSnapshot.sled` exists, and blizzard streaks.
- Motion is visual only: move bob, follow bob, celebrate hop after level complete and a 220 ms shovel pose on snow-clear cues. Bobs are off with reduced motion; streaks are hidden with reduced particles and static with reduced motion.
- `RenderOptions.highContrast`: snow tinted darker by depth, path tiles tinted cyan, darker and larger contact shadows.
- `src/game/view-model.ts` is unchanged, so its tests and texture keys still hold.

## Verification
- `npx tsc --noEmit` pass. `npx vitest run`: 45 files, 591 tests pass (includes the other P1 workstreams' tests present at the time). `tests/unit/art/assets.test.ts`: 140 tests (every referenced asset exists, matches the manifest hash, has a provenance row, is a self-contained SVG with no URL, href, image, script or handler; size budget; no orphans; generator `--check` is clean; every state maps to a loaded texture).
- `npx vite build` pass. Full Playwright suite against that build on `127.0.0.1:4291` (`tools/art/playwright.art.config.ts`, `PW_CHANNEL=chrome`): 23/23 pass, including the offline spec.
- `tools/art/capture-scenes.mjs` loaded levels 1-3 on the loopback preview with no page errors and no requests outside the origin. Screenshots: `docs/p1/art-level-{1,2,3}-{start,explore}.png`; asset sheet `docs/p1/art-contact-sheet.png` (`tools/art/contact-sheet.mjs`).

## Known gaps
- Rocks, water and debris tiles are not in `SimSnapshot`, so the renderer still cannot draw them (pre-existing; needs a contract addition such as a static collision layer).
- The bridge is detected by pad id (`pad-bridge`) because `PadSnapshot` does not expose `opensTiles`.
- No in-game screenshot was captured with buildings built or survivors rescued; those sprites are checked in the contact sheet only.
- The spec's `src/assets/placeholder/` location is not used; art lives in `public/assets/` behind the `ASSETS` map, so it can still be replaced without code changes.
