/**
 * Destruction system (stage 3, T3.11–T3.12; spec §8.4, §9.5, decision D8).
 *
 * Reacts to `component:destroyed` (emitted by the DamageSystem when health
 * reaches zero) and runs the destruction sequence:
 *
 *  1. Detach the component — `Castle.destroyComponent` removes its body (and
 *     with it every joint, so supported sections fall naturally, spec §8.3)
 *     and unhooks its grey-box mesh, which is disposed here.
 *  2. Spawn 2–4 debris chunks: small dynamic cubes tinted with the component's
 *     material colour, launched outward + upward on top of the velocity the
 *     component had when it broke.
 *  3. Push live neighbours away with a radial impulse scaled by the destroyed
 *     component's mass (§9.5 "impact forces to nearby objects").
 *  4. Manage the chunk lifecycle (D8): 8 s lifetime, an opacity fade over the
 *     last 1 s, early despawn below the world floor, and a hard cap of 120
 *     active chunks — the oldest are recycled first.
 *
 * Debris chunks collide (DEBRIS group: ground, castle, projectiles) but never
 * deal damage themselves — destruction is a one-way consequence, so their
 * colliders carry no ActiveEvents. Chunk meshes share one box geometry and are
 * created/disposed per chunk; the cap + lifetime bound memory (≤120 materials).
 * MeshPool-based recycling is a follow-up optimisation if profiling shows GC
 * churn (D8).
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { RigidBody } from '@dimforge/rapier3d-compat';
import type { EventBus, EventPayloads } from '../core/EventBus';
import type { MaterialName } from '../data/materials';
import { INTERACTION_GROUPS } from '../physics/collisionGroups';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { MATERIAL_GREYBOX_COLORS, type Castle } from './CastleBuilder';
import type { Vector3 } from './types';

/** Debris lifecycle tuning (T3.12, decision D8). All keys optional. */
export interface DestructionConfig {
  /** Seconds a chunk lives before despawning. Default 8. */
  lifetime?: number;
  /** Seconds of opacity fade at the end of life. Default 1. */
  fadeDuration?: number;
  /** Chunks below this y despawn early (fell off the world). Default -20. */
  despawnY?: number;
  /** Hard cap on active chunks; oldest recycled first. Default 120. */
  maxDebris?: number;
  /** Random chunk-count range per destroyed component. Default 2–4. */
  debrisMin?: number;
  debrisMax?: number;
  /** Neighbours within this distance (m) are pushed. Default 3.5. */
  blastRadius?: number;
  /**
   * Speed (m/s) a neighbour of equal mass gains at zero distance; falls off
   * linearly to nothing at `blastRadius`. Default 6.
   */
  blastSpeed?: number;
}

export interface DestructionSystemDeps {
  physics: PhysicsWorld;
  castle: Castle;
  eventBus: EventBus;
  /** Where debris meshes are added; `null` for headless tests. */
  debrisRoot: THREE.Group | null;
  /** Randomness source in [0, 1); injectable so tests are repeatable. */
  random?: () => number;
}

type DestroyedPayload = EventPayloads['component:destroyed'];

interface DebrisChunk {
  mesh: THREE.Mesh;
  body: RigidBody;
  /** Internal-clock seconds at which the chunk spawned. */
  bornAt: number;
}

/** Debris entity ids start here (ground=0, trebuchet=1–4, castle=100+). */
const DEBRIS_ENTITY_BASE = 1000;
const DEBRIS_SIZE = 0.3; // chunk edge length (m)
const DEBRIS_MASS = 2; // kg per chunk
/**
 * Fastest a blast may leave a neighbour (m/s). Several components breaking at
 * once each add a push; unlimited, that throws blocks clear of the level.
 */
const MAX_BLAST_RESULT_SPEED = 12;
/** Spawn jitter (m) and launch-velocity spread / upward range (m/s). */
const SPAWN_JITTER = 0.4;
const LAUNCH_SPREAD = 8;
const LAUNCH_UP_MIN = 3;
const LAUNCH_UP_VAR = 5;

