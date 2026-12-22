/**
 * CastleBuilder — assembles a grey-box castle from level data (stage 3,
 * T3.4–T3.6; spec §8, §9.2–9.3).
 *
 * Turns `CastleComponent[]` + `CastleConnection[]` (Zod-validated in `types.ts`)
 * into rigid bodies + colliders + grey-box meshes, plus a {@link Castle} handle
 * that the damage / destruction systems and win conditions query.
 *
 * Grey-box conventions (docs/asset-spec.md):
 *  - Meshes are boxes sized by `component.scale`, coloured per material from the
 *    §6.2 palette placeholder map ({@link MATERIAL_GREYBOX_COLORS}); real PBR
 *    materials arrive in stage 5.
 *  - Colliders follow the `physics.collider` hint (box / sphere / capsule /
 *    convex) — never a trimesh of the render mesh (spec §9.2, decision D6).
 *  - Body origin == collider centre == mesh origin, so mesh and physics agree
 *    with no offset (mirrors the trebuchet arm's deliberate origin choice).
 *  - Mass = collider volume × material density, unless `physics.mass` overrides.
 *
 * Connections (decision D6): joints are created only for `connections[]`
 * entries; a zero-connection castle relies on stacking alone and must stay
 * stable. NOTE — the bundled Rapier build exposes no joint break-force API, so
 * `breakForce` is recorded on the {@link CastleJointRecord} but structural
 * failure happens by destroying a component: removing its body removes its
 * joints and frees the neighbours (spec §8.3). Force-threshold breaking is
 * deferred until a physics build that supports it.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type {
  Collider,
  ColliderDesc,
  ImpulseJoint,
  JointData,
  RigidBody,
} from '@dimforge/rapier3d-compat';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { INTERACTION_GROUPS } from '../physics/collisionGroups';
import {
  loadMaterials,
  type MaterialName,
  type MaterialTable,
} from '../data/materials';
import {
  healthStateFor,
  type CastleComponent,
  type CastleConnection,
  type ComponentMetadata,
  type HealthState,
  type Vector3,
} from './types';

/**
 * Grey-box base colour per material (§6.2 palette). Stage 3 tints damage on
 * top of these (T3.9); stage 5 swaps them for real PBR materials.
 */
export const MATERIAL_GREYBOX_COLORS: Record<MaterialName, number> = {
  wood: 0x8a5a2b, // warm brown timber
  stone: 0x9a938a, // warm grey castle stone
  reinforced_stone: 0x6f6b63, // darker reinforced grey
  iron: 0x3a3d42, // dark iron
  glass: 0x8fb8cc, // pale blue glass
};

/** Castle bodies occupy entity ids from here up (ground=0, trebuchet=1–4). */
const CASTLE_ENTITY_BASE = 100;
const DEFAULT_FRICTION = 0.7;
const DEFAULT_RESTITUTION = 0.05;
/** Placeholder spring params — retune when a real level uses springs. */
const SPRING_STIFFNESS = 50;
const SPRING_DAMPING = 5;

/** A level's castle: the components to build plus the joints between them. */
export interface LevelCastle {
  components: CastleComponent[];
  connections: CastleConnection[];
}

/** One built component: its mutable metadata plus physics + render handles. */
export interface BuiltComponent {
  metadata: ComponentMetadata;
  body: RigidBody;
  collider: Collider;
  /** Null when built headless (scene === null), e.g. for physics-only tests. */
  mesh: THREE.Mesh | null;
  /**
   * Set by {@link Castle.destroyComponent}: the body is detached and the mesh
   * unhooked. The component stays in the registry so destruction stats keep
   * reporting it, but every member touching physics or render skips it.
   */
  destroyed: boolean;
}

/** A created joint paired with the connection that produced it (breakForce). */
export interface CastleJointRecord {
  connection: CastleConnection;
  joint: ImpulseJoint;
}

/**
 * The built castle handle (T3.6): component registry, destruction stats and
 * target state for win conditions. Owned by the level; {@link Castle.dispose}
 * tears it all down.
 */
export class Castle {
  readonly components: Map<string, BuiltComponent>;
  readonly connections: CastleJointRecord[];
  readonly joints: ImpulseJoint[];

  /** Mass (kg) of every component destroyed so far (T3.11 stats). */
  destroyedMass = 0;

