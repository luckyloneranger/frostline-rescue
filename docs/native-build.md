# Native build (Capacitor)

App id `dev.frostline.rescue`, name "Frostline Rescue", web bundle `dist/` (offline, no remote URL). Portrait is locked (Android `screenOrientation`, iOS `Info.plist`). The web viewport uses `viewport-fit=cover` and `#game` is inset by `env(safe-area-inset-*)`.

## Adapter (`src/native`)
No-op in browsers (no plugin code loaded, no network). In the native shell:
- `App` `appStateChange` fires the existing `visibilitychange` event, so the current pause logic in `bootstrap.ts` and the input adapter handles it. There is no separate pause path.
- `navigator.vibrate` is shimmed to the Capacitor Haptics plugin, so the existing audio engine haptics cues work and stay gated by the haptics setting (the shim also refuses when it is off).

## Reproducible setup
Requires Node, plus Xcode + CocoaPods (iOS) and Android Studio + JDK 17 (Android).
1. `npm install`
2. `npm run cap:assets` (icons and splash from `resources/`, derived from `public/icons/icon-512.png`)
3. `npm run cap:sync` (builds the web app, copies to `ios/` and `android/`)
4. If a platform folder is missing: `npm run cap:add:ios` / `npm run cap:add:android`, then re-apply portrait lock.

## Xcode
`npm run cap:open:ios`, select the App target, set your Team under Signing, choose a simulator or device, press Run. First run `cd ios/App && pod install`.

## Android Studio
`npm run cap:open:android`, wait for Gradle sync, choose an emulator or device, press Run. Release: Build > Generate Signed Bundle.

## Operational blocks
- `ios/` was added but `pod install` and sync did not run here: the machine has only Command Line Tools (no Xcode) and no CocoaPods. Run steps above on a Mac with Xcode.
- Android sync works; building needs Android Studio/JDK, not run here.
- Store publication needs the owner's Apple Developer and Google Play accounts and signing keys (out of scope).
