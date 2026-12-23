/**
 * Stage 7 physics stability suite (T7.2) — headless Rapier in Vitest, no
 * rendering. Covers the four hardening checks the stage plan asks for:
 *
 *  1. the 150-block tower survives 1000 steps: no NaN, no explosion, asleep;
 *  2. a max-velocity projectile does not tunnel through ground or walls (CCD);
 *  3. the debris cap holds under a synthetic destruction storm;
 *  4. the chain-shot rope joint survives a max-velocity impact unstretched.
 */
import { describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { EventBus } from '../../src/core/EventBus';
import { PHYSICS_STEP } from '../../src/core/GameLoop';
import { loadAmmunition } from '../../src/data/ammunition';
import { loadMaterials } from '../../src/data/materials';
import { buildTowerFixture } from '../../src/data/fixtures/tower';
import { CastleBuilder } from '../../src/game/CastleBuilder';
import { DestructionSystem } from '../../src/game/DestructionSystem';
import { ChainBall } from '../../src/game/Projectile';
import { INTERACTION_GROUPS } from '../../src/physics/collisionGroups';
import { PhysicsWorld } from '../../src/physics/PhysicsWorld';

const GROUND_SPAN = 100;

/** Ground slab: 1 m thick, top at y = 0, spanning ±100 m in x and z. */
function addGround(physics: PhysicsWorld): void {
  const ground = physics.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0),
    { entityId: 0 },
  );
  physics.createCollider(
    RAPIER.ColliderDesc.cuboid(GROUND_SPAN, 0.5, GROUND_SPAN)
      .setFriction(0.9)
      .setCollisionGroups(INTERACTION_GROUPS.STATIC),
    ground,
  );
}

/** Dynamic ball projectile on the PROJECTILE group, CCD on. */
function addBall(
  physics: PhysicsWorld,
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  radius = 0.25,
  mass = 10,
): RAPIER.RigidBody {
  const body = physics.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, y, z)
      .setLinvel(vx, vy, vz)
      .setCcdEnabled(true),
    { entityId: 900 },
  );
  physics.createCollider(
    RAPIER.ColliderDesc.ball(radius)
      .setMass(mass)
      .setFriction(0.6)
      .setRestitution(0.1)
      .setCollisionGroups(INTERACTION_GROUPS.PROJECTILE),
    body,
  );
  return body;
}

function isFiniteVec(v: { x: number; y: number; z: number }): boolean {
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
}

describe('tower under long-run stress (T7.2)', () => {
  it('survives 1000 steps: no NaN, no explosion, bodies asleep', async () => {
    const physics = await PhysicsWorld.create({ numSolverIterations: 8 });
    addGround(physics);
    const castle = new CastleBuilder(physics, loadMaterials()).build({
      components: buildTowerFixture(),
      connections: [],
    });
    expect(castle.components.size).toBe(150);

    for (let i = 0; i < 1000; i += 1) physics.step(PHYSICS_STEP);

    let nan = 0;
    let escaped = 0;
    let awake = 0;
    for (const c of castle.components.values()) {
      const t = c.body.translation();
      if (!isFiniteVec(t)) {
        nan += 1;
        continue;
      }
      // The tower stands near x = 81; anything flung beyond the ground slab
      // or buried under it came from a solver explosion.
      if (
        Math.abs(t.x) > GROUND_SPAN ||
        t.y < -1 ||
        Math.abs(t.z) > GROUND_SPAN
      ) {
        escaped += 1;
      }
      if (!c.body.isSleeping()) awake += 1;
    }
    expect(nan).toBe(0);
    expect(escaped).toBe(0);
    expect(awake).toBeLessThanOrEqual(3);
    castle.dispose();
    physics.dispose();
  }, 120_000);
});

