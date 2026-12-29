import { describe, expect, it } from 'vitest';
import { createCueLedger } from '../../../src/game/cue-ledger';
import { cuesForSnapshot } from '../../../src/game/effects';
import { TILE_PX } from '../../../src/game/render-config';
import { buildSceneView, lerpPos, padView, snowTileChanges } from '../../../src/game/view-model';
import { mockSnapshot, pad, survivor } from './fixtures';

describe('snapshot -> view', () => {
  it('maps positions to pixels and interpolates prev -> curr', () => {
    const prev = mockSnapshot({ tick: 1, player: { position: { x: 1, y: 1 } } });
    const curr = mockSnapshot({ tick: 2, player: { position: { x: 2, y: 1 } } });
    expect(buildSceneView(curr, prev, 0).player.x).toBe(1 * TILE_PX);
    expect(buildSceneView(curr, prev, 0.5).player.x).toBe(1.5 * TILE_PX);
    expect(buildSceneView(curr, prev, 1).player.x).toBe(2 * TILE_PX);
    expect(buildSceneView(curr, null, 0.3).player.x).toBe(2 * TILE_PX);
  });

  it('snaps instead of interpolating across teleports (restore/restart)', () => {
    expect(lerpPos({ x: 0, y: 0 }, { x: 10, y: 0 }, 0.5)).toEqual({ x: 10, y: 0 });
    expect(lerpPos({ x: 0, y: 0 }, { x: 1, y: 0 }, 2)).toEqual({ x: 1, y: 0 });
  });

  it('does not mutate or depend on anything but the snapshots (deterministic)', () => {
    const curr = mockSnapshot({ survivors: [survivor('s1', 'warming', 1, 1, 0.5)], pads: [pad('p1', 'confirming', 0.25)] });
    const before = JSON.stringify(curr);
    const a = buildSceneView(curr, null, 0.4);
    const b = buildSceneView(curr, null, 0.4);
    expect(a).toEqual(b);
    expect(JSON.stringify(curr)).toBe(before);
  });

  it('hidden survivors and unrevealed or empty resources are not drawn', () => {
    const v = buildSceneView(
      mockSnapshot({
        survivors: [survivor('h', 'hidden'), survivor('s', 'stranded')],
        resources: [
          { id: 'r1', position: { x: 1, y: 1 }, resource: 'wood', remaining: 4, revealed: false },
          { id: 'r2', position: { x: 2, y: 1 }, resource: 'coal', remaining: 2, revealed: true },
          { id: 'r3', position: { x: 3, y: 1 }, resource: 'food', remaining: 0, revealed: true },
        ],
      }),
      null,
      1,
    );
    expect(v.survivors.map((s) => s.visible)).toEqual([false, true]);
    expect(v.resources.map((r) => [r.texture, r.visible])).toEqual([
      ['res-wood', false],
      ['res-coal', true],
      ['res-food', false],
    ]);
  });

  it('survivor states differ by texture, tint, ring, label or locator', () => {
    const v = buildSceneView(
      mockSnapshot({
        survivors: [
          survivor('a', 'stranded'),
          survivor('b', 'warming', 1, 1, 0.6),
          survivor('c', 'separated'),
          survivor('d', 'worker'),
          survivor('e', 'collapsed'),
        ],
      }),
      null,
      1,
    );
    const [a, b, c, d, e] = v.survivors;
    expect(a?.ring).toBeNull();
    expect(b?.ring?.progress).toBe(0.6);
    expect(c?.locator).toBe(true);
    expect(c?.label).toBe('HELP');
    expect(d?.texture).toBe('worker');
    expect(d?.label).toBe('STOKER');
    expect(e?.angle).toBe(90);
  });

  it('every pad state has a distinct text label and outline/texture (not colour only)', () => {
    const states = ['locked', 'unaffordable', 'affordable', 'confirming', 'building', 'built'] as const;
    const views = states.map((s) => padView(pad('p', s, 0.5)));
    expect(views.map((v) => v.label)).toEqual(['LOCKED', '6 wood', 'BUILD 6 wood', 'BUILD 50%', 'BUILDING 50%', '']);
    const signatures = new Set(views.map((v) => `${v.label}|${v.outline}|${v.texture}`));
    expect(signatures.size).toBe(states.length);
    expect(views[5]?.texture).toBe('shelter');
  });

  it('carry glow at >= 75% and full flag at capacity', () => {
    expect(buildSceneView(mockSnapshot({ player: { carried: 6, capacity: 8 } }), null, 1).player.carryRatio).toBe(0.75);
    expect(buildSceneView(mockSnapshot({ player: { carried: 8, capacity: 8 } }), null, 1).player.carryFull).toBe(true);
  });

  it('warm zone scales with radii and glow follows fuel; blizzard adds overlay', () => {
    const full = buildSceneView(mockSnapshot({ camp: { fuel: 100 } }), null, 1);
    const low = buildSceneView(mockSnapshot({ camp: { fuel: 10 } }), null, 1);
    const out = buildSceneView(mockSnapshot({ camp: { fuel: 0 } }), null, 1);
    expect(full.camp.innerRadiusPx).toBe(2 * TILE_PX);
    expect(full.camp.outerRadiusPx).toBe(4 * TILE_PX);
    expect(full.camp.glow).toBeGreaterThan(low.camp.glow);
    expect(out.camp.furnaceLit).toBe(false);
    const bl = buildSceneView(mockSnapshot({ weather: { stage: 'blizzard', severity: 'severe' } }), null, 1);
    expect(bl.weather.overlayAlpha).toBeGreaterThan(0);
    expect(bl.weather.snowfall).toBe(1);
  });
});

