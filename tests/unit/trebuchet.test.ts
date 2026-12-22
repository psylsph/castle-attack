/**
 * Stage 2 unit tests (T2.13, with the T2.9 accuracy check).
 *
 * Two layers:
 * 1. `integrateBallistic` — the pure preview integrator, checked against the
 *    known 45° / v0=20 / g=9.81 ballistic case (range ≈ v0²/g).
 * 2. The trebuchet rigid-body core, driven headlessly (scene = null) through
 *    real Rapier steps: release-angle threshold detection from the continuous
 *    arm-angle series, preview-vs-simulation accuracy, the reset cycle, and
 *    pullback → release-speed monotonicity. This is decision D4's "real
 *    simulation, not animation" verified without a browser.
 */
import { describe, expect, it } from 'vitest';
import { integrateBallistic } from '../../src/game/TrajectoryPreview';
import { Trebuchet, type TrebuchetConfig } from '../../src/game/Trebuchet';
import { PhysicsWorld } from '../../src/physics/PhysicsWorld';
import { PHYSICS_STEP } from '../../src/core/GameLoop';

const DEG = Math.PI / 180;
const RELEASE_BASE_DEG = 135;

async function makeTrebuchet(
  config: Partial<TrebuchetConfig> = {},
): Promise<Trebuchet> {
  const physics = await PhysicsWorld.create({ numSolverIterations: 8 });
  return new Trebuchet(physics, null, config);
}

interface ReleaseCapture {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  frame: number;
  /** Continuous arm angle (deg) on the frame the projectile released. */
  releaseAngleDeg: number;
  /** Continuous arm angle (deg) on the frame before release. */
  prevAngleDeg: number;
}

/**
 * Fire and step until the projectile releases. The release pose is captured
 * immediately after `fixedUpdate` (which flips the projectile to dynamic and
 * sets its launch velocity) and *before* the next `physics.step`, so it is the
 * exact release state with no post-release gravity/position drift.
 */
function fireToRelease(treb: Trebuchet): ReleaseCapture {
  treb.fire();
  const angles: number[] = [];
  for (let i = 0; i < 900; i++) {
    treb.fixedUpdate(PHYSICS_STEP);
    angles.push(treb.getArmAngleDeg());
    if (treb.state === 'released') {
      const p = treb.getProjectilePosition();
      const v = treb.getProjectileVelocity();
      return {
        x: p.x,
        y: p.y,
        z: p.z,
        vx: v.x,
        vy: v.y,
        vz: v.z,
        frame: i,
        releaseAngleDeg: angles.at(-1) ?? Number.NaN,
        prevAngleDeg: angles.at(-2) ?? Number.NaN,
      };
    }
    treb.physics.step(PHYSICS_STEP);
  }
  throw new Error('projectile was never released within 900 steps');
}

describe('integrateBallistic — known ballistic case (T2.13)', () => {
  const v0 = 20;
  const theta = 45 * DEG;
  const start = { x: 0, y: 0, z: 0 };
  const vel = { x: v0 * Math.cos(theta), y: v0 * Math.sin(theta), z: 0 };

  it('range matches v0²·sin(2θ)/g within numerical tolerance', () => {
    const pts = integrateBallistic(start, vel, -9.81, 1 / 60, 10000, 0);
    const last = pts.at(-1);
    if (last === undefined) throw new Error('integrator produced no points');
    const expected = (v0 * v0) / 9.81; // sin(2·45°) = 1 → 40.77 m
    // Semi-implicit Euler lands ~0.6% short at dt=1/60; allow ±2%.
    expect(last.x).toBeGreaterThan(expected * 0.98);
    expect(last.x).toBeLessThan(expected * 1.02);
  });

  it('apex matches v0²·sin²θ/(2g) within numerical tolerance', () => {
    const pts = integrateBallistic(start, vel, -9.81, 1 / 60, 10000, 0);
    const apex = Math.max(...pts.map((p) => p.y));
    const expected = (v0 * v0 * Math.sin(theta) ** 2) / (2 * 9.81); // 10.19 m
    expect(apex).toBeGreaterThan(expected * 0.98);
    expect(apex).toBeLessThan(expected * 1.02);
  });

  it('stops exactly at the ground plane', () => {
    const pts = integrateBallistic(start, vel, -9.81, 1 / 60, 10000, 0);
    const last = pts.at(-1);
    if (last === undefined) throw new Error('integrator produced no points');
    expect(last.y).toBe(0); // interpolated ground crossing
    expect(pts.length).toBeGreaterThan(100);
  });

  it('honours the maxPoints cap when the arc has not landed', () => {
    // High launch: still well above ground after 10 steps at dt=1/60.
    const pts = integrateBallistic(
      { x: 0, y: 0, z: 0 },
      { x: 10, y: 50, z: 0 },
      -9.81,
      1 / 60,
      10,
      0,
    );
    expect(pts.length).toBe(10);
  });
});