  private readonly byHandle: Map<number, BuiltComponent>;
  private readonly physics: PhysicsWorld;
  private readonly root: THREE.Group | null;

  constructor(physics: PhysicsWorld, root: THREE.Group | null) {
    this.physics = physics;
    this.root = root;
    this.components = new Map();
    this.byHandle = new Map();
    this.connections = [];
    this.joints = [];
  }

  addComponent(component: BuiltComponent): void {
    this.components.set(component.metadata.id, component);
    this.byHandle.set(component.body.handle, component);
  }

  addConnection(record: CastleJointRecord): void {
    this.connections.push(record);
    this.joints.push(record.joint);
  }

  getComponent(id: string): BuiltComponent | undefined {
    return this.components.get(id);
  }

  /** Look up a component by its Rapier body handle (collision routing, T3.7). */
  getByHandle(handle: number): BuiltComponent | undefined {
    return this.byHandle.get(handle);
  }

  /**
   * Detach a destroyed component (T3.11): remove its physics body — colliders
   * and joints go with it, so supported sections fall naturally (spec §8.3) —
   * drop it from collision routing, and unhook its mesh, returning it so the
   * caller can dispose of it. The component stays in the registry flagged
   * `destroyed`, so `destroyedCount` / `targetState` keep reporting it.
   */
  destroyComponent(id: string): THREE.Mesh | null {
    const c = this.components.get(id);
    if (c === undefined || c.destroyed) return null;
    this.destroyedMass += c.body.mass();
    this.physics.removeRigidBody(c.body);
    this.byHandle.delete(c.body.handle);
    c.destroyed = true;
    // Detaching a support body does NOT wake the sleeping bodies that were
    // resting on it — Rapier only wakes on contacts/forces/explicit calls — so
    // unsupported sections would hang in mid-air over the hole and the tower
    // would never collapse (verified: destroying 12 base blocks left the other
    // 138 asleep and floating). Wake every live component: unsupported blocks
    // fall and the collapse propagates through impacts, while supported blocks
    // simply re-sleep. Bounded cost (one tower's worth); the solver ignores the
    // at-rest ones. This is what makes "supported sections fall" (spec §8.3)
    // actually true.
    for (const other of this.components.values()) {
      if (other.destroyed) continue;
      other.body.wakeUp();
    }
    const mesh = c.mesh;
    c.mesh = null;
    return mesh;
  }

  /** Components at zero health (T3.6). Derived from live metadata.hp. */
  get destroyedCount(): number {
    let n = 0;
    for (const c of this.components.values()) if (c.metadata.hp <= 0) n += 1;
    return n;
  }

  /** Sum of every live component body's mass (T3.6); detached ones excluded. */
  get totalMass(): number {
    let mass = 0;
    for (const c of this.components.values()) {
      if (c.destroyed) continue;
      mass += c.body.mass();
    }
    return mass;
  }

  /** Current health state of each target component (win conditions). */
  targetState(): Map<string, HealthState> {
    const out = new Map<string, HealthState>();
    for (const [id, c] of this.components) {
      if (c.metadata.isTarget) {
        out.set(id, healthStateFor(c.metadata.hp, c.metadata.maxHp));
      }
    }
    return out;
  }

  /** Copy physics transforms onto the grey-box meshes (call per render). */
  syncRender(): void {
    for (const c of this.components.values()) {
      if (c.mesh === null) continue;
      const t = c.body.translation();
      const r = c.body.rotation();
      c.mesh.position.set(t.x, t.y, t.z);
      c.mesh.quaternion.set(r.x, r.y, r.z, r.w);
    }
  }

  dispose(): void {
    // Removing a body removes its joints with it (Rapier), so connections
    // between components are cleaned up automatically. Destroyed components
    // already had their body + mesh detached by destroyComponent.
    for (const c of this.components.values()) {
      if (c.destroyed) continue;
      this.physics.removeRigidBody(c.body);
      if (c.mesh !== null) {
        c.mesh.geometry.dispose();
        (c.mesh.material as THREE.Material).dispose();
        c.mesh.removeFromParent();
      }
    }
    this.components.clear();
    this.byHandle.clear();
    this.connections.length = 0;
    this.joints.length = 0;
    this.root?.removeFromParent();
  }
}