const DEFAULTS: Required<DestructionConfig> = {
  lifetime: 8,
  fadeDuration: 1,
  despawnY: -20,
  maxDebris: 120,
  debrisMin: 2,
  debrisMax: 4,
  blastRadius: 3.5,
  blastSpeed: 6,
};

/**
 * Radial impulse magnitude (N·s) on a neighbour at `distance` from a destroyed
 * component of `mass` kg. Pure for unit tests.
 */
export function blastImpulse(
  mass: number,
  distance: number,
  radius: number,
  speed: number,
): number {
  if (radius <= 0 || distance >= radius) return 0;
  return mass * speed * (1 - distance / radius);
}

export class DestructionSystem {
  private readonly physics: PhysicsWorld;
  private readonly castle: Castle;
  private readonly debrisRoot: THREE.Group | null;
  private readonly cfg: Required<DestructionConfig>;
  private readonly geometry: THREE.BoxGeometry;
  private readonly chunks: DebrisChunk[] = [];
  private readonly unsubscribe: () => void;
  private readonly random: () => number;
  private clock = 0;
  private nextEntityId = DEBRIS_ENTITY_BASE;

  constructor(deps: DestructionSystemDeps, config: DestructionConfig = {}) {
    this.physics = deps.physics;
    this.castle = deps.castle;
    this.debrisRoot = deps.debrisRoot;
    this.random = deps.random ?? Math.random;
    this.cfg = {
      lifetime: config.lifetime ?? DEFAULTS.lifetime,
      fadeDuration: config.fadeDuration ?? DEFAULTS.fadeDuration,
      despawnY: config.despawnY ?? DEFAULTS.despawnY,
      maxDebris: config.maxDebris ?? DEFAULTS.maxDebris,
      debrisMin: config.debrisMin ?? DEFAULTS.debrisMin,
      debrisMax: config.debrisMax ?? DEFAULTS.debrisMax,
      blastRadius: config.blastRadius ?? DEFAULTS.blastRadius,
      blastSpeed: config.blastSpeed ?? DEFAULTS.blastSpeed,
    };
    this.geometry = new THREE.BoxGeometry(
      DEBRIS_SIZE,
      DEBRIS_SIZE,
      DEBRIS_SIZE,
    );
    this.unsubscribe = deps.eventBus.on('component:destroyed', (payload) => {
      this.onComponentDestroyed(payload);
    });
  }

  /** Active debris chunk count (cap enforcement + dev overlay). */
  get debrisCount(): number {
    return this.chunks.length;
  }

  /** Fastest chunk's speed (m/s); 0 with no debris (settle detection). */
  maxDebrisSpeed(): number {
    let max = 0;
    for (const { body } of this.chunks) {
      const v = body.linvel();
      max = Math.max(max, Math.hypot(v.x, v.y, v.z));
    }
    return max;
  }

  /**
   * Age, fade, cull and sync debris chunks. Call once per physics step.
   */
  update(dt: number): void {
    this.clock += dt;
    const fadeStart = this.cfg.lifetime - this.cfg.fadeDuration;
    for (let i = this.chunks.length - 1; i >= 0; i--) {
      const chunk = this.chunks[i];
      if (chunk === undefined) continue;
      const t = chunk.body.translation();
      const age = this.clock - chunk.bornAt;
      if (age >= this.cfg.lifetime || t.y < this.cfg.despawnY) {
        this.despawnAt(i);
        continue;
      }
      chunk.mesh.position.set(t.x, t.y, t.z);
      const r = chunk.body.rotation();
      chunk.mesh.quaternion.set(r.x, r.y, r.z, r.w);
      if (age >= fadeStart) {
        const mat = chunk.mesh.material as THREE.MeshStandardMaterial;
        mat.opacity = Math.max(0, 1 - (age - fadeStart) / this.cfg.fadeDuration);
      }
    }
  }

  /** Despawn all chunks, unsubscribe from the bus, free the shared geometry. */
  dispose(): void {
    this.unsubscribe();
    for (let i = this.chunks.length - 1; i >= 0; i--) this.despawnAt(i);
    this.geometry.dispose();
  }