describe('snow tiles', () => {
  it('first render covers every tile with the right depth texture', () => {
    const t = snowTileChanges(mockSnapshot(), null);
    expect(t).toHaveLength(12);
    expect(t[0]).toMatchObject({ index: 0, x: TILE_PX / 2, y: TILE_PX / 2, texture: 'snow-depth-3' });
    expect(t[5]).toMatchObject({ x: 1.5 * TILE_PX, y: 1.5 * TILE_PX, texture: 'snow-depth-1' });
  });
  it('only changed tiles are redrawn through each depth transition 3 -> 0', () => {
    let prev = mockSnapshot().snow;
    for (const d of [2, 1, 0]) {
      const snow = [...prev];
      snow[0] = d;
      const ch = snowTileChanges(mockSnapshot({ snow }), prev);
      expect(ch).toEqual([{ index: 0, x: 16, y: 16, depth: d, texture: `snow-depth-${d}` }]);
      prev = snow;
    }
  });
});

describe('event-driven cues', () => {
  it('maps domain events to positioned cues', () => {
    const snap = mockSnapshot({
      survivors: [survivor('s1', 'following', 1, 2)],
      resources: [{ id: 'r1', position: { x: 3, y: 0 }, resource: 'wood', remaining: 1, revealed: true }],
      events: [
        { tick: 10, type: 'SnowDepthReduced', x: 1, y: 0, depth: 2 },
        { tick: 10, type: 'ResourceCollected', entityId: 'r1', resource: 'wood', amount: 2, remaining: 1 },
        { tick: 10, type: 'SurvivorRescued', survivorId: 's1' },
        { tick: 10, type: 'FuelLow', threshold: 0.3 },
        { tick: 10, type: 'BlizzardStarted', durationSec: 30 },
        { tick: 10, type: 'TutorialPromptShown', promptId: 't1' },
      ],
    });
    const cues = cuesForSnapshot(snap);
    expect(cues.map((c) => c.kind)).toEqual(['snow-puff', 'pickup-burst', 'rescue-chime', 'fuel-low', 'blizzard-start']);
    expect(cues[0]).toMatchObject({ x: 1.5 * TILE_PX, y: 0.5 * TILE_PX, sound: 'shovel' });
    expect(cues[1]).toMatchObject({ x: 3 * TILE_PX, y: 0 });
    expect(cues[2]).toMatchObject({ x: 1 * TILE_PX, y: 2 * TILE_PX });
    expect(cues[3]?.warning).toBe(true);
    expect(cues[4]).toMatchObject({ x: null, warning: true });
  });

  it('reduced particles drops particles but keeps sounds and warnings', () => {
    const snap = mockSnapshot({
      events: [
        { tick: 1, type: 'SnowDepthReduced', x: 0, y: 0, depth: 1 },
        { tick: 1, type: 'BlizzardStarted', durationSec: 30 },
      ],
    });
    const [puff, bliz] = cuesForSnapshot(snap, { reducedParticles: true });
    expect(puff).toMatchObject({ particles: false, sound: 'shovel' });
    expect(bliz).toMatchObject({ warning: true, particles: true });
  });

  it('each tick plays once; rewinds (restart/restore) play again', () => {
    const l = createCueLedger();
    expect(l.claim(5)).toBe(true);
    expect(l.claim(5)).toBe(false);
    expect(l.claim(6)).toBe(true);
    expect(l.claim(0)).toBe(true);
    l.reset();
    expect(l.claim(0)).toBe(true);
  });
});
