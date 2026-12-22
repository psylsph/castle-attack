/**
 * Stage 3 unit tests — DestructionSystem (T3.11–T3.12).
 *
 * Headless: emit `component:destroyed` (exactly as the DamageSystem does when
 * health reaches zero) and verify the destruction sequence — the body is
 * removed, the registry keeps reporting the component (destroyedCount /
 * targetState / totalMass), and 2–4 debris chunks spawn with bodies. Then the
 * D8 lifecycle: the hard cap recycles the oldest, lifetime expiry and
 * below-bounds despawn, the end-of-life opacity fade, and dispose
 * unsubscribes.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { EventBus } from '../../src/core/EventBus';
import { loadMaterials } from '../../src/data/materials';
import { CastleBuilder, type Castle } from '../../src/game/CastleBuilder';
import {
  blastImpulse,
  DestructionSystem,
  type DestructionConfig,
} from '../../src/game/DestructionSystem';
import { INTERACTION_GROUPS } from '../../src/physics/collisionGroups';
import { PhysicsWorld } from '../../src/physics/PhysicsWorld';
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

/** Narrow a possibly-null/undefined lookup, failing the test loudly if absent. */
function must<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined)
    throw new Error(`missing ${label}`);
  return value;
}

interface Harness {
  physics: PhysicsWorld;
  castle: Castle;
  eventBus: EventBus;
  destruction: DestructionSystem;
  debrisRoot: THREE.Group;
}

async function harness(config?: DestructionConfig): Promise<Harness> {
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
  const castle = new CastleBuilder(physics, null, materials).build({
    components: [
      comp('a', { position: { x: 0, y: 0.5, z: 0 }, isTarget: true }),
      comp('b', { position: { x: 2, y: 0.5, z: 0 } }),
    ],
    connections: [],
  });
  const eventBus = new EventBus();
  const debrisRoot = new THREE.Group();
  const destruction = new DestructionSystem(
    { physics, castle, eventBus, debrisRoot },
    config,
  );
  return { physics, castle, eventBus, destruction, debrisRoot };
}

/** Replicate what DamageSystem does at zero health: zero + emit destroyed. */
function destroy(castle: Castle, eventBus: EventBus, id: string): void {
  const c = must(castle.getComponent(id), id);
  c.metadata.hp = 0;
  const t = c.body.translation();
  eventBus.emit('component:destroyed', {
    metadata: c.metadata,
    position: { x: t.x, y: t.y, z: t.z },
  });
}