  // ------------------------------------------------------------ internals

  private onComponentDestroyed(payload: DestroyedPayload): void {
    const component = this.castle.getComponent(payload.metadata.id);
    if (component === undefined || component.destroyed) return;
    // Read before detaching: the body is gone afterwards.
    const inherited = component.body.linvel();
    const mass = component.body.mass();
    // Detach: body (+ joints) removed, mesh unhooked and disposed.
    const mesh = this.castle.destroyComponent(payload.metadata.id);
    if (mesh !== null) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
      mesh.removeFromParent();
    }
    this.pushNeighbours(payload.position, mass);
    const span = this.cfg.debrisMax - this.cfg.debrisMin;
    const count = this.cfg.debrisMin + Math.floor(this.random() * (span + 1));
    for (let i = 0; i < count; i++) {
      this.spawnChunk(payload.position, payload.metadata.material, inherited);
    }
    // Hard cap: recycle the oldest chunks first.
    while (this.chunks.length > this.cfg.maxDebris) this.despawnAt(0);
  }

  private pushNeighbours(from: Vector3, mass: number): void {
    const { blastRadius, blastSpeed } = this.cfg;
    for (const c of this.castle.components.values()) {
      if (c.destroyed || !c.body.isDynamic()) continue;
      const t = c.body.translation();
      const dx = t.x - from.x;
      const dy = t.y - from.y;
      const dz = t.z - from.z;
      const distance = Math.hypot(dx, dy, dz);
      const impulse = blastImpulse(mass, distance, blastRadius, blastSpeed);
      if (impulse === 0 || distance < 1e-6) continue; // no direction to push
      const k = impulse / distance;
      c.body.applyImpulse({ x: dx * k, y: dy * k, z: dz * k }, true);
      const v = c.body.linvel();
      const speed = Math.hypot(v.x, v.y, v.z);
      if (speed > MAX_BLAST_RESULT_SPEED) {
        const s = MAX_BLAST_RESULT_SPEED / speed;
        c.body.setLinvel({ x: v.x * s, y: v.y * s, z: v.z * s }, true);
      }
    }
  }

  private spawnChunk(
    at: Vector3,
    material: MaterialName,
    inherited: Vector3,
  ): void {
    const jitter = () => (this.random() - 0.5) * SPAWN_JITTER;
    const half = DEBRIS_SIZE / 2;
    const body = this.physics.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(at.x + jitter(), at.y + jitter(), at.z + jitter())
        .setLinvel(
          inherited.x + (this.random() - 0.5) * LAUNCH_SPREAD,
          inherited.y + LAUNCH_UP_MIN + this.random() * LAUNCH_UP_VAR,
          inherited.z + (this.random() - 0.5) * LAUNCH_SPREAD,
        ),
      { entityId: this.nextEntityId++ },
    );
    this.physics.createCollider(
      RAPIER.ColliderDesc.cuboid(half, half, half)
        .setMass(DEBRIS_MASS)
        .setFriction(0.6)
        .setRestitution(0.2)
        .setCollisionGroups(INTERACTION_GROUPS.DEBRIS),
      body,
    );

    const mesh = new THREE.Mesh(
      this.geometry,
      new THREE.MeshStandardMaterial({
        color: MATERIAL_GREYBOX_COLORS[material],
        transparent: true,
        roughness: 0.9,
      }),
    );
    const t0 = body.translation();
    mesh.position.set(t0.x, t0.y, t0.z);
    mesh.castShadow = true;
    this.debrisRoot?.add(mesh);
    this.chunks.push({ mesh, body, bornAt: this.clock });
  }

  private despawnAt(index: number): void {
    const chunk = this.chunks[index];
    if (chunk === undefined) return;
    this.chunks.splice(index, 1);
    this.physics.removeRigidBody(chunk.body);
    (chunk.mesh.material as THREE.Material).dispose();
    chunk.mesh.removeFromParent();
  }
}