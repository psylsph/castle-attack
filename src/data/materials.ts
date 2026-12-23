/**
 * Material data + validation (stage 3, T3.1–T3.2; spec §9.3).
 *
 * The material table lives in `materials.json` (data-driven, per the plan) and
 * is validated against a Zod schema at load time so a malformed table fails
 * loudly at boot rather than silently mis-simulating.
 *
 * `damageMultiplier` is the per-material scale used by the damage formula
 * (T3.8: `damage = impactEnergy * materialDamageMult * projectileDamageMult`).
 * All materials start at the 1.0 baseline (wood is the reference); durability
 * differences are carried by `hp`. Stage 4 balance work can retune per
 * material without touching code.
 */
import { z } from 'zod';
import materialsJson from './materials.json';

/** The five materials the grey-box prototype supports (spec §9.3). */
export const MATERIAL_NAMES = [
  'wood',
  'stone',
  'reinforced_stone',
  'iron',
  'glass',
] as const;

export const materialNameSchema = z.enum(MATERIAL_NAMES);
export type MaterialName = z.infer<typeof materialNameSchema>;

export const materialDefSchema = z.object({
  /** kg/m³ — mass = collider volume × density unless physics.mass overrides. */
  density: z.number().positive(),
  /** Hit points before the component is destroyed. */
  hp: z.number().positive(),
  /** Damage scale applied to this material (baseline 1.0; tuning hook). */
  damageMultiplier: z.number().positive(),
  notes: z.string().optional(),
});
export type MaterialDef = z.infer<typeof materialDefSchema>;

/**
 * Explicit per-material keys (not `z.record`) so the table must contain exactly
 * the five known materials — a missing or extra entry fails validation.
 */
export const materialsTableSchema = z.object({
  wood: materialDefSchema,
  stone: materialDefSchema,
  reinforced_stone: materialDefSchema,
  iron: materialDefSchema,
  glass: materialDefSchema,
});
export type MaterialTable = z.infer<typeof materialsTableSchema>;

/**
 * Validate + return the bundled material table. Throws a `ZodError` on a
 * malformed table; callers booting the game should surface that in the dev
 * overlay (T3.2: "fail loudly").
 */
export function loadMaterials(): MaterialTable {
  return materialsTableSchema.parse(materialsJson);
}
