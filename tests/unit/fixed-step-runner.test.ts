import { describe, expect, it } from 'vitest';
import { createFixedStepRunner } from '../../src/app/fixed-step-runner';

describe('fixed-step runner', () => {
  it('accumulates 50 ms steps', () => {
    const r = createFixedStepRunner();
    expect(r.advance(16).steps).toBe(0);
    expect(r.advance(16).steps).toBe(0);
    const out = r.advance(20);
    expect(out.steps).toBe(1);
    expect(out.alpha).toBeCloseTo(2 / 50);
  });
  it('caps catch-up at five steps and drops the backlog', () => {
    const r = createFixedStepRunner();
    const out = r.advance(1000);
    expect(out).toEqual({ steps: 5, alpha: 0, dropped: true });
    expect(r.advance(10).steps).toBe(0);
  });
  it('runs no steps while paused', () => {
    const r = createFixedStepRunner();
    r.setPaused(true);
    expect(r.advance(500).steps).toBe(0);
    r.setPaused(false);
    expect(r.advance(50).steps).toBe(1);
  });
});
