import type * as THREE from 'three';

/** Creates a new mesh for a material key when the pool is empty. */
export type MeshFactory = (materialKey: string) => THREE.Mesh;

/**
 * Minimal mesh pool (stage 1, T1.11 — stub for Stage 3+).
 *
 * Stage 3 (destruction debris) will extend this with lifetime tracking and
 * a hard cap; Stage 1 only proves the get/release contract so Stage 3
 * doesn't need a refactor. Meshes returned by `get()` carry
 * `userData.poolKey` so `release()` can route them back to the right pool.
 */
export class MeshPool {
  private readonly pools = new Map<string, THREE.Mesh[]>();
  private readonly maxSizePerKey: number;
  private readonly factory: MeshFactory;

  constructor(factory: MeshFactory, maxSizePerKey = 64) {
    this.factory = factory;
    this.maxSizePerKey = maxSizePerKey;
  }

  /** Take a mesh for `materialKey` from the pool, creating one if empty. */
  get(materialKey: string): THREE.Mesh {
    const pool = this.pools.get(materialKey);
    const pooled = pool?.pop();
    if (pooled !== undefined) return pooled;
    const mesh = this.factory(materialKey);
    mesh.userData.poolKey = materialKey;
    return mesh;
  }

  /**
   * Return a mesh to the pool: detaches it from its parent. Meshes without
   * a poolKey (not pool-managed) are ignored. Over-cap meshes are dropped
   * for GC (shared geometry/material disposal is a Stage 3 concern).
   */
  release(mesh: THREE.Mesh): void {
    const key = mesh.userData.poolKey as string | undefined;
    if (typeof key !== 'string') return;
    mesh.removeFromParent();
    let pool = this.pools.get(key);
    if (pool === undefined) {
      pool = [];
      this.pools.set(key, pool);
    }
    if (pool.length < this.maxSizePerKey) pool.push(mesh);
  }

  /** Total pooled (available) meshes across all keys. */
  get size(): number {
    let total = 0;
    for (const pool of this.pools.values()) total += pool.length;
    return total;
  }

  clear(): void {
    this.pools.clear();
  }
}