describe('max-velocity projectiles do not tunnel (T7.2)', () => {
  it('stops on the ground slab when fired straight down at 80 m/s', async () => {
    const physics = await PhysicsWorld.create({ numSolverIterations: 8 });
    addGround(physics);
    const ball = addBall(physics, 0, 5, 0, 0, -80, 0);
    for (let i = 0; i < 300 && ball.translation().y > 0.5; i += 1) {
      physics.step(PHYSICS_STEP);
    }
    const t = ball.translation();
    expect(isFiniteVec(t)).toBe(true);
    // The slab spans y ∈ [-1, 0]; tunnelling would leave it below -1.
    expect(t.y).toBeGreaterThan(-1);
    physics.dispose();
  }, 30_000);

  it('stops at a wall when fired into it at 80 m/s', async () => {
    const physics = await PhysicsWorld.create({ numSolverIterations: 8 });
    addGround(physics);
    const wall = physics.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(20, 5, 0),
      { entityId: 1 },
    );
    physics.createCollider(
      RAPIER.ColliderDesc.cuboid(0.5, 5, 10)
        .setFriction(0.8)
        .setCollisionGroups(INTERACTION_GROUPS.STATIC),
      wall,
    );
    const ball = addBall(physics, 0, 1, 0, 80, 0, 0);
    for (let i = 0; i < 300; i += 1) physics.step(PHYSICS_STEP);
    const t = ball.translation();
    expect(isFiniteVec(t)).toBe(true);
    // The wall's near face is x = 19.5; passing it means tunnelling.
    expect(t.x).toBeLessThan(19.5);
    physics.dispose();
  }, 30_000);
});

describe('debris cap under a destruction storm (T7.2)', () => {
  it('destroys all 150 blocks and never exceeds the cap', async () => {
    const physics = await PhysicsWorld.create({ numSolverIterations: 8 });
    addGround(physics);
    const castle = new CastleBuilder(physics, loadMaterials()).build({
      components: buildTowerFixture(),
      connections: [],
    });
    const eventBus = new EventBus();
    let seed = 7;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const destruction = new DestructionSystem(
      { physics, castle, eventBus, random },
      { maxDebris: 120 },
    );

    const ids = [...castle.components.keys()];
    for (const id of ids) {
      const c = castle.getComponent(id);
      expect(c).toBeDefined();
      const t = c!.body.translation();
      c!.metadata.hp = 0; // the DamageSystem zeroes health before emitting
      eventBus.emit('component:destroyed', {
        position: { x: t.x, y: t.y, z: t.z },
        metadata: {
          id,
          hp: 0,
          maxHp: c!.metadata.maxHp,
          material: c!.metadata.material,
          isTarget: false,
          meshId: 'block',
          bodyHandle: c!.body.handle,
        },
      });
      // The cap must hold after every single destruction, not just at the end.
      expect(destruction.debrisCount).toBeLessThanOrEqual(120);
    }

    // 150 blocks × 2–4 chunks each far exceeds the cap, so it sits full.
    expect(destruction.debrisCount).toBe(120);
    expect(castle.destroyedCount).toBe(150);
    for (const chunk of destruction.chunks) {
      expect(isFiniteVec(chunk.body.translation())).toBe(true);
    }
    destruction.dispose();
    castle.dispose();
    physics.dispose();
  }, 60_000);
});

describe('chain-shot joint under a max-velocity impact (T7.2)', () => {
  it('keeps the two balls together without exploding', async () => {
    const physics = await PhysicsWorld.create({ numSolverIterations: 8 });
    addGround(physics);
    const wall = physics.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(30, 5, 0),
      { entityId: 1 },
    );
    physics.createCollider(
      RAPIER.ColliderDesc.cuboid(0.5, 5, 10)
        .setFriction(0.8)
        .setCollisionGroups(INTERACTION_GROUPS.STATIC),
      wall,
    );

    const ammo = loadAmmunition();
    const def = ammo.chain_shot;
    expect(def).toBeDefined();
    // V_MAX is 60 m/s (docs/balance.md); fire the pair at that speed.
    const main = addBall(physics, 0, 1.5, 0, 60, 0, 0);
    const chain = new ChainBall(physics, main, def);

    for (let i = 0; i < 600; i += 1) physics.step(PHYSICS_STEP);

    const a = main.translation();
    const b = chain.body.translation();
    expect(isFiniteVec(a)).toBe(true);
    expect(isFiniteVec(b)).toBe(true);
    expect(isFiniteVec(main.linvel())).toBe(true);
    expect(isFiniteVec(chain.body.linvel())).toBe(true);
    // Both rest on or above the ground slab, and the rope (1.2 m) plus a
    // solver margin keeps them together — an exploding joint separates them.
    expect(a.y).toBeGreaterThan(-1);
    expect(b.y).toBeGreaterThan(-1);
    const separation = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    expect(separation).toBeLessThan(5);
    chain.dispose();
    physics.dispose();
  }, 60_000);
});
