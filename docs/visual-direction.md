# Frostline Rescue: Visual Direction (Level 1)

Chosen: **Mockup A, Top-down Diorama** (`mockups/mockup-A-top-down-diorama.html` / `.png`). All three mockups stay in place.

## Scoring (1-5, higher is better; implementation cost: 5 = cheapest)

| Mockup | Readability | One-thumb mobile play | Advertised-game fidelity (genre feel) | Implementation cost in Phaser 3 | Total |
|---|---|---|---|---|---|
| A: Top-down diorama | 5 | 5 | 5 | 3 | 18 |
| B: Bold flat minimal | 4 | 4 | 3 | 5 | 16 |
| C: Cozy lantern night | 3 | 3 | 4 | 2 | 12 |

Notes
- A: sunken snow path, warm ring around survivor and amber camp zone make the clear/rescue/warm loop readable by shape and light (spec 8: depth readable from shape and shadow). Large bottom-left thumb stick matches the floating joystick (spec 5.2). Cost is moderate: layered snow mask, glow sprites, particles.
- B: cheapest and very legible, but flat shapes lose snow depth and the survivor-warmth feel; reads generic.
- C: night palette lowers contrast, side rail takes width from the one-thumb zone, radial build menu and lighting add cost.

## Rationale
A best matches the spec's "stylised, readable 3D-like 2D" direction and the genre feel (dig, rescue, warm camp) with original art. Cost risk is controlled by faking depth with a RenderTexture snow mask, a darker inset "sunken" path layer, and additive-blend glow sprites rather than real lighting. All art is original geometric placeholder; nothing from Whiteout Survival.

## Working visual specification

Canvas: logical 390x844 portrait (9:16-ish), Phaser.Scale.FIT, centered; test at 320x568, 390x844, 768x1024, 1440x900. Safe area inset 12 px sides, 24 px top, 20 px bottom. World tile 32 px; sprite sizes below at 1x, export 2x.

### Palette
| Role | Hex |
|---|---|
| Snow base | #F6FBFE |
| Snow shadow / depth edge | #C9D6EE |
| Sunken cleared path | #9EF0FF tint over #24384A ground shade |
| Cold ground / rock | #24384A, #1D3142 |
| Warm light / camp glow | #FFD27A, #FFB347 (additive) |
| Fire / furnace | #FF7A2E, #FF8A1F |
| Wood / structures | #B7773C |
| Survivor warm ring / success | #8EF0C0 |
| Cold-danger / blizzard accent | #3FB7B0 |
| Text on dark | #FFFFFF; HUD panel fill #1D3142 at 80% alpha |
| Danger (condition low) | #FF5A4E |

Contrast: HUD text white on #1D3142 (>= 7:1). Warm = amber, cold = desaturated blue; never rely on color alone (add icon + number).

### HUD layout (390x844, px regions as x,y,w,h)
- Top-left objective card: 12,24,170,56 (one objective + progress bar; collapses to 40 h).
- Top-centre forecast and blizzard countdown pill: 150,24,90,32 (overlap-free by shifting objective to 12..142 when forecast visible; objective width 130 then).
- Top-right deposited resource counters: 250,24,128,56 (wood, coal/fuel, food icon + number, 2 rows max, hide zero rows).
- Bottom-centre carry capacity bar: 95,788,200,24 (text "6/8", glows at >= 75%, pulses red-free amber at full).
- Bottom-right contextual action button: 286,720,92,92, shown only when needed (e.g. start blizzard finale early).
- Touch zone: lower 60% (y 338..844) accepts first touch; floating joystick base 112 px diameter, thumb 48 px, spawns at touch point, clamped 16 px from edges; ghost hint at 70,700 on first play only.
- World-space: build cost labels above pads, survivor condition ring (only while declining/recovering), camp direction arrow at 56 px from screen edge, off-screen rescue markers. Keep the center 200x300 region free of HUD.
- Tap targets >= 44x44 px. Pause button 36,36 hit area 44 at top-right below counters (x 334,y 88).

### Touch control placement
Floating joystick (spec 5.2); right thumb free for the single contextual button at bottom-right; no buttons in lower-left. Releasing stops movement. Snow clearing, pickup, rescue, deposit are automatic by proximity.

### Typography
Bundled/open font only (no external requests): primary "Nunito" 700/800 fallback system-ui, sans-serif. Sizes: HUD numbers 20 px/800, labels 12 px/700, objective title 14 px/800, tutorial prompt 18 px/800 (<= 8 words), world cost labels 14 px/800 with 3 px #1D3142 stroke. Minimum 12 px on 390 width.

### Placeholder asset list (all original, in `src/assets/placeholder/`)
- Characters: player (idle, move, shovel, carry-full, warm, collapse, recover), survivor (cold, warming, recovered, collapsed).
- Terrain: snow tile (3 depth variants), sunken path tile + edge mask, rock, drift particle, snowflake particle, blizzard overlay.
- Resources: wood, coal/fuel, food icon (world + HUD + cost use same icon).
- Buildings: furnace (lit/unlit), shelter pad and built shelter, workshop pad (locked), camp storage crate.
- Effects: warm glow (radial additive), warm-ring sprite, build-pad outline, direction arrow, off-screen marker.
- UI: HUD panel 9-slice, progress bar, capacity bar, joystick base/thumb, action button, pause icon, mute icon.
- Audio (generated placeholders): shovel, pickup, deposit, rescue chime, build, wind loop, blizzard warning.
- `asset-manifest.json` listing every key; no third-party or Whiteout Survival material.
