/** Stage 3 unit tests — PerfLog ring buffer (T3.14) and DustPuffs (T3.11). */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { PerfLog, type PerfSample } from '../../src/core/PerfLog';
import { DustPuffs } from '../../src/render/DustPuffs';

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

describe('DustPuffs', () => {
  it('removes bursts after their lifetime and reuses them', () => {
    const root = new THREE.Group();
    const dust = new DustPuffs(root);
    dust.spawn({ x: 1, y: 2, z: 3 });
    const first = root.children[0];
    dust.update(0.5);
    expect(dust.activeCount).toBe(1);
    dust.update(0.5);
    expect(dust.activeCount).toBe(0);
    expect(root.children).toHaveLength(0);
    dust.spawn({ x: 0, y: 0, z: 0 });
    expect(root.children[0]).toBe(first);
  });

  it('caps the number of simultaneous bursts', () => {
    const root = new THREE.Group();
    const dust = new DustPuffs(root);
    for (let i = 0; i < 100; i += 1) dust.spawn({ x: i, y: 0, z: 0 });
    expect(dust.activeCount).toBe(24);
    expect(root.children).toHaveLength(24);
    dust.dispose();
    expect(root.children).toHaveLength(0);
  });
});