/** Builds castles from validated level data. */
export class CastleBuilder {
  private readonly physics: PhysicsWorld;
  private readonly scene: THREE.Object3D | null;
  private readonly materials: MaterialTable;

  constructor(
    physics: PhysicsWorld,
    scene: THREE.Object3D | null,
    materials: MaterialTable = loadMaterials(),
  ) {
    this.physics = physics;
    this.scene = scene;
    this.materials = materials;
  }

  /** Build every component, then every connection (joints need both bodies). */
  build(level: LevelCastle): Castle {
    const root = this.scene === null ? null : new THREE.Group();
    if (root !== null && this.scene !== null) this.scene.add(root);
    const castle = new Castle(this.physics, root);

    level.components.forEach((component, index) => {
      castle.addComponent(
        this.buildComponent(component, CASTLE_ENTITY_BASE + index, root),
      );
    });

    for (const connection of level.connections) {
      castle.addConnection(this.buildConnection(connection, castle));
    }

    return castle;
  }

  // ------------------------------------------------------------- components

  private buildComponent(
    component: CastleComponent,
    entityId: number,
    root: THREE.Group | null,
  ): BuiltComponent {
    const def = this.materials[component.material];
    const quat = toQuaternion(component.rotation);

    const bodyDesc = (
      component.physics.bodyType === 'fixed'
        ? RAPIER.RigidBodyDesc.fixed()
        : RAPIER.RigidBodyDesc.dynamic()
    )
      .setTranslation(
        component.position.x,
        component.position.y,
        component.position.z,
      )
      .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w });
    const body = this.physics.createRigidBody(bodyDesc, { entityId });

    const collider = this.physics.createCollider(
      this.buildColliderDesc(component, def.density),
      body,
    );

    const metadata: ComponentMetadata = {
      id: component.id,
      hp: component.health,
      maxHp: component.health,
      material: component.material,
      isTarget: component.isTarget ?? false,
      meshId: component.id,
      bodyHandle: body.handle,
    };

    let mesh: THREE.Mesh | null = null;
    if (root !== null) {
      mesh = new THREE.Mesh(
        new THREE.BoxGeometry(
          component.scale.x,
          component.scale.y,
          component.scale.z,
        ),
        new THREE.MeshStandardMaterial({
          color: MATERIAL_GREYBOX_COLORS[component.material],
          roughness: 0.85,
        }),
      );
      mesh.position.set(
        component.position.x,
        component.position.y,
        component.position.z,
      );
      mesh.quaternion.copy(quat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
    }

    return { metadata, body, collider, mesh, destroyed: false };
  }

  /**
   * Collider from the `physics.collider` hint — simplified shapes only, never
   * a trimesh of the render mesh (spec §9.2). Mass is the explicit
   * `physics.mass` when given, else density × collider volume.
   */
  private buildColliderDesc(
    component: CastleComponent,
    density: number,
  ): ColliderDesc {
    const hx = component.scale.x / 2;
    const hy = component.scale.y / 2;
    const hz = component.scale.z / 2;

    let desc: ColliderDesc;
    switch (component.physics.collider) {
      case 'sphere': {
        const radius = Math.max(component.scale.x, component.scale.y, component.scale.z) / 2;
        desc = RAPIER.ColliderDesc.ball(radius);
        break;
      }
      case 'capsule': {
        const radius = Math.min(component.scale.x, component.scale.z) / 2;
        desc = RAPIER.ColliderDesc.capsule(Math.max(0, hy - radius), radius);
        break;
      }
      case 'convex': {
        const hull = RAPIER.ColliderDesc.convexHull(boxCorners(hx, hy, hz));
        // A degenerate hull falls back to a plain box rather than no collider.
        desc = hull ?? RAPIER.ColliderDesc.cuboid(hx, hy, hz);
        break;
      }
      case 'box':
      default:
        // Unknown hints degrade to a box — the safe, cheapest default.
        desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz);
        break;
    }

    if (component.physics.mass !== undefined) {
      desc = desc.setMass(component.physics.mass);
    } else {
      desc = desc.setDensity(density);
    }
    desc = desc
      .setFriction(component.physics.friction ?? DEFAULT_FRICTION)
      .setRestitution(component.physics.restitution ?? DEFAULT_RESTITUTION)
      .setCollisionGroups(
        component.physics.bodyType === 'fixed'
          ? INTERACTION_GROUPS.STATIC
          : INTERACTION_GROUPS.DYNAMIC,
      )
      // Collision events let the DamageSystem (T3.7) route projectile hits to
      // the struck component; non-projectile pairs are filtered there.
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS);
    return desc;
  }

  // ------------------------------------------------------------ connections

  /**
   * Create the joint for one connection. Anchors are placed at the midpoint of
   * the two bodies so the joint is satisfied at build time (no initial
   * impulse). `breakForce` is recorded, not enforced — see the module note.
   */
  private buildConnection(
    connection: CastleConnection,
    castle: Castle,
  ): CastleJointRecord {
    const a = castle.getComponent(connection.componentA);
    const b = castle.getComponent(connection.componentB);
    if (a === undefined || b === undefined) {
      throw new Error(
        `CastleBuilder: connection "${connection.id}" references unknown ` +
          `component(s) ${connection.componentA}/${connection.componentB}`,
      );
    }

    const tA = a.body.translation();
    const tB = b.body.translation();
    const rA = a.body.rotation();
    const rB = b.body.rotation();
    const qA = new THREE.Quaternion(rA.x, rA.y, rA.z, rA.w);
    const qB = new THREE.Quaternion(rB.x, rB.y, rB.z, rB.w);
    const vA = new THREE.Vector3(tA.x, tA.y, tA.z);
    const vB = new THREE.Vector3(tB.x, tB.y, tB.z);
    const mid = vA.clone().add(vB).multiplyScalar(0.5);
    const anchorA = mid.clone().sub(vA).applyQuaternion(qA.clone().invert());
    const anchorB = mid.clone().sub(vB).applyQuaternion(qB.clone().invert());
    // Frames are the inverse body rotations so both joint frames coincide with
    // the world at build time, locking the current relative pose.
    const frameA = qA.clone().invert();
    const frameB = qB.clone().invert();

    let data: JointData;
    switch (connection.type) {
      case 'revolute': {
        // Hinge axis: world +Z expressed in body A's local frame. A grey-box
        // default assuming near-axis-aligned bodies; refine when real levels
        // author rotational joints.
        const axis = new THREE.Vector3(0, 0, 1).applyQuaternion(frameA);
        data = RAPIER.JointData.revolute(
          vec(anchorA),
          vec(anchorB),
          vec(axis),
        );
        break;
      }
      case 'rope':
        data = RAPIER.JointData.rope(
          vA.distanceTo(vB),
          { x: 0, y: 0, z: 0 },
          { x: 0, y: 0, z: 0 },
        );
        break;
      case 'spring':
        data = RAPIER.JointData.spring(
          vA.distanceTo(vB),
          SPRING_STIFFNESS,
          SPRING_DAMPING,
          { x: 0, y: 0, z: 0 },
          { x: 0, y: 0, z: 0 },
        );
        break;
      case 'fixed':
      default:
        data = RAPIER.JointData.fixed(
          vec(anchorA),
          quat(frameA),
          vec(anchorB),
          quat(frameB),
        );
        break;
    }

    const joint = this.physics.world.createImpulseJoint(
      data,
      a.body,
      b.body,
      true,
    );
    joint.setContactsEnabled(false); // connected parts must not self-collide
    return { connection, joint };
  }
}

// ------------------------------------------------------------------ helpers

/** Euler (radians, XYZ order) → quaternion, shared by body desc and mesh. */
function toQuaternion(rotation: Vector3): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(
    new THREE.Euler(rotation.x, rotation.y, rotation.z),
  );
}

function vec(v: THREE.Vector3): { x: number; y: number; z: number } {
  return { x: v.x, y: v.y, z: v.z };
}

function quat(q: THREE.Quaternion): { x: number; y: number; z: number; w: number } {
  return { x: q.x, y: q.y, z: q.z, w: q.w };
}

/** The 8 corners of a box (half-extents) as a flat Float32Array for hulls. */
function boxCorners(hx: number, hy: number, hz: number): Float32Array {
  const corners: number[] = [];
  for (const x of [-hx, hx]) {
    for (const y of [-hy, hy]) {
      for (const z of [-hz, hz]) corners.push(x, y, z);
    }
  }
  return new Float32Array(corners);
}