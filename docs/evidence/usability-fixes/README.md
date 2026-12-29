# Usability-review critical fixes: evidence (2026-12-29)

- `typecheck.log`, `test.log` (18 files, 237 tests), `build.log`: all exit 0.
- `rendered-check.json` / `.log`: `tools/verify-usability-fixes.mjs` against `vite preview` on 127.0.0.1:4173 (stopped afterwards), Chrome at 390x844 (touch) and 1280x800. Per viewport: furnace built, low-fuel HUD shows "Fuel ~20% · Bring coal to the fire", rescue objective completes, level reaches `won`; no console/page errors; no offscreen, overflow, panel spill or <44 px targets.
- Screenshots: `*-low-fuel-hint.png`, `*-rescued.png`, `*-end.png`.
- Regression tests: `tests/integration/usability-fixes.test.ts`.
