import RAPIER from '@dimforge/rapier3d-compat';
import type {
  ColliderDesc,
  ColliderHandle,
  EventQueue,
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
  private readonly eventQueue: EventQueue;
  private readonly registry = new BodyRegistry<PhysicsEntity>();

  private constructor(world: World, eventQueue: EventQueue) {
    this.world = world;
    this.eventQueue = eventQueue;
  }

  /**
   * Initialise the compat WASM build (inlined base64 — ROADMAP D10 note)
   * and create the world. Must be awaited once before any body creation.
   */
  static async create(config: PhysicsWorldConfig = {}): Promise<PhysicsWorld> {
    await RAPIER.init();
    return PhysicsWorld.createReady(config);
  }

  /** Create a world synchronously, once some earlier `create()` has resolved. */
  static createReady(config: PhysicsWorldConfig = {}): PhysicsWorld {
    const world = new RAPIER.World(config.gravity ?? DEFAULT_GRAVITY);
    if (config.numSolverIterations !== undefined) {
      world.numSolverIterations = config.numSolverIterations;
    }
    // autoDrain clears the queue before each step, so draining once per step
    // (T3.7) never accumulates unbounded events.
    const eventQueue = new RAPIER.EventQueue(true);
    return new PhysicsWorld(world, eventQueue);
  }

  /**
   * Advance the simulation by a fixed dt (seconds), collecting this step's
   * collision events into the owned event queue.
   */
  step(dt: number): void {
    this.world.timestep = dt;
    this.world.step(this.eventQueue);
  }

  /**
   * Drain this step's collision start/stop events (T3.7). Call once per step,
   * AFTER `step()`. `started` is true when the pair began touching this step.
   */
  drainCollisionEvents(
    f: (
      handle1: ColliderHandle,
      handle2: ColliderHandle,
      started: boolean,
    ) => void,
  ): void {
    this.eventQueue.drainCollisionEvents(f);
  }

  /** Release the event queue and the world (level teardown). */
  dispose(): void {
    this.eventQueue.free();
    this.world.free();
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
