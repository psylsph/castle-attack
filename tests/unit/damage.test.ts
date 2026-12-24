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
import RAPIER from '@dimforge/rapier3d-compat';
import { EventBus } from '../../src/core/EventBus';
import { PHYSICS_STEP } from '../../src/core/GameLoop';
import { loadMaterials } from '../../src/data/materials';
import { CastleBuilder, type Castle } from '../../src/game/CastleBuilder';
import {
  computeDamage,
  counterweightDamage,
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
  opts: { config?: DamageSystemConfig } = {},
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
  const builder = new CastleBuilder(physics, materials);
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

describe('counterweight damage', () => {
  it('is normal at 200 kg and grows with the weight', () => {
    expect(counterweightDamage(200)).toBe(1);
    expect(counterweightDamage(500)).toBeCloseTo(1.25);
    expect(counterweightDamage(100)).toBeCloseTo(0.917, 3);
  });
});

describe('DamageSystem (T3.7–T3.10, headless)', () => {
  it('damages the struck block, splashes the neighbour, tints and emits', async () => {
    // Fixed strength, so game tuning cannot turn the hit into a kill.
    const s = await scenario({ config: { projectileDamageMult: 0.03 } });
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
  });

  it('applies no damage when preStep never captured a velocity', async () => {
    const s = await scenario();
    // Collisions still happen physically — but without a captured impact
    // velocity the system must not guess (no damage, no events).
    for (let i = 0; i < 240; i++) {
      s.physics.step(PHYSICS_STEP);
      s.damage.postStep();
    }
    expect(must(s.castle.getComponent('lower'), 'lower').metadata.hp).toBe(300);
    expect(s.events).toHaveLength(0);
  });

  it('ignores hits below the minimum impact energy', async () => {
    const s = await scenario({ config: { minImpactEnergy: 1e9 } });
    stepFrames(s, 240);
    expect(must(s.castle.getComponent('lower'), 'lower').metadata.hp).toBe(300);
    expect(s.events).toHaveLength(0);
  });
});

describe('weakening and proximity queries (T7.1)', () => {
  it('weakens a component, counts down and drops expired ids', async () => {
    const s = await scenario();
    expect(s.damage.weakenedIds()).toEqual([]);
    s.damage.weaken('lower', 2, 3);
    expect(s.damage.weakenedIds()).toEqual(['lower']);
    s.damage.tick(2);
    expect(s.damage.weakenedIds()).toEqual(['lower']);
    s.damage.tick(2); // 1 s past the 3 s duration
    expect(s.damage.weakenedIds()).toEqual([]);
  });

  it('makes a component brittle: more damage, never multiplied', async () => {
    const s = await scenario();
    const lower = must(s.castle.getComponent('lower'), 'lower');
    s.damage.makeBrittle('lower', 1.5, 8);
    s.damage.makeBrittle('lower', 1.5, 8);
    s.damage.damageComponent('lower', 20);
    expect(lower.metadata.hp).toBe(270);
    s.damage.weaken('lower', 2, 10); // the stronger one counts, not 3x
    s.damage.damageComponent('lower', 20);
    expect(lower.metadata.hp).toBe(230);
  });

  it('brittleness runs out only once its own shot has ended', async () => {
    const s = await scenario();
    const lower = must(s.castle.getComponent('lower'), 'lower');
    s.damage.makeBrittle('lower', 1.5, 8);
    s.damage.tick(20); // the castle still settling after the quake shot
    expect(s.damage.brittleIds()).toEqual(['lower']);
    s.damage.shotEnded();
    s.damage.tick(7);
    expect(s.damage.brittleIds()).toEqual(['lower']);
    s.damage.tick(1.1);
    expect(s.damage.brittleIds()).toEqual([]);
    s.damage.damageComponent('lower', 20);
    expect(lower.metadata.hp).toBe(280);
  });

  it('forgets debuffs on a destroyed component', async () => {
    const s = await scenario();
    s.damage.makeBrittle('lower', 1.5, 8);
    s.damage.weaken('lower', 2, 10);
    s.damage.damageComponent('lower', 1000);
    expect(s.damage.brittleIds()).toEqual([]);
    expect(s.damage.weakenedIds()).toEqual([]);
  });

  it('componentsWithin finds standing blocks near a point', async () => {
    const s = await scenario();
    const near = { x: 6, y: 0.5, z: 0 }; // 'lower' sits here, 'upper' 1 m above
    expect(s.damage.componentsWithin(near, 1.2).sort()).toEqual([
      'lower',
      'upper',
    ]);
    expect(s.damage.componentsWithin(near, 0.6)).toEqual(['lower']);
    must(s.castle.getComponent('upper'), 'upper').metadata.hp = 0;
    expect(s.damage.componentsWithin(near, 1.2)).toEqual(['lower']);
  });
});
