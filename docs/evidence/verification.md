# Rendered verification (Level 1)

Date: 2026-12-29. Browser: installed Google Chrome via Playwright (`channel: 'chrome'`).

## Commands and results
- `npm run typecheck && npm test && npm run build` (before and after): exit 0; 17 files / 228 tests pass. Logs: `docs/logs/verify-pre.log`, `docs/logs/verify-post.log`.
- `npm run preview` (script binds `--host 127.0.0.1 --port 4173`). `lsof -nP -iTCP -sTCP:LISTEN` showed `127.0.0.1:4173` only; 0 sockets on `*`/`0.0.0.0`. Server stopped afterwards (0 listeners on 4173).
- `npx esbuild tools/bot-entry.ts --bundle --format=iife --outfile=tools/bot.bundle.js` then `node tools/verify-browser.mjs` (results: `docs/logs/verify-browser.json`).
- `npx playwright install ffmpeg` (needed for recordVideo; downloads to the Playwright cache).

## Artifacts
- Screenshots (`docs/evidence/screenshots/`): `mobile-390x844-{start,rescued,forecast,blizzard}.png`, `desktop-1280x800-{start,rescued,forecast,blizzard}.png`, `run-{snow-clearing,rescue,building,blizzard,complete,final}.png`.
- Motion (`docs/evidence/motion/`): `level1-run-mobile.webm` (Playwright recordVideo, 390x844) plus a timed frame sequence `frame-*.png`.

## Results
- Driven run: a scripted bot (the integration-test Autoplay, injected into the page) sent actions to the live sim at 3x steps per 50 ms. It cleared snow, collected and deposited, built, rescued the survivor, assigned stoker, survived the forecast and blizzard. Phase `won` at tick 2350; event log in verify-browser.json.
- No page errors or console errors in any context.
- Layout at 390x844 and 1280x800, at start / rescued / forecast / blizzard: no HUD element clipped offscreen, no page scroll, no overlap between separate HUD panels. Only touch targets are the pause button (44x44 mobile, 144x44 desktop) and the context action (84x84 mobile, 276x80 desktop); all >= 44px.
- Checker flags dismissed as false positives: `hud-fuel` inside `hud-counters` (a child by design) and the visually hidden live region `hud-live` (1x1 screen-reader node).

## Not exercised
- Failure overlay and retry in a real browser (covered by integration tests only).
- Real physical touch input; mobile was emulated (hasTouch/isMobile) and the run was driven by injected actions, not pointer gestures. Pointer joystick is covered by `tests/e2e/smoke.spec.ts`.
- The run used accelerated sim stepping, not real-time pace.

## Observations (no defect fixed; none blocking)
- On desktop the HUD panels stretch wide (objective 558px, capacity 624px). Readable and not overlapping, but cosmetic polish is possible.
