/** Stage 5 — synthesised sounds (T5.10). */
import { describe, expect, it } from 'vitest';
import { LOOPS, SOUND_NAMES, synthesise } from '../../src/audio/synth';

const RATE = 22050;

describe('synthesise', () => {
  it.each(SOUND_NAMES)('%s is audible, in range and click-free', (name) => {
    const samples = synthesise(name, RATE);
    let peak = 0;
    for (const s of samples) {
      if (!Number.isFinite(s)) throw new Error(`${name} is not finite`);
      peak = Math.max(peak, Math.abs(s));
    }
    expect(peak).toBeGreaterThan(0.05);
    expect(peak).toBeLessThanOrEqual(1);
    if (LOOPS.has(name)) return;
    expect(Math.abs(samples[0] ?? 1)).toBeLessThan(0.05);
    expect(Math.abs(samples.at(-1) ?? 1)).toBeLessThan(0.05);
  });

  it('is the same every time', () => {
    expect(synthesise('collapse', RATE)).toEqual(synthesise('collapse', RATE));
  });
});
