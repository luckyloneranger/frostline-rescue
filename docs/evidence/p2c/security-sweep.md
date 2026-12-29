# P2 stage C security sweep

Read-only sweep. No violations found, no fixes needed. Run from the project root; `node_modules`, `test-results` and `package-lock.json` excluded.

## 1. Loopback-only servers
- `grep -rnIE "0\.0\.0\.0|'::'|\"::\"|\[::\]|\.listen\(|createServer\(|--host"` over the project (excluding `node_modules`).
  - Only `tests/mock-cloud/server.ts` calls `createServer`/`listen`: `server.listen({ host: '127.0.0.1', port: 0 })`. The host is a constant, not a parameter, and the server throws if `address()` is not `127.0.0.1`. It is started and closed by tests (used only by `tests/unit/cloud/mock-and-strings.test.ts`, `tests/e2e/cloud.spec.ts`, `tests/e2e/capture-p2c.spec.ts`).
  - `vite.config.ts`: `server.host` and `preview.host` are `127.0.0.1`, `strictPort`. `package.json` `dev` and `preview` pass `--host 127.0.0.1`. All Playwright and evidence configs use `--host 127.0.0.1`.
  - No `0.0.0.0`, `::` or unspecified host anywhere (the only hit is a "never change to 0.0.0.0" comment).
- Mock CORS only echoes origins matching `^http://127\.0\.0\.1(:\d+)?$`.

## 2. Secrets
- `grep -rnIiE "api[_-]?key|secret|password|bearer|private key|BEGIN .*PRIVATE|AKIA…|ghp_…|xox…|sk-…|AIza…|keystore|storePassword"` over src, public, tests, tools, docs, README, package.json, capacitor.config.ts, android and ios sources.
  - Hits are code, not secrets: `Authorization: Bearer ${token}` header construction, comments, and tests asserting that no secrets exist. The Phaser bundle matches were minified code.
- `find` for `*.pem *.p12 *.jks *.keystore .env* google-services.json GoogleService-Info.plist *.mobileprovision`: none.
- Mock token is `randomBytes` at server start, in memory only, never written. `capacitor.config.ts` has only the original appId and colours, no server URL.

## 3. Third-party network calls
- `fetch(`, `XMLHttpRequest`, `WebSocket`, `EventSource`, `sendBeacon` in `src`, `public`, `index.html`: only `src/app/bootstrap.ts` (passes `fetch` to the cloud provider resolver) and `public/sw.js` (`sw.fetch` for same-origin precache misses). The service worker bypasses non-GET and cross-origin requests (`classify`).
- The only runtime target in app code is `http://127.0.0.1:<port>` in `src/cloud/http-provider.ts`, which refuses any other base URL and is selected only on a page served from `127.0.0.1` with `?cloudMock=<port>`. Capacitor pages use `localhost`, so shipped native builds never get it.
- URLs in `src`, `public`, native config and `dist`: XML/SVG namespaces (`w3.org`, `schemas.android.com`, `apple.com/DTDs`, `cordova.apache.org`), licence/author comments in vendored Phaser and Capacitor code (`opensource.org`, `github.com`, `phaser.io`, `prunegames.com`, `steffe.se`, `capacitorjs.com`), and loopback addresses. None is a request target. `dist` contains `fetch(` in two app chunks (the same bootstrap/provider code) and `XMLHttpRequest` in the Phaser loader (used for same-origin assets).
- SDK grep (`firebase|gtag|google-analytics|admob|appsflyer|sentry|mixpanel|amplitude|StoreKit|billingclient|revenuecat|playgames|gamecenter`) over src, public, package.json, capacitor.config.ts, Android and iOS sources: no matches. Dependencies: `phaser` plus Capacitor core, app and haptics.
- Analytics: `src/analytics/provider.ts` is an unused interface; events stay in memory.
- Android manifest has the standard Capacitor `INTERNET` permission. No cleartext flag (`allowMixedContent: false`). It is unused at runtime. Removing it is optional hardening, not a violation.

## 4. Cloud sync off by default
- `src/cloud/state.ts` default `enabled: false`; the default providers (`unconfiguredProviders`) fail closed with `configured: false`.
- `sync.ts` returns `{ status: 'off' }` before any call when disabled; `controller.signIn()` returns early when disabled.
- `tests/unit/cloud/envelope-auth.test.ts` "sync is off by default and makes zero requests" asserts `calls` are `{ signIn: 0, get: 0, put: 0 }`, and that turning sync off stops requests.

## 5. Test purchase provider
- `src/cosmetics/provider.ts`: `createTestPurchaseProvider` has id `local-test`, `testMode: true`, resolves from memory, no network, no SDK. The UI labels it "Get (test purchase)", "Test purchase result", and shows a TEST MODE label. `tests/unit/cosmetics/cosmetics.test.ts` asserts the cosmetics sources have no network, store SDK or secrets.

## Fixes
None.
