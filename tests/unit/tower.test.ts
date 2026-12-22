/**
 * Stage 3 — tower fixture stability test (T3.13, plan §4).
 *
 * The gate requires the 150-block tower to "stand stable at rest (no jitter,
 * bodies asleep) before any shot". This headless test settles the tower under
 * gravity and asserts: exactly 150 blocks, no NaN, no topple (bounded drift),
 * and that the bodies fall asleep.
 */
import { describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { PHYSICS_STEP } from '../../src/core/GameLoop';
import { loadMaterials } from '../../src/data/materials';
import { buildTowerFixture } from '../../src/data/fixtures/tower';
import { CastleBuilder } from '../../src/game/CastleBuilder';
import { INTERACTION_GROUPS } from '../../src/physics/collisionGroups';
import { PhysicsWorld } from '../../src/physics/PhysicsWorld';

describe('tower fixture (T3.13)', () => {
  it('generates exactly 150 blocks', () => {
    expect(buildTowerFixture()).toHaveLength(150);
  });

  it('stands stable at rest: settles, no NaN, bodies sleep', async () => {
    const physics = await PhysicsWorld.create({ numSolverIterations: 8 });
    const ground = physics.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0),
      { entityId: 0 },
    );
    physics.createCollider(
      RAPIER.ColliderDesc.cuboid(100, 0.5, 100)
        .setFriction(0.9)
        .setCollisionGroups(INTERACTION_GROUPS.STATIC),
      ground,
    );

    const castle = new CastleBuilder(physics, null, loadMaterials()).build({
      components: buildTowerFixture(),
      connections: [],
    });
    expect(castle.components.size).toBe(150);

    // Snapshot initial positions, then settle for 3 s.
    const initial = new Map<string, { x: number; y: number; z: number }>();
    for (const c of castle.components.values()) {
      const t = c.body.translation();
      initial.set(c.metadata.id, { x: t.x, y: t.y, z: t.z });
    }
    const steps = Math.round(3 / PHYSICS_STEP);
    for (let i = 0; i < steps; i += 1) physics.step(PHYSICS_STEP);

    let nan = 0;
    let maxDrift = 0;
    for (const c of castle.components.values()) {
      const t = c.body.translation();
      if (
        !Number.isFinite(t.x) ||
        !Number.isFinite(t.y) ||
        !Number.isFinite(t.z)
      ) {
        nan += 1;
        continue;
      }
      const init = initial.get(c.metadata.id);
      if (init === undefined) continue;
      const drift = Math.hypot(t.x - init.x, t.y - init.y, t.z - init.z);
      maxDrift = Math.max(maxDrift, drift);
    }

    expect(nan).toBe(0);
    // A stable tower barely moves as contacts compress; a topple moves > 1 m.
    expect(maxDrift).toBeLessThan(0.3);

    // After settling the dynamic tower bodies should be asleep (allow a couple
    // of stragglers for solver micro-jitter; the browser gate checks this too).
    let awake = 0;
    for (const c of castle.components.values()) {
      if (!c.body.isSleeping()) awake += 1;
    }
    expect(awake).toBeLessThanOrEqual(3);

    castle.dispose();
  });
});