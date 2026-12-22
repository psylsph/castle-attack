/**
 * Level format + loader (stage 4, T4.1–T4.2; spec §13).
 *
 * Every level is validated before any physics exists. Failures come back as a
 * {@link LevelError} listing the JSON path of each problem, so the UI can show
 * them instead of crashing. Unknown fields are errors in development and
 * warnings in production.
 */
import { z } from 'zod';
import { ammoIdSchema } from '../data/ammunition';
import {
  castleComponentSchema,
  castleConnectionSchema,
  vector3Schema,
} from './types';

export const terrainDefinitionSchema = z.object({
  model: z.string().optional(),
  position: vector3Schema,
  scale: vector3Schema,
  material: z.string(),
  /** A box, or a flat-topped mound (`game/hill.ts`). */
  collider: z.enum(['box', 'hill']),
});
export type TerrainDefinition = z.infer<typeof terrainDefinitionSchema>;

export const winConditionSchema = z.object({
  type: z.enum(['destroyPercentage', 'destroySpecific', 'destroyTarget']),
  /** Percent (0–100] of castle mass, or of the listed / flagged targets. */
  threshold: z.number().positive().max(100),
  targetIds: z.array(z.string()).optional(),
});
export type WinCondition = z.infer<typeof winConditionSchema>;

export const loseConditionSchema = z.object({
  type: z.enum(['ammoDepleted', 'timeExpired', 'castleStable']),
});
export type LoseCondition = z.infer<typeof loseConditionSchema>;

export const TREBUCHET_FEATURES = ['counterweight', 'sling'] as const;
export type TrebuchetFeature = (typeof TREBUCHET_FEATURES)[number];

export const levelSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    description: z.string(),
    version: z.string(),
    difficulty: z.union([
      z.literal(1),
      z.literal(2),
      z.literal(3),
      z.literal(4),
      z.literal(5),
    ]),
    requiredStars: z.number().int().nonnegative(),
    maxAmmo: z.number().int().positive(),
    timeLimit: z.number().positive().optional(),
    environment: z.object({
      gravity: vector3Schema,
      wind: vector3Schema,
      background: z.string(),
      terrain: z.array(terrainDefinitionSchema),
    }),
    trebuchet: z.object({
      position: vector3Schema,
      model: z.string(),
      defaultCounterweightMass: z.number().min(100).max(500),
      unlockedFeatures: z.array(z.enum(TREBUCHET_FEATURES)),
    }),
    castle: z.object({
      components: z.array(castleComponentSchema).min(1),
      connections: z.array(castleConnectionSchema),
    }),
    winConditions: z.array(winConditionSchema).min(1),
    loseConditions: z.array(loseConditionSchema).min(1),
    availableAmmo: z.array(ammoIdSchema).min(1),
    parScore: z.number().positive().optional(),
  })
  .superRefine((level, ctx) => {
    const issue = (path: (string | number)[], message: string): void => {
      ctx.addIssue({ code: 'custom', path, message });
    };
    const ids = new Set<string>();
    level.castle.components.forEach((c, i) => {
      if (ids.has(c.id)) {
        issue(['castle', 'components', i, 'id'], `duplicate id "${c.id}"`);
      }
      ids.add(c.id);
    });
    level.castle.connections.forEach((c, i) => {
      for (const key of ['componentA', 'componentB'] as const) {
        if (!ids.has(c[key])) {
          issue(
            ['castle', 'connections', i, key],
            `unknown component "${c[key]}"`,
          );
        }
      }
    });
    level.winConditions.forEach((w, i) => {
      if (w.type === 'destroySpecific' && (w.targetIds ?? []).length === 0) {
        issue(['winConditions', i, 'targetIds'], 'needs at least one id');
      }
      (w.targetIds ?? []).forEach((id, t) => {
        if (!ids.has(id)) {
          issue(
            ['winConditions', i, 'targetIds', t],
            `unknown component "${id}"`,
          );
        }
      });
      if (
        w.type === 'destroyTarget' &&
        !level.castle.components.some((c) => c.isTarget === true)
      ) {
        issue(['winConditions', i], 'no component has isTarget');
      }
    });
    if (!level.availableAmmo.includes('stone')) {
      // Everything else costs points, so the player could be unable to fire.
      issue(['availableAmmo'], 'must include "stone"');
    }
    if (
      level.loseConditions.some((l) => l.type === 'timeExpired') &&
      level.timeLimit === undefined
    ) {
      issue(['timeLimit'], 'timeExpired needs a timeLimit');
    }
  });
export type Level = z.infer<typeof levelSchema>;

export class LevelError extends Error {
  readonly problems: readonly string[];

  constructor(id: string, problems: readonly string[]) {
    super(`Level "${id}" is invalid:\n${problems.join('\n')}`);
    this.name = 'LevelError';
    this.problems = problems;
  }
}

/** Paths present in `input` that the schema dropped from `parsed`. */
export function unknownFields(
  input: unknown,
  parsed: unknown,
  path = '',
): string[] {
  if (
    typeof input !== 'object' ||
    input === null ||
    typeof parsed !== 'object' ||
    parsed === null
  ) {
    return [];
  }
  const known = parsed as Record<string, unknown>;
  return Object.entries(input).flatMap(([key, value]) => {
    const at = path === '' ? key : `${path}.${key}`;
    return key in known ? unknownFields(value, known[key], at) : [at];
  });
}

/** Validate raw level JSON. `strict` rejects unknown fields (development). */
export function parseLevel(id: string, raw: unknown, strict: boolean): Level {
  const result = levelSchema.safeParse(raw);
  if (!result.success) {
    throw new LevelError(
      id,
      result.error.issues.map(
        (i) => `${i.path.map(String).join('.') || '(root)'}: ${i.message}`,
      ),
    );
  }
  const unknown = unknownFields(raw, result.data);
  if (unknown.length > 0) {
    const problems = unknown.map((path) => `${path}: unknown field`);
    if (strict) throw new LevelError(id, problems);
    console.warn(new LevelError(id, problems).message);
  }
  return result.data;
}

export class LevelLoader {
  private readonly raw = new Map<string, unknown>();
  private readonly strict: boolean;

  constructor(files: Record<string, unknown>, strict: boolean) {
    this.strict = strict;
    for (const [path, json] of Object.entries(files)) {
      const id =
        path
          .split('/')
          .at(-1)
          ?.replace(/\.json$/, '') ?? path;
      this.raw.set(id, json);
    }
  }

  /** Every level bundled from `src/data/levels/`. */
  static bundled(): LevelLoader {
    return new LevelLoader(
      import.meta.glob('../data/levels/*.json', {
        eager: true,
        import: 'default',
      }),
      import.meta.env.DEV,
    );
  }

  /** Level ids in play order. */
  get ids(): string[] {
    return [...this.raw.keys()].sort();
  }

  load(id: string): Level {
    const raw = this.raw.get(id);
    if (raw === undefined) throw new LevelError(id, ['no such level']);
    const level = parseLevel(id, raw, this.strict);
    if (level.id !== id) {
      throw new LevelError(id, [`id: is "${level.id}", expected "${id}"`]);
    }
    return level;
  }
}
