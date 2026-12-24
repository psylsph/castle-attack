/**
 * Ammunition table (stage 4, T4.8; spec §11). Special behaviour is described by
 * `effect` data and run by the matching strategy in `game/Projectile.ts`, so new
 * ammo that reuses an effect is a data-only change.
 */
import { z } from 'zod';
import ammunitionJson from './ammunition.json';

export const AMMO_IDS = [
  'stone',
  'fire_pot',
  'plague_barrel',
  'spiked_ball',
  'chain_shot',
  'explosive_barrel',
  'boulder',
  'breach_shot',
  'quake_shot',
  'wildfire_pot',
] as const;
export const ammoIdSchema = z.enum(AMMO_IDS);
export type AmmoId = z.infer<typeof ammoIdSchema>;

const effectSchema = z.discriminatedUnion('id', [
  z.object({
    id: z.literal('burn'),
    damagePerSecond: z.number().positive(),
    duration: z.number().positive(),
    radius: z.number().positive(),
  }),
  z.object({
    id: z.literal('weaken'),
    /** Fraction of durability left while weakened; 0.5 doubles damage taken. */
    durability: z.number().positive().max(1),
    duration: z.number().positive(),
    radius: z.number().positive(),
  }),
  z.object({
    id: z.literal('explode'),
    damage: z.number().positive(),
    radius: z.number().positive(),
  }),
  z.object({
    id: z.literal('pierce'),
    /** Components the shot flies through before it is stopped like any other. */
    maxPierces: z.number().int().positive(),
  }),
  z.object({
    id: z.literal('brittle'),
    /** Extra damage taken while brittle; 0.5 is +50%. */
    damageAmp: z.number().positive(),
    duration: z.number().positive(),
    radius: z.number().positive(),
  }),
]);
export type AmmoEffectDef = z.infer<typeof effectSchema>;

export const ammoDefSchema = z.object({
  name: z.string(),
  /** Total mass (kg); chained ammo splits it between two balls. */
  mass: z.number().positive(),
  damageMultiplier: z.number().positive(),
  /** Fraction of the normal launch speed; default 1. */
  launchSpeed: z.number().positive().max(1).optional(),
  materialMultipliers: z
    .object({
      wood: z.number().positive().optional(),
      stone: z.number().positive().optional(),
      reinforced_stone: z.number().positive().optional(),
      iron: z.number().positive().optional(),
      glass: z.number().positive().optional(),
    })
    .optional(),
  cost: z.number().int().nonnegative(),
  /** Available once the player has reached this level number. */
  unlockLevel: z.number().int().positive(),
  shape: z.enum(['ball', 'barrel']),
  radius: z.number().positive(),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  /** Borrow this ammo's model, tinted with `color`, instead of an own one. */
  modelOf: ammoIdSchema.optional(),
  chained: z.boolean().optional(),
  effect: effectSchema.optional(),
});
export type AmmoDef = z.infer<typeof ammoDefSchema>;

const ammoTableSchema = z.record(ammoIdSchema, ammoDefSchema);
export type AmmoTable = Record<AmmoId, AmmoDef>;

export function loadAmmunition(): AmmoTable {
  return ammoTableSchema.parse(ammunitionJson);
}