describe('DestructionSystem (T3.11–T3.12, headless)', () => {
  it('detaches the body but keeps registry + stats reporting', async () => {
    const h = await harness();
    const a = must(h.castle.getComponent('a'), 'a');
    const handle = a.metadata.bodyHandle;
    const massA = a.body.mass();
    const massBefore = h.castle.totalMass;

    destroy(h.castle, h.eventBus, 'a');

    // Body gone from physics; the handle no longer routes collisions.
    expect(h.physics.getRegistry().get(handle)).toBeUndefined();
    expect(h.castle.getByHandle(handle)).toBeUndefined();
    // …yet the registry still reports it as destroyed (stats + win conditions).
    expect(h.castle.destroyedCount).toBe(1);
    expect(h.castle.targetState().get('a')).toBe('destroyed');
    // Detached mass is excluded from the live total.
    expect(h.castle.totalMass).toBeCloseTo(massBefore - massA, 0);
    // syncRender + dispose are safe with a detached component present.
    expect(() => h.castle.syncRender()).not.toThrow();
    expect(() => h.castle.dispose()).not.toThrow();
  });

  it('pushes neighbours away from the destroyed component', async () => {
    const h = await harness();
    destroy(h.castle, h.eventBus, 'a'); // b sits 2 m along +X
    const v = must(h.castle.getComponent('b'), 'b').body.linvel();
    expect(v.x).toBeGreaterThan(0);
    expect(v.z).toBeCloseTo(0, 5);
  });

  it('blast impulse scales with mass and falls to zero at the radius', () => {
    expect(blastImpulse(2000, 0, 2, 3)).toBe(6000);
    expect(blastImpulse(2000, 1, 2, 3)).toBe(3000);
    expect(blastImpulse(500, 1, 2, 3)).toBe(750);
    expect(blastImpulse(2000, 2, 2, 3)).toBe(0);
    expect(blastImpulse(2000, 1, 0, 3)).toBe(0);
  });

  it('counts the destroyed mass', async () => {
    const h = await harness();
    const mass = must(h.castle.getComponent('a'), 'a').body.mass();
    destroy(h.castle, h.eventBus, 'a');
    expect(h.castle.destroyedMass).toBeCloseTo(mass, 3);
  });

  it('spawns 2–4 debris chunks with bodies on destroy', async () => {
    const h = await harness();
    destroy(h.castle, h.eventBus, 'a');
    const n = h.destruction.debrisCount;
    expect(n).toBeGreaterThanOrEqual(2);
    expect(n).toBeLessThanOrEqual(4);
    // ground + b remain; a's body was removed; + n debris bodies.
    expect(h.physics.bodyCount).toBe(2 + n);
    // Every chunk has a mesh parented under the debris root.
    expect(h.debrisRoot.children.length).toBe(n);
  });

  it('recycles the oldest chunks past the hard cap', async () => {
    const physics = await PhysicsWorld.create({ numSolverIterations: 8 });
    const ground = physics.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0),
      { entityId: 0 },
    );
    physics.createCollider(
      RAPIER.ColliderDesc.cuboid(50, 0.5, 50)
        .setCollisionGroups(INTERACTION_GROUPS.STATIC),
      ground,
    );
    const castle = new CastleBuilder(physics, null, loadMaterials()).build({
      components: [comp('a'), comp('b'), comp('c'), comp('d')],
      connections: [],
    });
    const eventBus = new EventBus();
    const destruction = new DestructionSystem(
      { physics, castle, eventBus, debrisRoot: null },
      { maxDebris: 3, debrisMin: 2, debrisMax: 2 },
    );

    destroy(castle, eventBus, 'a'); // 2 chunks
    expect(destruction.debrisCount).toBe(2);
    destroy(castle, eventBus, 'b'); // +2 → 4 > cap 3 → oldest recycled → 3
    expect(destruction.debrisCount).toBe(3);
    // ground + c + d + 3 chunks (a and b's bodies gone, oldest chunk removed).
    expect(physics.bodyCount).toBe(6);

    destruction.dispose();
  });

  it('despawns chunks after their lifetime', async () => {
    const h = await harness({ lifetime: 2, fadeDuration: 0.5 });
    destroy(h.castle, h.eventBus, 'a');
    const n = h.destruction.debrisCount;
    expect(n).toBeGreaterThanOrEqual(2);

    h.destruction.update(1.5); // age 1.5 < 2 → still alive
    expect(h.destruction.debrisCount).toBe(n);
    h.destruction.update(0.6); // age 2.1 ≥ 2 → despawned
    expect(h.destruction.debrisCount).toBe(0);
    expect(h.physics.bodyCount).toBe(2); // ground + b
  });

  it('despawns chunks that fall below the world floor', async () => {
    const h = await harness({ despawnY: 1 }); // chunks spawn at y ≈ 0.5 < 1
    destroy(h.castle, h.eventBus, 'a');
    expect(h.destruction.debrisCount).toBeGreaterThanOrEqual(2);
    h.destruction.update(0.016);
    expect(h.destruction.debrisCount).toBe(0);
  });

  it('fades chunk opacity over the last second of life', async () => {
    const h = await harness({ lifetime: 2, fadeDuration: 1 });
    destroy(h.castle, h.eventBus, 'a');
    const mesh = must(h.debrisRoot.children[0], 'debris mesh') as THREE.Mesh;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    expect(mat.opacity).toBe(1); // before the fade window

    h.destruction.update(1.5); // age 1.5, fade started at 1 → 50% faded
    expect(mat.opacity).toBeCloseTo(0.5, 5);
    h.destruction.update(0.4); // age 1.9 → 10% left
    expect(mat.opacity).toBeCloseTo(0.1, 5);
  });

  it('dispose despawns chunks and unsubscribes from the bus', async () => {
    const h = await harness();
    destroy(h.castle, h.eventBus, 'a');
    expect(h.destruction.debrisCount).toBeGreaterThanOrEqual(2);

    h.destruction.dispose();
    expect(h.destruction.debrisCount).toBe(0);
    expect(h.physics.bodyCount).toBe(2); // ground + b

    // After dispose the subscription is gone — further events are ignored.
    destroy(h.castle, h.eventBus, 'b');
    expect(h.destruction.debrisCount).toBe(0);
  });
});