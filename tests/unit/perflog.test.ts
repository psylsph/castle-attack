/** Stage 3 unit tests — PerfLog ring buffer (T3.14). */
import { describe, expect, it } from 'vitest';
import { PerfLog, type PerfSample } from '../../src/core/PerfLog';

function sample(timeMs: number): PerfSample {
  return {
    timeMs,
    fps: 60,
    worstFrameMs: 16,
    bodies: 1,
    awake: 0,
    debris: 0,
    drawCalls: 1,
  };
}

describe('PerfLog', () => {
  it('keeps only the newest samples, oldest first', () => {
    const log = new PerfLog(3);
    for (const t of [1, 2]) log.push(sample(t));
    expect(log.toArray().map((s) => s.timeMs)).toEqual([1, 2]);
    for (const t of [3, 4, 5]) log.push(sample(t));
    expect(log.toArray().map((s) => s.timeMs)).toEqual([3, 4, 5]);
    log.clear();
    expect(log.toArray()).toEqual([]);
  });

  it('rejects an unusable capacity', () => {
    expect(() => new PerfLog(0)).toThrow(RangeError);
  });
});
