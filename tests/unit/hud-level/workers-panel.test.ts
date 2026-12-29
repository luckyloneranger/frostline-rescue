// Role selector model (spec 5.10) and whiteout alpha from the sim's visibilityFactor (FR-10).
import { describe, expect, it } from 'vitest';
import { LEVEL_1 } from '../../../src/content/level1';
import { LEVEL_3 } from '../../../src/content/level3';
import { whiteoutAlpha } from '../../../src/ui/whiteout';
import { survivorName, workerPanelModel } from '../../../src/ui/workers';
import { makeSnapshot } from './snapshot-factory';

const worker = { id: 'survivor-ilse', position: { x: 1, y: 1 }, status: 'worker' as const, condition: 100, role: null, progress: 0 };

describe('worker role selector model', () => {
  it('is offered in camp while playing when a worker exists', () => {
    const m = workerPanelModel(makeSnapshot({ survivors: [worker] }));
    expect(m.available).toBe(true);
    expect(m.rows).toEqual([{ survivorId: 'survivor-ilse', name: 'Ilse', role: null }]);
  });

  it('is offered during the blizzard too (it never pauses the world)', () => {
    expect(workerPanelModel(makeSnapshot({ phase: 'blizzard', survivors: [worker] })).available).toBe(true);
  });

  it('is hidden away from camp, while paused, or with no workers', () => {
    expect(workerPanelModel(makeSnapshot({ survivors: [worker], player: { position: { x: 9, y: 9 } } })).available).toBe(false);
    expect(workerPanelModel(makeSnapshot({ phase: 'paused', survivors: [worker] })).available).toBe(false);
    expect(workerPanelModel(makeSnapshot({ survivors: [{ ...worker, status: 'resting' }] })).available).toBe(false);
  });

  it('names survivors from their ids', () => {
    expect(survivorName('survivor-bram')).toBe('Bram');
  });
});

describe('whiteout alpha', () => {
  it('follows visibilityFactor when the sim provides it', () => {
    expect(whiteoutAlpha(LEVEL_3, makeSnapshot({ visibilityFactor: 1 }))).toBe(0);
    expect(whiteoutAlpha(LEVEL_3, makeSnapshot({ visibilityFactor: 0.35 }))).toBeCloseTo(1, 6);
    expect(whiteoutAlpha(LEVEL_3, makeSnapshot({ visibilityFactor: 0.675 }))).toBeCloseTo(0.5, 6);
  });

  it('stays clear for levels without a whiteout', () => {
    expect(whiteoutAlpha(LEVEL_1, makeSnapshot({ weather: { stage: 'blizzard' } }))).toBe(0);
  });
});
