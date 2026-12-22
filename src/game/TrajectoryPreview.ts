/**
 * Trajectory preview (stage 2, T2.7–T2.9; ROADMAP decision D5).
 *
 * An approximate ballistic arc shown while the trebuchet is loaded so the
 * player can aim before firing. Spec §10.3 is explicit that this is an
 * approximation — the real shot is simulated by the trebuchet's physics. The
 * preview is integrated from the *predicted* release pose
 * (Trebuchet.getPredictedRelease()) and calibrated against the simulated shot
 * in docs/balance.md (T2.6 / T2.9).
 *
 * `integrateBallistic` is a pure function so it can be unit-tested against a
 * known ballistic case (T2.13).
 */
import * as THREE from 'three';

/** Minimal 3-component vector (THREE.Vector3 is structurally compatible). */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** A predicted release pose, as produced by Trebuchet.getPredictedRelease(). */
export interface ReleasePose {
  position: Vec3;
  velocity: Vec3;
}

/**
 * Semi-implicit Euler integration of a ballistic arc (constant gravity; no
 * drag/wind in the prototype). Stops at the ground — interpolating the exact
 * crossing for an accurate landing point — or after `maxPoints` steps.
 *
 * Known-case sanity (T2.13): 45° launch, v0=20, g=9.81, from y=0 →
 * range ≈ v0²·sin(2θ)/g = 400/9.81 ≈ 40.77 m.
 */
export function integrateBallistic(
  start: Vec3,
  vel: Vec3,
  gravityY: number,
  dt: number,
  maxPoints: number,
  groundY: number,
  /** Horizontal wind acceleration (m/s²). */
  wind: { x: number; z: number } = { x: 0, z: 0 },
): Vec3[] {
  const pts: Vec3[] = [];
  let x = start.x;
  let y = start.y;
  let z = start.z;
  let vx = vel.x;
  let vy = vel.y;
  let vz = vel.z;

  for (let i = 0; i < maxPoints; i++) {
    pts.push({ x, y, z });
    const px = x;
    const py = y;
    const pz = z;
    vy += gravityY * dt; // semi-implicit: velocity first, then position
    vx += wind.x * dt;
    vz += wind.z * dt;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;
    if (y <= groundY) {
      if (py > groundY) {
        const t = (py - groundY) / (py - y);
        pts.push({ x: px + (x - px) * t, y: groundY, z: pz + (z - pz) * t });
      }
      break;
    }
  }
  return pts;
}

export interface TrajectoryPreviewOptions {
  maxPoints?: number;
  groundY?: number;
  gravityY?: number;
  wind?: { x: number; z: number };
  color?: number;
  pointSize?: number;
}

/**
 * Renders the predicted trajectory as a dotted arc (THREE.Points). Recompute
 * with `update()` on every aim-parameter change — throttled to input events,
 * not per-frame (T2.8).
 */
export class TrajectoryPreview {
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material: THREE.PointsMaterial;
  private readonly points: THREE.Points;
  private readonly maxPoints: number;
  private readonly groundY: number;
  private readonly gravityY: number;
  private readonly wind: { x: number; z: number };

  constructor(scene: THREE.Object3D, options: TrajectoryPreviewOptions = {}) {
    this.maxPoints = options.maxPoints ?? 160;
    this.groundY = options.groundY ?? 0;
    this.gravityY = options.gravityY ?? -9.81;
    this.wind = options.wind ?? { x: 0, z: 0 };

    this.geometry.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(this.maxPoints * 3), 3),
    );
    this.geometry.setDrawRange(0, 0);

    this.material = new THREE.PointsMaterial({
      color: options.color ?? 0xffffff,
      size: options.pointSize ?? 0.55,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.visible = false;
    scene.add(this.points);
  }

  /** Recompute the arc from a predicted release pose. */
  update(release: ReleasePose): void {
    const pts = integrateBallistic(
      release.position,
      release.velocity,
      this.gravityY,
      1 / 30,
      this.maxPoints,
      this.groundY,
      this.wind,
    );
    const attr = this.geometry.getAttribute(
      'position',
    ) as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    let n = 0;
    for (const p of pts) {
      if (n >= this.maxPoints) break;
      arr[n * 3] = p.x;
      arr[n * 3 + 1] = p.y;
      arr[n * 3 + 2] = p.z;
      n++;
    }
    this.geometry.setDrawRange(0, n);
    attr.needsUpdate = true;
  }

  setVisible(visible: boolean): void {
    this.points.visible = visible;
  }

  dispose(): void {
    this.points.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
