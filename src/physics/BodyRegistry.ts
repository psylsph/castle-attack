/**
 * Rigid-body handle → game entity registry (stage 1, T1.6).
 *
 * Stage 1 only needs add/remove/lookup; from Stage 3 on, collision events
 * use this to map Rapier body handles back to the game-layer entity that
 * owns them.
 */

/**
 * Minimal game-entity handle attached to a rigid body (stage 1 placeholder).
 * Stage 4 replaces this with a proper `GameEntity` reference.
 */
export interface PhysicsEntity {
  /** Game-layer entity id, assigned by the game layer. */
  readonly entityId: number;
}

/** Map of Rapier rigid-body handle → game entity. */
export class BodyRegistry<T = PhysicsEntity> {
  private readonly byHandle = new Map<number, T>();

  add(bodyHandle: number, entity: T): void {
    this.byHandle.set(bodyHandle, entity);
  }

  remove(bodyHandle: number): void {
    this.byHandle.delete(bodyHandle);
  }

  get(bodyHandle: number): T | undefined {
    return this.byHandle.get(bodyHandle);
  }

  has(bodyHandle: number): boolean {
    return this.byHandle.has(bodyHandle);
  }

  /** Number of registered bodies (dev overlay body count). */
  get size(): number {
    return this.byHandle.size;
  }

  clear(): void {
    this.byHandle.clear();
  }
}
