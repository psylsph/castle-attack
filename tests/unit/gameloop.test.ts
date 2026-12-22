import { describe, expect, it } from 'vitest';
import { advance, MAX_FRAME_TIME, PHYSICS_STEP } from '../../src/core/GameLoop';

describe('advance() — accumulator time maths (T1.3)', () => {
  it('dt = 0 runs no steps and preserves the leftover accumulator', () => {
    const result = advance(0.005, 0);
    expect(result.steps).toBe(0);
    expect(result.alpha).toBeCloseTo(0.005 / PHYSICS_STEP, 10);
  });

  it('a partial step accumulates into alpha', () => {
    const result = advance(0, PHYSICS_STEP * 0.5);
    expect(result.steps).toBe(0);
    expect(result.alpha).toBeCloseTo(0.5, 10);
  });

  it('exact multiples of STEP run cleanly with alpha ≈ 0', () => {
    for (const n of [1, 2, 3, 5]) {
      const result = advance(0, PHYSICS_STEP * n);
      expect(result.steps).toBe(n);
      expect(result.alpha).toBeCloseTo(0, 6);
    }
  });

  it('leftover carries over between frames', () => {
    // 0.5 step of debt + 0.75 step of frame time = 1 step + 0.25 alpha.
    const result = advance(PHYSICS_STEP * 0.5, PHYSICS_STEP * 0.75);
    expect(result.steps).toBe(1);
    expect(result.alpha).toBeCloseTo(0.25, 6);
  });

  it('huge dt is clamped (spiral-of-death guard)', () => {
    const result = advance(0, 10); // 10 s "tab switch"
    const maxSteps = Math.ceil(MAX_FRAME_TIME / PHYSICS_STEP);
    expect(result.steps).toBeLessThanOrEqual(maxSteps);
    expect(result.alpha).toBeGreaterThanOrEqual(0);
    expect(result.alpha).toBeLessThan(1);
  });

  it('negative dt is ignored', () => {
    const result = advance(0.001, -5);
    expect(result.steps).toBe(0);
    expect(result.alpha).toBeCloseTo(0.001 / PHYSICS_STEP, 10);
  });

  it('alpha always stays within [0, 1)', () => {
    for (const dt of [0, 0.001, 1 / 120, 1 / 60, 0.02, 0.033, 0.1, 0.5]) {
      for (const acc of [0, 0.001, 0.01, 0.05]) {
        const { alpha } = advance(acc, dt);
        expect(alpha).toBeGreaterThanOrEqual(0);
        expect(alpha).toBeLessThan(1);
      }
    }
  });
});
