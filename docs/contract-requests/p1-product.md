# P1 product: changes outside the product ownership list

1. `tests/unit/contracts/p1-contracts.test.ts` (tests owner). The test "has no sled data in state or checkpoint" asserted `level.sled` is undefined for every level. Levels 2 and 3 now author a sled (task requirement), so the test was changed minimally: it still checks that no checkpoint contains sled data before attaching, and that levels without a sled have no `snapshot.sled`; levels with one must report `attached: false`. Please review and adopt.
2. `docs/p1/product-shots/*.png` are evidence screenshots kept next to `docs/p1/product.md`; the tests owner may move them to `docs/evidence`.
3. Integrator: `docs/p1-matrix.md` (P1-3, P1-6) and `docs/milestone-status.json` were not updated.

No `src/contracts/**` file was changed. New optional fields inside product files: `LevelSummaryStats.sledUsed?`, `LevelRow.number? / record? / previousName? / hasSled?`, `ShellDeps.levelHasSled?`, `HudOptions.summaryNote?`, `Hud.collapses`, `HudLayout.sled`, `HudModel.sled`, won overlay `summary` and `rows`, `integrateMovement(..., direction?, speedFactor?)`.

## Resolution (P1 integration)
1. Adopted: the updated `p1-contracts.test.ts` stays.
2. Accepted: screenshots stay in `docs/p1/product-shots/`.
3. Done: `docs/p1-matrix.md` P1-3 and P1-6 updated. `docs/milestone-status.json` was not changed (gap).
