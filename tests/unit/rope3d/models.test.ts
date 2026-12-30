// Every 3D model must build cleanly (no broken points) and stay within its triangle budget.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Figure, HERO_OUTFIT, SURVIVOR_OUTFITS } from '../../../src/render3d/figure';
import { heaterModel, sledMesh } from '../../../src/render3d/gear';
import { gate } from '../../../src/render3d/finale';
import { iceBlock } from '../../../src/render3d/hazards';
import * as P from '../../../src/render3d/props';
import { Wolf } from '../../../src/render3d/wolf';

const mesh = (g: THREE.BufferGeometry): THREE.Mesh => new THREE.Mesh(g);
const WORKER = ['stoker', 'cook', 'builder', 'gatherer'] as const;

const MODELS: readonly (readonly [string, number, () => THREE.Object3D])[] = [
  ...(['furnace', 'workshop', 'shelter', 'kitchen', 'signalTower'] as const).map((b) => [b, 11000, () => P.building(b, 1)] as const),
  ['hero', 12500, () => new Figure(HERO_OUTFIT, true).root],
  ...SURVIVOR_OUTFITS.map((o, i) => [`survivor as ${WORKER[i]}`, 11000, () => {
    const f = new Figure(o, false);
    f.setJob(WORKER[i]!);
    return f.root;
  }] as const),
  ['wolf', 6500, () => new Wolf().root],
  ['pine', 500, () => mesh(P.pineGeometry())],
  ['boulder', 1500, () => P.boulder(3)],
  ...(['wood', 'coal', 'food', 'scrap'] as const).map((r) => [r, 1500, () => mesh(P.supplyGeometry(r))] as const),
  ['tent', 3000, () => P.tent(1)],
  ['campfire', 3000, () => P.campfire()],
  ['debris', 1500, () => P.debris()],
  ['wreck', 1500, () => P.wreck()],
  ['driftwood', 600, () => mesh(P.driftwoodGeometry())],
  ['boat', 5000, () => P.boat()],
  ['snowman', 3500, () => P.snowman()],
  ['lanterns', 2500, () => P.lanternString()],
  ['signpost', 1500, () => P.signpost()],
  ['rope post', 2500, () => P.ropePost()],
  ['coal bin', 1000, () => P.coalBin()],
  ['sled', 3500, () => sledMesh(null)],
  ['heater', 5000, () => heaterModel(false)],
  ['finish gate', 4500, () => gate()],
  ['ice block', 300, () => mesh(iceBlock())],
];

describe('3D models', () => {
  it.each(MODELS)('%s is sound and within %i triangles', (_name, budget, make) => {
    let triangles = 0;
    make().traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const g = o.geometry as THREE.BufferGeometry;
      triangles += g.index!.count / 3;
      for (const key of ['position', 'normal', 'color', 'suv', 'surf']) {
        expect(g.getAttribute(key).array.every(Number.isFinite), key).toBe(true);
      }
    });
    expect(triangles).toBeGreaterThan(0);
    expect(triangles).toBeLessThanOrEqual(budget);
  });
});
