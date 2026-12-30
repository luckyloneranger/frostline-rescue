// Which buildings turn glassy: only those that stand between the camera and the hero.
import { expect, it } from 'vitest';
import { LEVELS } from '../../../src/content/levels';
import { hides, hidingHeight } from '../../../src/render3d/contact';
import { solidsWith } from '../../../src/sim/footprints';

const level = LEVELS[0]!;
const hut = solidsWith(level, (id) => id === 'pad-shelter-1', 0).find((s) => s.id === 'pad-shelter-1')!;
const PITCH = 0.9;

it('a hut hides someone right behind it, seen from any side', () => {
  const h = hidingHeight('shelter', 1);
  for (const yaw of [0, 1, 2.5, -1.2]) {
    const at = (d: number): [number, number] => [hut.x - Math.sin(yaw) * d, hut.y - Math.cos(yaw) * d];
    expect(hides(hut, h, ...at(0.9), yaw, PITCH)).toBe(true);
    expect(hides(hut, h, ...at(-1.2), yaw, PITCH)).toBe(false); // in front of it
    expect(hides(hut, h, ...at(3.5), yaw, PITCH)).toBe(false); // well clear of it
  }
});

it('the lattice tower never fades, and a taller furnace hides more', () => {
  expect(hidingHeight('signalTower', 1)).toBe(0);
  expect(hides(hut, 0, hut.x, hut.y - 0.9, 0, PITCH)).toBe(false);
  expect(hidingHeight('furnace', 3)).toBeGreaterThan(hidingHeight('furnace', 1));
});
