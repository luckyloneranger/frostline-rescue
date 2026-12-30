# P1 audio pass (P1-2b, FR-15 audio part)

Owner: audio. Files: `src/audio/audio.ts`, `src/audio/plan.ts`, `src/audio/music.ts`, `tests/unit/audio/**`.

## What ships

All sound is synthesised at runtime with Web Audio from parameters in the repo. There are no audio files, no network requests and no third-party samples. Provenance is in `docs/asset-provenance.md` (Audio).

Graph: one-shots and the wind, howl and furnace loops feed the **effects bus**; music voices feed the **music bus**; both feed a **master** gain that is 0 when muted. Bus gain is `volume²` (`volumeToGain`) so sliders feel even.

Sound coverage (`SOUNDS` in `src/audio/plan.ts`, mapped from domain events in `soundsForSnapshot`):

| Area | Sounds |
|---|---|
| Movement and clearing | `step` (footsteps every 0.34 s while moving, from `update`), `shovel` (noise crunch + scrape, pitch cycles through 5 variations) |
| Rope | `rope-rip`, `rope-rip-big` (10 tiles or more), `rope-rip-huge` (24 or more): snap, tearing cracks, thud, and a rising chime for the larger ones |
| Wolves and gusts | `wolf-growl`, `wolf-bite`, `wolf-caught`, `gust` |
| Pickups | `pickup-wood`, `pickup-coal`, `pickup-food`, `pickup-scrap`, `inventory-full` |
| Camp | `deposit`, `build-start`, `build-complete`, `upgrade`, `worker`, `sled` |
| Furnace | warm hum loop (follows fuel), `fuel-add`, `low-fuel` (soft, 8 s cooldown), `furnace-out` |
| Survivors | `survivor-found` (also on recovery), `rescue` (musical lift), `survivor-lost` |
| Weather | layered wind (rumble always, howl joins in forecast/blizzard), `forecast`, `blizzard-start`, `blizzard-end` |
| Outcome | `checkpoint`, `objective`, `collapse`, `rejected` (0.5 s cooldown), `fail`, `complete` (musical lift) |
| Menu | `ui-tap`, `ui-confirm`, `ui-back`, `ui-toggle` |

Music (`src/audio/music.ts`): three original looping themes in D minor colour, 4 bars of 8 steps each (pad, bass, lead): `menu` (72 bpm), `level` (88 bpm), `storm` (96 bpm, ends on A major for tension). A 60 ms lookahead scheduler queues notes 0.25 s ahead. Theme changes land on bar boundaries. Music ducks to 35% while paused, fades out when the level is won or failed, and returns to `menu` 1.2 s after gameplay stops sending `update`. Rescue and completion lifts are on the effects bus, so gameplay stays readable with music muted (spec 8).

Haptics (`HAPTICS`): rescue, low fuel, furnace out, blizzard start, collapse, build complete and level complete call `navigator.vibrate` when `settings.haptics` is on. Haptics ignore mute and volumes, so they work as a silent cue.

## API for the UI (`AudioEngine`)

- `unlock(opts?)`: creates/resumes the context; must be called from a user gesture. Nothing is created before it. Every menu button already calls it via `onUnlockAudio`, so it plays `ui-tap` unless `{ silent: true }`.
- `setMuted(muted)`, `applySettings(settings)`: apply `muted`, `musicVolume`, `effectsVolume`, `haptics` (a `SettingsData` can be passed directly). Changes ramp in about 30 ms.
- `settings`, `muted`, `unlocked`: read back current state.
- `playUi(sound)`: `'ui-tap' | 'ui-confirm' | 'ui-back' | 'ui-toggle'`.
- `setMusicMode(mode)`: `'menu' | 'level' | 'storm' | 'silent'`; gameplay snapshots override it while a level runs.
- `playSnapshot(snap)`, `update(snap)`, `destroy()` as before.
- `createAudio(initial, deps?)`: `initial` is a boolean (muted, P0 call) or partial `AudioSettings`; `deps` injects the context, timers and vibrate for tests.

Persistence: audio never writes storage. The settings UI changes values through the shell (`onSetting` → `shell.updateSettings`), which saves `SettingsData`; bootstrap already calls `applySettings(shell.settings)` on load and after every change. `normalizeAudioSettings` clamps exactly like `validateSettings`.

## Tests

`tests/unit/audio/engine.test.ts` (mocked `AudioContext` in `tests/unit/audio/mock-audio-context.ts`): no context before a gesture, separate bus gains, independent volumes, mute and unmute, volume 0 skipping sources, warning cooldown, shovel variation, footstep cadence, pause duck and end-of-level fade, menu fallback, haptics on/off, UI sounds, destroy, and a save/load round trip through `createSaveStore` re-applied to a fresh engine. `tests/unit/audio/music.test.ts`: theme loops and note ranges, theme selection, event coverage, cooldowns, howl layer. `tests/unit/audio/plan.test.ts` kept.

## Not done here (other owners)

- Settings sliders/toggles for music, effects and haptics: access_i18n.
- Calling `playUi('ui-back'|'ui-toggle'|'ui-confirm')` and `setMusicMode('menu')`: optional wiring requested in `docs/contract-requests/p1-audio.md`.
- No `audio.*` UI strings were needed; the engine shows no text.
