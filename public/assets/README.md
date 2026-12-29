# Frostline Rescue assets

Original SVG art for the P1 art pass, authored as code in `tools/art/gen-art.mjs` (Node stdlib, deterministic).

- `art/` world sprites, terrain tiles, construction states, weather and effects (loaded at 2x by `src/game/game-scene.ts`).
- `icons/` HUD icons with the same silhouettes as the world resources (`HUD_ICONS` in `src/game/render-config.ts`).
- `asset-manifest.json` every key, file, size and sha256.

Provenance and licence per file: `docs/asset-provenance.md`. No third-party or Whiteout Survival material.
Regenerate with `node tools/art/gen-art.mjs` (or `python3 tools/gen-placeholder-assets.py`); verify with `--check`.
