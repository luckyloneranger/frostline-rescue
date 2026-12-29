# P1 accessibility, localisation and settings (access_i18n)

## Settings (src/ui/settings.ts)
`settingsControls()` is a pure model; `renderSettings()` draws real labelled controls. Every change goes through `onSetting`, is persisted by the shell and announced to screen readers.

- Sound: mute, music volume, effects volume (range 0-100, saved on release), haptics on/off.
- Display: reduced camera motion, reduced particles (separate setting; bootstrap passes `reducedParticles` without the old `|| reducedMotion`), high contrast, text size.
- Gameplay: tutorials.
- Language: English / Espanol radio group (native names, `lang` attribute per option).
- Privacy: analytics opt-in (off by default), a note saying data stays on the device and is never sent, a stored-event count and a reset button.
- Reset progress behind a confirmation step.

## Keyboard and focus
All controls are native inputs, selects and buttons. `.fr-a11y-root` styles a 3px visible `:focus-visible` outline with a contrast ring (`src/ui/screens.ts`). Cancel receives focus when the reset confirmation opens.

## Localisation (src/i18n)
- `runtime.ts`: active locale, `resolveLocale`, `setLocale`, locale tables.
- `catalog.ts`: joined English catalog and `validateCatalog` (missing, extra, empty, placeholder mismatch, bad key, over-long tutorial text, unregistered key).
- `locales/es.ts`: complete Spanish table. A missing key falls back to English, then to the key itself.

## Tests (tests/unit/access-i18n/)
`i18n.test.ts` (catalog and unknown or missing keys), `hardcoded-strings.test.ts` (no hard-coded English in UI modules), `a11y.test.ts` (including no untranslated Spanish text across play of all three levels), `settings.test.ts`, `keyboard-completion.test.ts`.

## Result
`npm run typecheck` passes. `npm test` passes 52 files / 685 tests.

## Gaps
None known. Browser-level checks that each setting applies immediately and survives reload are owned by the tests workstream.
