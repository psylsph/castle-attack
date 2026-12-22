import RAPIER from '@dimforge/rapier3d-compat';
import type {
  ColliderDesc,
  RigidBody,
  RigidBodyDesc,
  Vector,
  World,
} from '@dimforge/rapier3d-compat';
import { BodyRegistry, type PhysicsEntity } from './BodyRegistry';

/** Configuration for {@link PhysicsWorld.create} (spec §9.1). */
export interface PhysicsWorldConfig {
  /** Gravity vector; defaults to earth gravity `{ x: 0, y: -9.81, z: 0 }`. */
  gravity?: Vector;
  /** Rapier solver iterations; left at the engine default when unset. */
  numSolverIterations?: number;
}

const DEFAULT_GRAVITY: Vector = { x: 0, y: -9.81, z: 0 };

/**
 * Thin wrapper around the Rapier world (stage 1, T1.4).
 *
 * Owns the {@link BodyRegistry} so every rigid body created through this
 * world is tracked handle → entity for later collision-event routing.
 *
 * Sleeping is left at Rapier defaults: bodies sleep automatically once
 * below the velocity thresholds (plan note: "verify, don't fight it").
 */
export class PhysicsWorld {
  readonly world: World;
  private readonly registry = new BodyRegistry<PhysicsEntity>();

  private constructor(world: World) {
    this.world = world;
  }

  /**
   * Initialise the compat WASM build (inlined base64 — ROADMAP D10 note)
   * and create the world. Must be awaited once before any body creation.
   */
  static async create(config: PhysicsWorldConfig = {}): Promise<PhysicsWorld> {
    await RAPIER.init();
    const world = new RAPIER.World(config.gravity ?? DEFAULT_GRAVITY);
    if (config.numSolverIterations !== undefined) {
      world.numSolverIterations = config.numSolverIterations;
    }
    return new PhysicsWorld(world);
  }

  /** Advance the simulation by a fixed dt (seconds). */
  step(dt: number): void {
    this.world.timestep = dt;
    this.world.step();
  }

  /** Create a rigid body and register its handle → entity mapping. */
  createRigidBody(desc: RigidBodyDesc, entity: PhysicsEntity): RigidBody {
    const body = this.world.createRigidBody(desc);
    this.registry.add(body.handle, entity);
    return body;
  }

  /** Remove a rigid body and unregister it. */
  removeRigidBody(body: RigidBody): void {
    this.registry.remove(body.handle);
    this.world.removeRigidBody(body);
  }

  /** Create a collider, optionally attached to a parent body. */
  createCollider(desc: ColliderDesc, parent?: RigidBody) {
    return this.world.createCollider(desc, parent);
  }

  /** Registered body count (dev overlay). */
  get bodyCount(): number {
    return this.registry.size;
  }

  getRegistry(): BodyRegistry<PhysicsEntity> {
    return this.registry;
  }
}
