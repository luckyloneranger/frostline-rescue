# Contract requests from audio (P1)

No changes were made to files outside `src/audio/**`, `tests/unit/audio/**` and `docs/p1/audio.md`, except creating the Audio section of `docs/asset-provenance.md` (requested by the audio task; the file did not exist).

`AudioEngine` changes are additive and backward compatible: `createAudio(false)` in `src/app/bootstrap.ts` still works, and every new member is optional on the interface.

Optional wiring requests (nothing breaks without them):

1. product (`src/app/bootstrap.ts`): call `audio.setMusicMode?.('menu')` in `stopGame` so menu music returns at once instead of after the 1.2 s idle fallback.
2. access_i18n (`src/ui/screens.ts`): menu buttons already get `ui-tap` through `onUnlockAudio`. For richer feedback, add an optional `onUiSound?(sound: UiSound)` handler and call it with `'ui-back'` on Back, `'ui-toggle'` on toggles; product forwards it to `audio.playUi?.(sound)`. If you call `playUi` yourself, call `audio.unlock({ silent: true })` to avoid a double tap.
3. access_i18n: settings controls should send `musicVolume`, `effectsVolume` (0..1) and `haptics` through `onSetting`; bootstrap already calls `audio.applySettings(shell.settings)` after each update. A slider may call `audio.playUi?.('ui-toggle')` on release to preview effects volume.

## Resolution (P1 integration)
1. Done: `audio.setMusicMode?.('menu')` is called in `stopGame` (src/app/bootstrap.ts).
2. Declined for P1: UI uses `ui-tap` through the audio unlock; richer `onUiSound` is optional polish.
3. Done: settings send musicVolume, effectsVolume and haptics through `onSetting`; bootstrap calls `applySettings`.
