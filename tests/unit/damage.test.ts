/**
 * Stage 3 unit tests — DamageSystem (T3.7–T3.10) + pure damage maths (T3.16).
 *
 * The pure formulas are checked against hand-computed values (clamp behaviour,
 * multiplier stacking). The collision routing runs headlessly through real
 * Rapier steps: a dynamic stone ball is fired at a two-block stone/wood stack
 * and the damage, splash, tint and EventBus emissions are asserted. Also
 * verifies the preStep capture guard (no captured velocity → no damage) and
 * the minimum-impact-energy threshold.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { EventBus } from '../../src/core/EventBus';
import { PHYSICS_STEP } from '../../src/core/GameLoop';
import { loadMaterials } from '../../src/data/materials';
import { CastleBuilder, type Castle } from '../../src/game/CastleBuilder';
import {
  computeDamage,
  computeImpactEnergy,
  DamageSystem,
  type DamageSystemConfig,
} from '../../src/game/DamageSystem';
import { INTERACTION_GROUPS } from '../../src/physics/collisionGroups';
import { PhysicsWorld } from '../../src/physics/PhysicsWorld';
import type { CastleComponent } from '../../src/game/types';

/** 40 m/s stone ball: 0.5·10·40² = 8000 J → 8000 × 1.0 × 0.03 = 240/hit. */
const HIT_DAMAGE = 240;

function comp(
  id: string,
  overrides: Partial<CastleComponent> = {},
): CastleComponent {
  const base: CastleComponent = {
    id,
    model: 'block',
    position: { x: 0, y: 0.5, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
    scale: { x: 1, y: 1, z: 1 },
    material: 'stone',
    health: 300,
    physics: { bodyType: 'dynamic', collider: 'box' },
    isTarget: false,
  };
  return { ...base, ...overrides };
}

/** Narrow a possibly-null/undefined lookup, failing the test loudly if absent. */
function must<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined)
    throw new Error(`missing ${label}`);
  return value;
}

interface HitEvent {
  type: 'damaged' | 'destroyed';
  id: string;
}

interface Scenario {
  physics: PhysicsWorld;
  castle: Castle;
  events: HitEvent[];
  damage: DamageSystem;
}

async function scenario(
  opts: { withScene?: boolean; config?: DamageSystemConfig } = {},
): Promise<Scenario> {
  const physics = await PhysicsWorld.create({ numSolverIterations: 8 });
  const ground = physics.createRigidBody(
    RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0),
    { entityId: 0 },
  );
  physics.createCollider(
    RAPIER.ColliderDesc.cuboid(50, 0.5, 50)
      .setFriction(0.9)
      .setCollisionGroups(INTERACTION_GROUPS.STATIC),
    ground,
  );

  const materials = loadMaterials();
  const builder = new CastleBuilder(
    physics,
    opts.withScene === true ? new THREE.Scene() : null,
    materials,
  );
  const castle = builder.build({
    components: [
      // Stone block directly in the shot's path (near face at x = 5.5).
      comp('lower', { position: { x: 6, y: 0.5, z: 0 } }),
      // Wood block stacked on top — inside the 2 m splash radius.
      comp('upper', {
        position: { x: 6, y: 1.5, z: 0 },
        material: 'wood',
        health: 100,
      }),
    ],
    connections: [],
  });

  // Stone ball fired at 40 m/s along +x; the gravity drop over the ~0.13 s
  // flight (≈8 cm) keeps it inside the block's face.
  const proj = physics.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(0, 0.5, 0)
      .setLinvel(40, 0, 0)
      .setCcdEnabled(true),
    { entityId: 900 },
  );
  physics.createCollider(
    RAPIER.ColliderDesc.ball(0.25)
      .setMass(10)
      .setFriction(0.6)
      .setRestitution(0.1)
      .setCollisionGroups(INTERACTION_GROUPS.PROJECTILE),
    proj,
  );

  const eventBus = new EventBus();
  const events: HitEvent[] = [];
  eventBus.on('component:damaged', (p) =>
    events.push({ type: 'damaged', id: p.id }),
  );
  eventBus.on('component:destroyed', (p) =>
    events.push({ type: 'destroyed', id: p.metadata.id }),
  );

  const damage = new DamageSystem(
    {
      physics,
      castle,
      eventBus,
      materials,
      getProjectiles: () => [
        {
          bodyHandle: proj.handle,
          velocity: proj.linvel(),
          mass: 10,
          damageMult: 1,
        },
      ],
    },
    opts.config,
  );
  return { physics, castle, events, damage };
}

