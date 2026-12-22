/**
 * Stage 3 unit tests — CastleBuilder (T3.4–T3.6).
 *
 * Driven headlessly (scene = null) through real Rapier steps: verifies the
 * build contract — component registry + metadata, density-derived mass with
 * overrides, destroyedCount / targetState off live health, every collider
 * hint, connection joints (and rejection of unknown refs), a no-NaN stability
 * smoke, and dispose. The 150-block tower stability is the browser gate
 * (T3.13); this is the fast, deterministic core.
 */
import { describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';
import { CastleBuilder } from '../../src/game/CastleBuilder';
import { PhysicsWorld } from '../../src/physics/PhysicsWorld';
import { INTERACTION_GROUPS } from '../../src/physics/collisionGroups';
import { PHYSICS_STEP } from '../../src/core/GameLoop';
import type { CastleComponent } from '../../src/game/types';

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

async function fresh(): Promise<{
  physics: PhysicsWorld;
  builder: CastleBuilder;
}> {
  const physics = await PhysicsWorld.create({ numSolverIterations: 8 });
  return { physics, builder: new CastleBuilder(physics, null) };
}

/** Narrow a possibly-undefined lookup, failing the test loudly if missing. */
function must<T>(value: T | undefined, label: string): T {
  if (value === undefined) throw new Error(`missing ${label}`);
  return value;
}

describe('CastleBuilder (T3.4–T3.6)', () => {
  it('registers every component with correct metadata + handle lookup', async () => {
    const { builder } = await fresh();
    const castle = builder.build({
      components: [
        comp('a', { position: { x: 0, y: 0.5, z: 0 } }),
        comp('b', {
          position: { x: 3, y: 0.5, z: 0 },
          material: 'wood',
          health: 100,
          isTarget: true,
        }),
        comp('foundation', {
          position: { x: 0, y: -1, z: 0 },
          physics: { bodyType: 'fixed', collider: 'box' },
        }),
      ],
      connections: [],
    });
    expect(castle.components.size).toBe(3);

    const a = must(castle.getComponent('a'), 'a');
    expect(a.metadata.id).toBe('a');
    expect(a.metadata.material).toBe('stone');
    expect(a.metadata.hp).toBe(300);
    expect(a.metadata.maxHp).toBe(300);
    expect(a.metadata.isTarget).toBe(false);
    expect(a.metadata.meshId).toBe('a');
    expect(typeof a.metadata.bodyHandle).toBe('number');
    expect(a.body).toBeDefined();
    expect(a.collider).toBeDefined();

    const b = must(castle.getComponent('b'), 'b');
    expect(b.metadata.material).toBe('wood');
    expect(b.metadata.hp).toBe(100);
    expect(b.metadata.isTarget).toBe(true);

    // Headless build → no meshes.
    expect(a.mesh).toBeNull();

    // Body-handle lookup round-trips (collision routing, T3.7).
    expect(castle.getByHandle(a.metadata.bodyHandle)?.metadata.id).toBe('a');
  });

  it('derives mass from density × volume and honours mass overrides', async () => {
    const { builder } = await fresh();
    const castle = builder.build({
      components: [
        // 1×1×1 stone (density 2000, volume 1) → 2000 kg
        comp('stone', { material: 'stone', scale: { x: 1, y: 1, z: 1 } }),
        // 2×1×1 wood (density 500, volume 2) → 1000 kg
        comp('wood', { material: 'wood', scale: { x: 2, y: 1, z: 1 } }),
        // explicit mass wins over glass density (2500)
        comp('heavy', {
          material: 'glass',
          physics: { bodyType: 'dynamic', collider: 'box', mass: 500 },
        }),
      ],
      connections: [],
    });
    expect(must(castle.getComponent('stone'), 'stone').body.mass()).toBeCloseTo(
      2000,
      0,
    );
    expect(must(castle.getComponent('wood'), 'wood').body.mass()).toBeCloseTo(
      1000,
      0,
    );
    expect(must(castle.getComponent('heavy'), 'heavy').body.mass()).toBeCloseTo(
      500,
      0,
    );
    expect(castle.totalMass).toBeCloseTo(3500, 0);
  });

  it('tracks destroyedCount and targetState from live health', async () => {
    const { builder } = await fresh();
    const castle = builder.build({
      components: [
        comp('t1', { isTarget: true }),
        comp('t2', { isTarget: true }),
        comp('wall', { isTarget: false }),
      ],
      connections: [],
    });
    expect(castle.destroyedCount).toBe(0);

    const targets = castle.targetState();
    expect(targets.size).toBe(2); // only isTarget components
    expect(targets.get('t1')).toBe('healthy');
    expect(targets.get('t2')).toBe('healthy');

    // Damage t1 to zero → destroyed; count increments; its state flips.
    must(castle.getComponent('t1'), 't1').metadata.hp = 0;
    expect(castle.destroyedCount).toBe(1);
    expect(castle.targetState().get('t1')).toBe('destroyed');
    expect(castle.targetState().get('t2')).toBe('healthy');
  });

  it('builds every collider hint without error', async () => {
    const { builder } = await fresh();
    const castle = builder.build({
      components: [
        comp('box', { physics: { bodyType: 'dynamic', collider: 'box' } }),
        comp('sphere', {
          physics: { bodyType: 'dynamic', collider: 'sphere' },
        }),
        comp('capsule', {
          scale: { x: 1, y: 2, z: 1 }, // non-degenerate capsule
          physics: { bodyType: 'dynamic', collider: 'capsule' },
        }),
        comp('convex', { physics: { bodyType: 'dynamic', collider: 'convex' } }),
      ],
      connections: [],
    });
    expect(castle.components.size).toBe(4);
    for (const c of castle.components.values()) {
      expect(c.body).toBeDefined();
      expect(c.collider).toBeDefined();
      const t = c.body.translation();
      expect(Number.isFinite(t.x)).toBe(true);
    }
  });

  it('creates joints for connections and rejects unknown refs', async () => {
    const { builder } = await fresh();
    const castle = builder.build({
      components: [
        comp('a', { position: { x: 0, y: 0.5, z: 0 } }),
        comp('b', { position: { x: 0, y: 1.5, z: 0 } }),
      ],
      connections: [
        {
          id: 'c1',
          componentA: 'a',
          componentB: 'b',
          type: 'fixed',
          breakForce: 1000,
        },
      ],
    });
    expect(castle.connections.length).toBe(1);
    expect(castle.joints.length).toBe(1);
    expect(castle.connections[0]?.connection.breakForce).toBe(1000);

    expect(() =>
      builder.build({
        components: [comp('solo')],
        connections: [
          { id: 'bad', componentA: 'solo', componentB: 'ghost', type: 'fixed' },
        ],
      }),
    ).toThrow(/unknown component/);
  });

  it('steps without producing NaN and the stack stays standing', async () => {
    const { physics, builder } = await fresh();
    // Ground slab so the stack rests rather than falls forever.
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

    const castle = builder.build({
      components: [
        comp('b0', { position: { x: 0, y: 0.5, z: 0 } }),
        comp('b1', { position: { x: 0, y: 1.5, z: 0 } }),
        comp('b2', { position: { x: 0, y: 2.5, z: 0 } }),
      ],
      connections: [],
    });

    for (let i = 0; i < 120; i++) physics.step(PHYSICS_STEP);

    for (const c of castle.components.values()) {
      const t = c.body.translation();
      expect(Number.isFinite(t.x)).toBe(true);
      expect(Number.isFinite(t.y)).toBe(true);
      expect(Number.isFinite(t.z)).toBe(true);
    }
    // Top block still above the ground plane (y = 0) — no tunnelling/explosion.
    expect(
      must(castle.getComponent('b2'), 'b2').body.translation().y,
    ).toBeGreaterThan(0);
  });

  it('dispose clears the registry and removes bodies', async () => {
    const { physics, builder } = await fresh();
    const castle = builder.build({
      components: [comp('a'), comp('b')],
      connections: [],
    });
    const handles = [
      must(castle.getComponent('a'), 'a').metadata.bodyHandle,
      must(castle.getComponent('b'), 'b').metadata.bodyHandle,
    ];
    expect(physics.bodyCount).toBe(2);

    castle.dispose();
    expect(castle.components.size).toBe(0);
    expect(physics.bodyCount).toBe(0);
    // Bodies are gone from the world.
    for (const h of handles) expect(physics.getRegistry().get(h)).toBeUndefined();
  });
});