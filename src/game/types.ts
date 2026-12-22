/**
 * Castle data types (stage 3, T3.3; spec §13, §8.4).
 *
 * Zod-validated interfaces for level castle data: every component and
 * connection is checked at load time so a malformed level fails loudly instead
 * of spawning garbage bodies. `material` is constrained to the known material
 * set (see `materials.ts`) rather than a bare string, catching typos early.
 */
import { z } from 'zod';
import { materialNameSchema, type MaterialName } from '../data/materials';

// Re-exported so game-type consumers (EventBus, CastleBuilder, …) can pull
// MaterialName from this module alongside the castle entity types.
export type { MaterialName };

export const vector3Schema = z.object({
  x: z.number(),
  y: z.number(),
  z: z.number(),
});
export type Vector3 = z.infer<typeof vector3Schema>;

export const castleComponentSchema = z.object({
  id: z.string(),
  model: z.string(),
  position: vector3Schema,
  rotation: vector3Schema,
  scale: vector3Schema,
  material: materialNameSchema,
  health: z.number(),
  physics: z.object({
    bodyType: z.enum(['fixed', 'dynamic']),
    collider: z.string(),
    mass: z.number().optional(),
    friction: z.number().optional(),
    restitution: z.number().optional(),
  }),
  isTarget: z.boolean().optional(),
});
export type CastleComponent = z.infer<typeof castleComponentSchema>;

export const castleConnectionSchema = z.object({
  id: z.string(),
  componentA: z.string(),
  componentB: z.string(),
  type: z.enum(['fixed', 'revolute', 'rope', 'spring']),
  breakForce: z.number().optional(),
});
export type CastleConnection = z.infer<typeof castleConnectionSchema>;

/**
 * Health states (spec §8.4). Stage 3 renders these as tint/darkening; crack
 * textures / mesh swaps arrive in Stage 5.
 */
export type HealthState = 'healthy' | 'damaged' | 'critical' | 'destroyed';

/**
 * Map a component's current health to its visual state (T3.9):
 * healthy > ⅔ · damaged > ⅓ · critical > 0 · destroyed ≤ 0. Pure so it can be
 * unit-tested (T3.16) and reused by the damage + render systems.
 */
export function healthStateFor(hp: number, maxHp: number): HealthState {
  if (hp <= 0) return 'destroyed';
  if (maxHp <= 0) return 'critical'; // degenerate; materials always have hp > 0
  const frac = hp / maxHp;
  if (frac > 2 / 3) return 'healthy';
  if (frac > 1 / 3) return 'damaged';
  return 'critical';
}

/**
 * Runtime record for a built component (T3.4): the mutable health plus the
 * handles needed to find its mesh and physics body later.
 */
export interface ComponentMetadata {
  id: string;
  hp: number;
  maxHp: number;
  material: MaterialName;
  isTarget: boolean;
  meshId: string;
  bodyHandle: number;
}
