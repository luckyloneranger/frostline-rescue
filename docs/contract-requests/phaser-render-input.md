# Contract / integration requests: phaser-render-input

No change to `src/contracts/` is needed. The requests below are for integrator-owned wiring in
`src/app/bootstrap.ts`. Each has a working fallback today.

## 1. Feed every stepped snapshot to the scene (event cues)

**Use case:** when several fixed steps run in one frame, `bootstrap.ts` only passes the last
`sim.snapshot()` to `scene.applySnapshot`. Events (`SnowDepthReduced`, `ResourceCollected`, ...)
from the earlier steps of that frame never reach the renderer, so their feedback is dropped (spec 5.4:
every removed depth layer must produce visual and audio feedback).

**Smallest change:**

```ts
for (let i = 0; i < steps; i++) {
  const s = sim.step(i === 0 ? input.poll() : undefined);
  scene?.ingestStep(s);
}
```

`GameScene.ingestStep(snapshot)` exists already. Each tick's cues play once (ledger in
`src/game/cue-ledger.ts`), so also calling `applySnapshot` afterwards is safe.

**Fallback now:** cues from the last step of each frame play.

## 2. Pause hint for Escape toggling

**Use case:** the input adapter toggles PAUSE/RESUME on Escape. Pauses started elsewhere (hidden
tab, HUD pause button) are invisible to it, so the next Escape could send PAUSE while already paused.

**Smallest change:** after each frame, `input.setPausedHint?.(snap.phase === 'paused')`.

**Fallback now:** local toggle state; a wrong first Escape is harmless (sim ignores a redundant
PAUSE/RESUME) and the next press corrects it.

## 3. Accessibility settings to the scene

**Use case:** reduced camera movement / reduced particles (spec 5.2) live in the HUD settings.

**Smallest change:** HUD or bootstrap calls `scene.setRenderOptions({ reducedMotion, reducedParticles })`
when settings change. Audio can subscribe to `scene.events.on(CUE_EVENT, cue => ...)`.

**Fallback now:** the scene follows the OS `prefers-reduced-motion` setting at start.

## Note on file location

The brief assigns `src/game/` and `src/input/`; `docs/implementation-notes.md` and the stub header
assign `src/render/**`. The scene is implemented in `src/game/game-scene.ts`, and
`src/render/game-scene.ts` (stub tagged `OWNER: phaser-render-input`) now only re-exports it so
`bootstrap.ts` needs no change. The integrator may point the import at `src/game/` and delete the
re-export.