/** Run the wired fixed-step order: capture → simulate → process events. */
function stepFrames(s: Scenario, frames: number): void {
  for (let i = 0; i < frames; i++) {
    s.damage.preStep();
    s.physics.step(PHYSICS_STEP);
    s.damage.postStep();
  }
}

describe('damage maths (T3.16, pure)', () => {
  it('computes impact energy with the V_MAX clamp', () => {
    expect(computeImpactEnergy(10, 30, 60)).toBeCloseTo(4500, 6);
    // Extreme speed clamps to V_MAX — no unreasonable damage (spec §9.4).
    expect(computeImpactEnergy(10, 500, 60)).toBeCloseTo(18000, 6);
    // Negative speed floors at zero.
    expect(computeImpactEnergy(10, -5, 60)).toBe(0);
  });

  it('stacks material and projectile multipliers linearly', () => {
    expect(computeDamage(4500, 1, 0.03)).toBeCloseTo(135, 6);
    expect(computeDamage(100, 2, 3)).toBe(600);
    expect(computeDamage(0, 5, 5)).toBe(0);
  });
});

describe('DamageSystem (T3.7–T3.10, headless)', () => {
  it('damages the struck block, splashes the neighbour, tints and emits', async () => {
    const s = await scenario({ withScene: true });
    const lower = must(s.castle.getComponent('lower'), 'lower');
    const upper = must(s.castle.getComponent('upper'), 'upper');

    stepFrames(s, 240);

    // Direct hits: 240 damage each → stone (300 HP) drops well below full,
    // never negative, and is no longer untouched.
    expect(lower.metadata.hp).toBeLessThan(300);
    expect(lower.metadata.hp).toBeGreaterThanOrEqual(0);
    // Splash: wood (100 HP) within 2 m takes ≥ 240 × 0.25 = 60 per direct hit.
    expect(upper.metadata.hp).toBeLessThanOrEqual(100 - HIT_DAMAGE * 0.25);

    // Both blocks reported damage or destruction; at least one state change
    // crossed a health threshold rather than jumping straight to destroyed.
    const ids = new Set(s.events.map((e) => e.id));
    expect(ids.has('lower')).toBe(true);
    expect(ids.has('upper')).toBe(true);
    expect(s.events.some((e) => e.type === 'damaged')).toBe(true);

    // Tint (T3.9): grey-box colour darkened below the material base.
    const stoneBase = new THREE.Color(0x9a938a);
    const lowerMat = must(lower.mesh, 'lower mesh')
      .material as THREE.MeshStandardMaterial;
    expect(lowerMat.color.r).toBeLessThan(stoneBase.r);
    expect(lowerMat.color.g).toBeLessThan(stoneBase.g);
    expect(lowerMat.color.b).toBeLessThan(stoneBase.b);
    const woodBase = new THREE.Color(0x8a5a2b);
    const upperMat = must(upper.mesh, 'upper mesh')
      .material as THREE.MeshStandardMaterial;
    expect(upperMat.color.g).toBeLessThan(woodBase.g);
  });

  it('applies no damage when preStep never captured a velocity', async () => {
    const s = await scenario();
    // Collisions still happen physically — but without a captured impact
    // velocity the system must not guess (no damage, no events).
    for (let i = 0; i < 240; i++) {
      s.physics.step(PHYSICS_STEP);
      s.damage.postStep();
    }
    expect(must(s.castle.getComponent('lower'), 'lower').metadata.hp).toBe(
      300,
    );
    expect(s.events).toHaveLength(0);
  });

  it('ignores hits below the minimum impact energy', async () => {
    const s = await scenario({ config: { minImpactEnergy: 1e9 } });
    stepFrames(s, 240);
    expect(must(s.castle.getComponent('lower'), 'lower').metadata.hp).toBe(
      300,
    );
    expect(s.events).toHaveLength(0);
  });
});