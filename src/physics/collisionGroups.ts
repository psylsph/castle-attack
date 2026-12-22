/**
 * Collision interaction groups (stage 1, T1.5).
 *
 * Rapier interaction groups are 32-bit values: the upper 16 bits are
 * "memberships" (what this body *is*), the lower 16 bits are the "filter"
 * (what this body may collide *with*). Two colliders interact only when
 * BOTH directions agree:
 *
 *   (A.memberships & B.filter) !== 0  AND  (B.memberships & A.filter) !== 0
 *
 * The stage 1 plan (phase-1-foundation.md T1.5) gives the intended matrix:
 *
 *   | Group      | Bit | Interacts with                        |
 *   |------------|-----|---------------------------------------|
 *   | STATIC     | 1   | DYNAMIC, PROJECTILE                   |
 *   | DYNAMIC    | 2   | STATIC, DYNAMIC, PROJECTILE, DEBRIS   |
 *   | PROJECTILE | 4   | STATIC, DYNAMIC, DEBRIS               |
 *   | DEBRIS     | 8   | STATIC, DYNAMIC                       |
 *
 * NOTE — plan table is directed and internally inconsistent: the DEBRIS row
 * claims STATIC and the PROJECTILE row claims DEBRIS, but those groups' own
 * rows omit each other. Because Rapier requires mutual filter agreement, a
 * literal reading would silently disable DEBRIS↔STATIC (debris falling
 * through the ground) and PROJECTILE↔DEBRIS (shots passing through rubble).
 * We therefore implement the SYMMETRIC CLOSURE of the claimed relations —
 * every "interacts with" claim holds in both directions:
 *
 *   STATIC     filter = DYNAMIC | PROJECTILE | DEBRIS           (14)
 *   DYNAMIC    filter = STATIC | DYNAMIC | PROJECTILE | DEBRIS  (15)
 *   PROJECTILE filter = STATIC | DYNAMIC | DEBRIS               (11)
 *   DEBRIS     filter = STATIC | DYNAMIC | PROJECTILE           (7)
 */

/** Group membership bits. */
export const CollisionGroup = {
  STATIC: 1 << 0,
  DYNAMIC: 1 << 1,
  PROJECTILE: 1 << 2,
  DEBRIS: 1 << 3,
} as const;

export type CollisionGroupName = keyof typeof CollisionGroup;

/** Per-group filter bits = symmetric closure of the plan table (see above). */
export const GROUP_FILTERS: Record<CollisionGroupName, number> = {
  STATIC:
    CollisionGroup.DYNAMIC | CollisionGroup.PROJECTILE | CollisionGroup.DEBRIS,
  DYNAMIC:
    CollisionGroup.STATIC |
    CollisionGroup.DYNAMIC |
    CollisionGroup.PROJECTILE |
    CollisionGroup.DEBRIS,
  PROJECTILE:
    CollisionGroup.STATIC | CollisionGroup.DYNAMIC | CollisionGroup.DEBRIS,
  DEBRIS:
    CollisionGroup.STATIC | CollisionGroup.DYNAMIC | CollisionGroup.PROJECTILE,
};

/** Encode `(memberships << 16) | filter` into Rapier's InteractionGroups u32. */
export function encodeInteractionGroups(
  memberships: number,
  filter: number,
): number {
  return ((memberships << 16) | filter) >>> 0;
}

/** Pre-encoded interaction groups, ready for `ColliderDesc.setCollisionGroups`. */
export const INTERACTION_GROUPS: Record<CollisionGroupName, number> = {
  STATIC: encodeInteractionGroups(CollisionGroup.STATIC, GROUP_FILTERS.STATIC),
  DYNAMIC: encodeInteractionGroups(
    CollisionGroup.DYNAMIC,
    GROUP_FILTERS.DYNAMIC,
  ),
  PROJECTILE: encodeInteractionGroups(
    CollisionGroup.PROJECTILE,
    GROUP_FILTERS.PROJECTILE,
  ),
  DEBRIS: encodeInteractionGroups(CollisionGroup.DEBRIS, GROUP_FILTERS.DEBRIS),
};
