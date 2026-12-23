/**
 * Stage 7 unit tests — the preview renderer around the pure integrator
 * (T7.1). Three.js geometries and points work headlessly; no WebGL context.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  integrateBallistic,
  TrajectoryPreview,
} from '../../src/game/TrajectoryPreview';

const RELEASE = {
  position: { x: 0, y: 2, z: 0 },
  velocity: { x: 20, y: 20, z: 0 },
};

function pointsOf(scene: THREE.Object3D): THREE.Points {
  return scene.children[0] as THREE.Points;
}

function buffer(scene: THREE.Object3D): {
  count: number;
  arr: Float32Array;
} {
  const points = pointsOf(scene);
  return {
    count: points.geometry.drawRange.count,
    arr: points.geometry.getAttribute('position').array as Float32Array,
  };
}

describe('TrajectoryPreview', () => {
  it('fills its buffer from a release pose and stops at the ground', () => {
    const scene = new THREE.Object3D();
    new TrajectoryPreview(scene, { maxPoints: 160 }).update(RELEASE);
    const expected = integrateBallistic(
      RELEASE.position,
      RELEASE.velocity,
      -9.81,
      1 / 30,
      160,
      0,
    );
    const { count, arr } = buffer(scene);
    expect(count).toBe(expected.length);
    expect(arr[0]).toBe(RELEASE.position.x);
    expect(arr[1]).toBe(RELEASE.position.y);
    const last = (count - 1) * 3;
    expect(arr[last + 1]).toBeCloseTo(0, 6); // the arc ends on the ground
    expect(arr[last]).toBeCloseTo(expected[count - 1]!.x, 4); // float32 buffer
  });

  it('caps the arc at maxPoints', () => {
    const scene = new THREE.Object3D();
    new TrajectoryPreview(scene, { maxPoints: 5 }).update(RELEASE);
    expect(buffer(scene).count).toBeLessThanOrEqual(5);
  });

  it('shows, hides and disposes', () => {
    const scene = new THREE.Object3D();
    const preview = new TrajectoryPreview(scene);
    expect(pointsOf(scene).visible).toBe(false);
    preview.setVisible(true);
    expect(pointsOf(scene).visible).toBe(true);
    preview.dispose();
    expect(scene.children).toHaveLength(0);
  });

  it('wind pushes the landing point downwind', () => {
    const calm = new THREE.Object3D();
    const windy = new THREE.Object3D();
    new TrajectoryPreview(calm).update(RELEASE);
    new TrajectoryPreview(windy, { wind: { x: 5, z: 0 } }).update(RELEASE);
    const landingX = (scene: THREE.Object3D): number => {
      const { count, arr } = buffer(scene);
      return arr[(count - 1) * 3]!;
    };
    expect(landingX(windy)).toBeGreaterThan(landingX(calm));
  });
});
