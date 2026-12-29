# P2 stage A security sweep (2026-12-29)

Evidence screenshots (390x844 and 1280x800; Spanish HUD at 390x844) are in this folder. Script: `tools/evidence/capture-p2a.spec.ts`, config `tools/evidence/playwright.p2a-evidence.config.ts`. `report-p2a.json`: no console errors, no off-host requests.

| Check | Result |
| --- | --- |
| Servers bind loopback only | Pass. `vite.config.ts` dev and preview use `127.0.0.1` with `strictPort`; the Playwright configs use `127.0.0.1`. No `0.0.0.0` bind (only a warning comment). |
| No new network calls or external URLs | Pass. No `http(s)://` literal, `fetch`, XHR, WebSocket, beacon or EventSource in `src/`, `index.html` or the manifest. `public/sw.js` has one `fetch` (same-origin cache fallback). Browser capture saw only `127.0.0.1` requests. |
| No eval / innerHTML with untrusted data | Pass. No `eval`, `new Function`, `innerHTML`, `outerHTML`, `insertAdjacentHTML` or `document.write` in `src/`, `public/sw.js` or `index.html`. HUD text uses `textContent`. |
| Saved-state parsing validates new fields | **Problem found and fixed.** `deserializeState` accepted any shape for `portableHeaters` and `hazards`, and the checkpoint hash is a non-cryptographic FNV, so a hand-edited save could pass and put wrong types into the sim. Fix: `validateP2Fields` in `src/sim/serialization.ts` rejects bad ids, statuses, non-finite or negative numbers and wrong container types; `validateCheckpoint` then drops the save. Absent fields stay valid, so Levels 1-3 and older checkpoints and hashes are unchanged. Test: `tests/unit/product/p2-save-validation.test.ts`. |
| Service worker scope unchanged | Pass. Registered with scope `./` (`src/pwa/register.ts`); `public/sw.js` bypasses cross-origin requests. Offline Level 4 e2e covers it. |
| `npm audit` | 0 vulnerabilities. |

Unit tests after the fix: 57 files, 743 tests, all passing; `tsc --noEmit` clean.

Observation, not a security item: in the Spanish phone screenshot, canvas labels near the camp overlap ("4 m", "BLOQUEADO", "bón"). This matches the known overlapping canvas labels in the P1 gaps and was not changed.
