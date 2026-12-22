/**
 * Stage 3 gate, headless (plan §4): fire the real trebuchet at the 150-block
 * tower through the full damage + destruction chain and check it collapses
 * under physics alone. Runs faster than real time; the browser gate
 * (scripts/gate3.mjs) covers rendering and FPS.
 */
import { describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { EventBus } from '../../src/core/EventBus';
import { PHYSICS_STEP } from '../../src/core/GameLoop';
import { buildTowerFixture } from '../../src/data/fixtures/tower';
import { loadMaterials } from '../../src/data/materials';
import { CastleBuilder } from '../../src/game/CastleBuilder';
import { DamageSystem } from '../../src/game/DamageSystem';
import { DestructionSystem } from '../../src/game/DestructionSystem';
import { Trebuchet } from '../../src/game/Trebuchet';
import { INTERACTION_GROUPS } from '../../src/physics/collisionGroups';
import { PhysicsWorld } from '../../src/physics/PhysicsWorld';

const MAX_SHOTS = 8;
/**
 * A block counts as fallen after dropping this far (m). One course is 1 m, so a
 * wall that merely slumps into a gap while the tower stands does not count.
 */
const FALL_HEIGHT = 3;
const MIN_FALLEN = 30;
const MAX_STEPS_PER_SHOT = 25 / PHYSICS_STEP;

/** Small seeded generator (mulberry32) so debris launches are repeatable. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('tower collapse (stage 3 gate, headless)', () => {
  it.each([1, 2, 3])(
    'collapses under default shots, then settles (seed %i)',
    async (seed) => {
      const physics = await PhysicsWorld.create({ numSolverIterations: 8 });
      const ground = physics.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0),
        { entityId: 0 },
      );
      physics.createCollider(
        RAPIER.ColliderDesc.cuboid(250, 0.5, 250)
          .setFriction(0.9)
          .setRestitution(0)
          .setCollisionGroups(INTERACTION_GROUPS.STATIC),
        ground,
      );
      const materials = loadMaterials();
      const eventBus = new EventBus();
      const castle = new CastleBuilder(physics, null, materials).build({
        components: buildTowerFixture(),
        connections: [],
      });
      const trebuchet = new Trebuchet(physics, null);
      const damage = new DamageSystem({
        physics,
        castle,
        eventBus,
        materials,
        getProjectiles: () =>
          trebuchet.state === 'released'
            ? [
                {
                  bodyHandle: trebuchet.projectileBody.handle,
                  velocity: trebuchet.getProjectileVelocity(),
                  mass: 10,
                  damageMult: 1,
                },
              ]
            : [],
      });
      const destruction = new DestructionSystem({
        physics,
        castle,
        eventBus,
        debrisRoot: null,
        random: seeded(seed),
      });

      let maxDebris = 0;
      const step = (): void => {
        trebuchet.fixedUpdate(PHYSICS_STEP);
        damage.preStep();
        physics.step(PHYSICS_STEP);
        damage.postStep();
        destruction.update(PHYSICS_STEP);
        maxDebris = Math.max(maxDebris, destruction.debrisCount);
      };
      const run = (seconds: number): void => {
        for (let i = 0; i < seconds / PHYSICS_STEP; i += 1) step();
      };

      const start = new Map(
        [...castle.components].map(([id, c]) => [id, c.body.translation()]),
      );
      /** Surviving blocks that have dropped by more than `metres`. */
      const fallen = (metres: number): number => {
        let n = 0;
        for (const [id, c] of castle.components) {
          const s = start.get(id);
          if (c.destroyed || s === undefined) continue;
          const t = c.body.translation();
          expect(Number.isFinite(t.x + t.y + t.z)).toBe(true);
          if (s.y - t.y > metres) n += 1;
        }
        return n;
      };

      run(2);
      expect(fallen(0.1)).toBe(0); // nothing moves before the first shot

      const log: string[] = [];
      for (let shot = 1; shot <= MAX_SHOTS; shot += 1) {
        trebuchet.fire();
        let i = 0;
        do {
          step();
          i += 1;
        } while (trebuchet.state !== 'loaded' && i < MAX_STEPS_PER_SHOT);
        expect(trebuchet.state).toBe('loaded'); // the machine never hangs
        log.push(`${castle.destroyedCount}/${fallen(FALL_HEIGHT)}`);
      }
      run(12); // debris lifetime + rubble settling
      console.log(`seed ${seed} destroyed/fallen per shot:`, log.join(' '));

      expect(fallen(FALL_HEIGHT)).toBeGreaterThanOrEqual(MIN_FALLEN);
      expect(maxDebris).toBeLessThanOrEqual(120);
      expect(destruction.debrisCount).toBe(0);
      const awake = [...castle.components.values()].filter(
        (c) => !c.destroyed && !c.body.isSleeping(),
      );
      expect(awake.length).toBeLessThanOrEqual(2);

      destruction.dispose();
      castle.dispose();
      physics.dispose();
    },
    60_000,
  );
});
