/**
 * Dust puffs (stage 3, T3.11 step 4): a short burst of points where a component
 * broke. Deliberately simple; the full effects library is stage 5.
 *
 * Bursts are pooled and capped: past the cap the oldest burst is reused, so a
 * large collapse allocates nothing new.
 */
import * as THREE from 'three';

const PARTICLES = 24;
const LIFETIME = 0.9; // s
const MAX_BURSTS = 24;
const SPREAD_SPEED = 3; // m/s
const START_OPACITY = 0.7;
const DUST_COLOR = 0xcbbfa8;

interface Burst {
  points: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  positions: THREE.BufferAttribute;
  velocities: Float32Array;
  age: number;
}

export class DustPuffs {
  private readonly parent: THREE.Object3D;
  private readonly active: Burst[] = [];
  private readonly idle: Burst[] = [];

  constructor(parent: THREE.Object3D) {
    this.parent = parent;
  }

  get activeCount(): number {
    return this.active.length;
  }

  spawn(at: { x: number; y: number; z: number }): void {
    let burst = this.idle.pop();
    if (burst === undefined && this.active.length >= MAX_BURSTS) {
      burst = this.active.shift();
    }
    burst ??= createBurst();

    for (let i = 0; i < PARTICLES; i += 1) {
      burst.positions.setXYZ(i, at.x, at.y, at.z);
      burst.velocities[i * 3] = (Math.random() - 0.5) * 2 * SPREAD_SPEED;
      burst.velocities[i * 3 + 1] = Math.random() * SPREAD_SPEED;
      burst.velocities[i * 3 + 2] = (Math.random() - 0.5) * 2 * SPREAD_SPEED;
    }
    burst.positions.needsUpdate = true;
    burst.points.material.opacity = START_OPACITY;
    burst.age = 0;
    this.active.push(burst);
    this.parent.add(burst.points);
  }

  /** Advance every burst; call once per rendered frame with seconds elapsed. */
  update(dt: number): void {
    for (let b = this.active.length - 1; b >= 0; b -= 1) {
      const burst = this.active[b];
      if (burst === undefined) continue;
      burst.age += dt;
      if (burst.age >= LIFETIME) {
        burst.points.removeFromParent();
        this.active.splice(b, 1);
        this.idle.push(burst);
        continue;
      }
      const array = burst.positions.array;
      for (let i = 0; i < array.length; i += 1) {
        array[i] = (array[i] ?? 0) + (burst.velocities[i] ?? 0) * dt;
      }
      burst.positions.needsUpdate = true;
      burst.points.material.opacity =
        START_OPACITY * (1 - burst.age / LIFETIME);
    }
  }

  dispose(): void {
    for (const burst of [...this.active, ...this.idle]) {
      burst.points.removeFromParent();
      burst.points.geometry.dispose();
      burst.points.material.dispose();
    }
    this.active.length = 0;
    this.idle.length = 0;
  }
}

function createBurst(): Burst {
  const positions = new THREE.BufferAttribute(
    new Float32Array(PARTICLES * 3),
    3,
  );
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', positions);
  const points = new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      color: DUST_COLOR,
      size: 0.6,
      transparent: true,
      depthWrite: false,
    }),
  );
  // Particles move without the bounding sphere being recomputed.
  points.frustumCulled = false;
  return {
    points,
    positions,
    velocities: new Float32Array(PARTICLES * 3),
    age: 0,
  };
}