describe('Trebuchet headless physics (D4, T2.13)', () => {
  it('releases when the continuous arm angle crosses the release threshold', async () => {
    const treb = await makeTrebuchet();
    const cap = fireToRelease(treb);
    // Default releaseAngle = 0 → threshold at 135°.
    expect(cap.releaseAngleDeg).toBeLessThanOrEqual(RELEASE_BASE_DEG);
    expect(cap.prevAngleDeg).toBeGreaterThan(RELEASE_BASE_DEG);
    expect(cap.frame).toBeGreaterThan(1);
    treb.dispose();
  });

  it('shifts the release threshold with the release-angle parameter', async () => {
    const treb = await makeTrebuchet({ releaseAngleDeg: 15 });
    const cap = fireToRelease(treb);
    const threshold = RELEASE_BASE_DEG + 15;
    expect(cap.releaseAngleDeg).toBeLessThanOrEqual(threshold);
    expect(cap.prevAngleDeg).toBeGreaterThan(threshold);
    treb.dispose();
  });

  it('preview release pose is within ~10% of the simulated shot (T2.9)', async () => {
    const treb = await makeTrebuchet();
    const pred = treb.getPredictedRelease();
    const cap = fireToRelease(treb);
    const vPred = Math.hypot(pred.velocity.x, pred.velocity.y, pred.velocity.z);
    const vAct = Math.hypot(cap.vx, cap.vy, cap.vz);
    const speedErr = Math.abs(vAct - vPred) / vPred;
    expect(speedErr).toBeLessThan(0.1);
    const posErr = Math.hypot(
      cap.x - pred.position.x,
      cap.y - pred.position.y,
      cap.z - pred.position.z,
    );
    expect(posErr).toBeLessThan(0.8);
    treb.dispose();
  });

  it('launches the projectile upward and forward (physics-driven)', async () => {
    const treb = await makeTrebuchet();
    const cap = fireToRelease(treb);
    const speed = Math.hypot(cap.vx, cap.vy, cap.vz);
    expect(cap.vy).toBeGreaterThan(0); // lofted
    expect(cap.vx).toBeGreaterThan(0); // downrange (+X)
    expect(speed).toBeGreaterThan(15);
    expect(speed).toBeLessThan(45);
    treb.dispose();
  });

  it('resets to loaded after the shot resolves', async () => {
    const treb = await makeTrebuchet();
    treb.fire();
    let steps = 0;
    while (treb.state !== 'loaded' && steps < 1500) {
      treb.fixedUpdate(PHYSICS_STEP);
      treb.physics.step(PHYSICS_STEP);
      steps++;
    }
    expect(treb.state).toBe('loaded');
    treb.dispose();
  });

  it('more pullback produces a faster release', async () => {
    const low = await makeTrebuchet({ pullbackDeg: 10 });
    const high = await makeTrebuchet({ pullbackDeg: 170 });
    const capLow = fireToRelease(low);
    const capHigh = fireToRelease(high);
    const vLow = Math.hypot(capLow.vx, capLow.vy, capLow.vz);
    const vHigh = Math.hypot(capHigh.vx, capHigh.vy, capHigh.vz);
    expect(vHigh).toBeGreaterThan(vLow);
    low.dispose();
    high.dispose();
  });
});