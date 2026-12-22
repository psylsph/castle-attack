/**
 * Trebuchet — the core mechanism (stage 2, ROADMAP decision D4: real
 * rigid-body simulation, not animation).
 *
 * Physics assembly (spec §9.2):
 *  - frame:         fixed body (base + two posts), carries the pivot
 *  - arm:           dynamic body, revolute joint to the frame at the pivot
 *  - counterweight: dynamic body, spherical joint at the arm's short end
 *                   (hangs + swings like a real hinged counterweight)
 *  - projectile:    kinematic-position while loaded/firing (parked at the
 *                   sling tip), switched to dynamic at release
 *
 * Firing (spec §10.2) is a state machine:
 *   loaded → firing → released → resetting → loaded
 * The launch is driven purely by the counterweight drop; nothing is
 * scripted. The holding "motor" is a kinematic hold during `loaded`
 * (plan risk-table fallback: "kinematic-hold during loaded, switch to
 * dynamic on fire()"), which sidesteps motor/physics fighting entirely.
 *
 * Coordinate conventions (documented here + docs/asset-spec.md):
 *  - target sits toward +X; the machine stands at the origin
 *  - the arm swings in the X-Y plane about the Z axis
 *  - φ = angle of the long-arm direction (pivot → sling end) from +X,
 *    CCW-positive. The long end is 6 m from the pivot, the short
 *    (counterweight) end 2 m.
 *  - pullback (0–180°, spec §10.1) maps the loaded long-arm angle into
 *    [180°, 220°] — i.e. pulled back-and-down, projectile low behind the
 *    machine, counterweight raised. 0° = arm horizontal-back, 180° =
 *    40° below it (projectile still clear of the ground at max sling).
 *  - release fires the projectile when φ crosses
 *    φ_release = 135° + releaseAngle. Because the swing is clockwise,
 *    the launch elevation ≈ (φ_release − 90°), so releaseAngle 0 gives
 *    the optimal ~45° loft and the ±30° slider trims it flatter/lofted.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import type { ImpulseJoint, RigidBody } from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { INTERACTION_GROUPS } from '../physics/collisionGroups';
import { PHYSICS_STEP } from '../core/GameLoop';
import { PhysicsWorld } from '../physics/PhysicsWorld';

// ---- grey-box dimensions (T2.1; final art must match — docs/asset-spec.md) ----
export const TREB = {
  pivotHeight: 5, // pivot above ground (m)
  armLong: 6, // pivot → sling end (m)
  armShort: 2, // pivot → counterweight end (m)
  armThickness: 0.3, // arm cross-section (m)
  cwWidth: 1,
  cwDepth: 1,
  cwHeight: 1.5, // counterweight box (m)
  projRadius: 0.25, // stone-ball radius (m)
  projMass: 10, // stone-ball mass (kg, spec §11.1)
  // Angular damping applied once the projectile goes dynamic. Impulse engines
  // model no rolling resistance, so a ball that lands and starts *rolling* on
  // flat ground would otherwise conserve velocity forever and hold the machine
  // in `released` (stage 3 gate hang). This bleeds the spin so ground friction
  // can bring it to rest. No effect on the ballistic flight: the ball is
  // released with ~zero spin, and spin doesn't couple to the arc anyway.
  projAngularDamping: 1.0,
} as const;

/** Sling length is authored in "units" (spec §10.1); 1 unit = 1 cm. */
const UNITS_TO_M = 0.01;
const DEG = Math.PI / 180;
/** Longest swing the preview will simulate (10 s). */
const MAX_SWING_STEPS = 600;

// Pullback (0–180°) → loaded long-arm angle (deg from +X, CCW).
const LOADED_ARM_MIN_DEG = 180;
const LOADED_ARM_MAX_DEG = 220;
// Release: projectile freed when the (clockwise) arm angle crosses this.
const RELEASE_ARM_BASE_DEG = 135;

/** Barrel half-height as a multiple of its radius. */
const BARREL_HALF_HEIGHT = 1.3;

/** Entity ids for the trebuchet's bodies (BodyRegistry routing, stage 3+). */
const EID = { frame: 1, arm: 2, cw: 3, proj: 4 } as const;

export type TrebuchetState =
  | 'idle'
  | 'loaded'
  | 'firing'
  | 'released'
  | 'resetting';

export interface TrebuchetConfig {
  /** Arm pullback, 0–180° (spec §10.1). Default 45. */
  pullbackDeg: number;
  /** Release-angle trim, −30…+30° (spec §10.1). Default 0 → ~45° loft. */
  releaseAngleDeg: number;
  /** Counterweight mass, 100–500 kg (spec §10.1). Default 200. */
  counterweightMass: number;
  /** Sling length, 50–150 units (spec §10.1). Default 100. */
  slingLengthUnits: number;
}

export const DEFAULT_TREBUCHET_CONFIG: TrebuchetConfig = {
  pullbackDeg: 45,
  releaseAngleDeg: 0,
  counterweightMass: 200,
  slingLengthUnits: 100,
};

/** Launch body for one kind of ammo; mass never changes the launch itself. */
export interface ProjectileShape {
  mass: number;
  radius: number;
  shape: 'ball' | 'barrel';
  color: string;
}

const STONE: ProjectileShape = {
  mass: TREB.projMass,
  radius: TREB.projRadius,
  shape: 'ball',
  color: '#9a938a',
};

/** Frame, arm and counterweight: contacts with these are not impacts. */
export function isTrebuchetEntity(entityId: number): boolean {
  return entityId >= EID.frame && entityId <= EID.cw;
}

export class Trebuchet {
  readonly physics: PhysicsWorld;
  state: TrebuchetState = 'idle';
  private config: TrebuchetConfig;

  // physics
  private frameBody: RigidBody;
  private armBody: RigidBody;
  private cwBody: RigidBody;
  private projBody: RigidBody;
  private cwCollider!: RAPIER.Collider;
  private projCollider!: RAPIER.Collider;
  private projectile: ProjectileShape = STONE;
  private readonly origin: THREE.Vector3;
  private readonly pivot: THREE.Vector3;

  // continuous arm angle tracking (radians, unwrapped across the 180° wrap)
  private contPhi = 0;
  private phiRelease = 0;
  private previousSpin = 0;
  private predicted:
    | { key: string; position: THREE.Vector3; velocity: THREE.Vector3 }
    | undefined;
  private resetTimer = 0;
  private settleTimer = 0;
  private releasedTimer = 0; // wall-clock since release; backstop vs. hangs

  // visuals (grey-box; replaced by GLB in stage 5 without touching physics)
  private root = new THREE.Group();
  private armMesh?: THREE.Object3D;
  private cwMesh?: THREE.Object3D;
  private projMesh?: THREE.Mesh;
  private slingLine?: THREE.Line;

  constructor(
    physics: PhysicsWorld,
    scene: THREE.Object3D | null,
    config: Partial<TrebuchetConfig> = {},
    position: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 },
  ) {
    this.origin = new THREE.Vector3(position.x, position.y, position.z);
    this.pivot = this.origin.clone().setY(position.y + TREB.pivotHeight);
    this.physics = physics;
    this.config = { ...DEFAULT_TREBUCHET_CONFIG, ...config };

    this.frameBody = this.buildFrame();
    const { arm, cw, proj } = this.buildBodies();
    this.armBody = arm;
    this.cwBody = cw;
    this.projBody = proj;

    this.buildArmJoint();
    this.buildCwJoint();

    if (scene !== null) this.buildVisuals(scene);
    this.placeLoaded();
    this.state = 'loaded';
  }

  // ---------------------------------------------------------------- build

  private buildFrame(): RigidBody {
    // Fixed body: base slab + two side supports. The arm and counterweight
    // swing in the x-y plane at z=0, *between* the supports (z=±1.2), so
    // they never strike them (spec §9.2: prefer simplified colliders).
    const body = this.physics.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(
        this.origin.x,
        this.origin.y,
        this.origin.z,
      ),
      { entityId: EID.frame },
    );
    const statics = INTERACTION_GROUPS.STATIC;
    // base slab: 4 (x) × 0.3 (y) × 3 (z), centred at y=0.15
    this.physics.createCollider(
      RAPIER.ColliderDesc.cuboid(2, 0.15, 1.5)
        .setTranslation(0, 0.15, 0)
        .setFriction(0.9)
        .setCollisionGroups(statics),
      body,
    );
    // two side supports at z=±1.2, ground → pivot height
    for (const z of [-1.2, 1.2]) {
      this.physics.createCollider(
        RAPIER.ColliderDesc.cuboid(0.15, TREB.pivotHeight / 2, 0.15)
          .setTranslation(0, TREB.pivotHeight / 2, z)
          .setCollisionGroups(statics),
        body,
      );
    }
    return body;
  }

  private buildBodies(): {
    arm: RigidBody;
    cw: RigidBody;
    proj: RigidBody;
  } {
    // Arm: dynamic, starts kinematic (held); collider is a symmetric box
    // centred on the body origin (geometric centre), so the centre of mass
    // sits at the origin and the pivot is an offset joint anchor.
    const arm = this.physics.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setCcdEnabled(false),
      { entityId: EID.arm },
    );
    this.physics.createCollider(
      RAPIER.ColliderDesc.cuboid(
        (TREB.armLong + TREB.armShort) / 2, // half-length 4 m
        TREB.armThickness / 2,
        TREB.armThickness / 2,
      )
        .setFriction(0.5)
        .setCollisionGroups(INTERACTION_GROUPS.DYNAMIC),
      arm,
    );

    // Counterweight: dynamic, starts kinematic; box hangs below its origin
    // (the top hook). Mass set explicitly (spec §9.3: mass from config).
    const cw = this.physics.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased(),
      { entityId: EID.cw },
    );
    this.cwCollider = this.physics.createCollider(
      RAPIER.ColliderDesc.cuboid(
        TREB.cwWidth / 2,
        TREB.cwHeight / 2,
        TREB.cwDepth / 2,
      )
        .setTranslation(0, -TREB.cwHeight / 2, 0) // hook at top
        .setMass(this.config.counterweightMass)
        .setFriction(0.7)
        .setCollisionGroups(INTERACTION_GROUPS.DYNAMIC),
      cw,
    );

    // Projectile: kinematic-position while loaded/firing; CCD on so it
    // can't tunnel the ground at high release speed (plan risk table).
    // Angular damping (TREB.projAngularDamping) stops a landed ball from
    // rolling forever and holding the machine in `released`.
    const proj = this.physics.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased()
        .setCcdEnabled(true)
        .setAngularDamping(TREB.projAngularDamping),
      { entityId: EID.proj },
    );
    this.projCollider = this.buildProjectileCollider(proj);

    return { arm, cw, proj };
  }

  private buildProjectileCollider(body: RigidBody): RAPIER.Collider {
    const { shape, radius, mass } = this.projectile;
    const desc =
      shape === 'barrel'
        ? RAPIER.ColliderDesc.cylinder(radius * BARREL_HALF_HEIGHT, radius)
        : RAPIER.ColliderDesc.ball(radius);
    return this.physics.createCollider(
      desc
        .setMass(mass)
        .setFriction(0.6)
        .setRestitution(0.1)
        .setCollisionGroups(INTERACTION_GROUPS.PROJECTILE)
        // Ground and debris contacts matter too (explosive barrel).
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      body,
    );
  }

  private buildArmJoint(): ImpulseJoint {
    // Revolute about Z at the pivot. anchor1 = pivot in frame-local space
    // (frame sits at the machine origin, unrotated) ; anchor2 = pivot in arm-local
    // space. The arm origin is its geometric centre; the pivot is 2 m
    // toward the short end → local (−2, 0, 0).
    const data = RAPIER.JointData.revolute(
      { x: 0, y: TREB.pivotHeight, z: 0 },
      { x: -TREB.armShort, y: 0, z: 0 },
      { x: 0, y: 0, z: 1 },
    );
    const joint = this.physics.world.createImpulseJoint(
      data,
      this.frameBody,
      this.armBody,
      true,
    );
    joint.setContactsEnabled(false); // arm must not collide with its frame
    return joint;
  }

  private buildCwJoint(): ImpulseJoint {
    // Spherical joint at the arm's short end (local −4, 0, 0) ↔ the
    // counterweight's top hook (its origin). Spherical (not fixed) so the
    // weight hangs and swings naturally; simpler than fixed-joint frames
    // and matches a real hinged counterweight.
    // The short end sits (armLong+armShort)/2 = 4 m from the geometric
    // centre on the arm's −X side; the counterweight hook is its origin.
    const shortEndLocal = -((TREB.armLong + TREB.armShort) / 2);
    const data = RAPIER.JointData.spherical(
      { x: shortEndLocal, y: 0, z: 0 },
      { x: 0, y: 0, z: 0 },
    );
    const joint = this.physics.world.createImpulseJoint(
      data,
      this.armBody,
      this.cwBody,
      true,
    );
    joint.setContactsEnabled(false);
    return joint;
  }

  // ------------------------------------------------------------- placement

  /** Long-arm direction (unit) for a given arm angle. */
  private armDir(phiRad: number): THREE.Vector3 {
    return new THREE.Vector3(Math.cos(phiRad), Math.sin(phiRad), 0);
  }

  private loadedArmAngleRad(): number {
    const deg =
      LOADED_ARM_MIN_DEG +
      (this.config.pullbackDeg / 180) *
        (LOADED_ARM_MAX_DEG - LOADED_ARM_MIN_DEG);
    return deg * DEG;
  }

  /**
   * Park arm + counterweight + projectile at the loaded (pullback) pose.
   * Called on build, on config change while loaded, and after a reset.
   */
  private placeLoaded(): void {
    const phi = this.loadedArmAngleRad();
    const u = this.armDir(phi);

    // Arm body origin = geometric centre. The pivot is 2 m toward the short
    // end (arm-local −X), i.e. at PIVOT − 2·u in world space, so the origin
    // must sit at PIVOT + 2·u for the pivot anchor to land on PIVOT.
    const armOrigin = this.pivot.clone().add(u.clone().multiplyScalar(TREB.armShort));
    this.armBody.setTranslation(armOrigin, true);
    this.armBody.setRotation(zQuat(phi), true);

    // Counterweight hook hangs at the arm's short end = PIVOT − armShort·u.
    const shortEnd = this.pivot.clone().sub(u.clone().multiplyScalar(TREB.armShort));
    this.cwBody.setTranslation(shortEnd, true);
    this.cwBody.setRotation(zQuat(0), true); // hangs straight down

    this.projCollider.setEnabled(true);
    if (this.projMesh !== undefined) this.projMesh.visible = true;
    this.placeProjectileAtSlingTip(phi);
    this.contPhi = phi; // seed continuous tracking (∈ [π, 2π) branch)
  }

  private slingRadiusM(): number {
    return TREB.armLong + this.config.slingLengthUnits * UNITS_TO_M;
  }

  private placeProjectileAtSlingTip(phi: number): void {
    // The projectile is kinematic-position while loaded/firing (parked at the
    // sling tip) and only turns dynamic at release (see releaseProjectile).
    // Restore that type here: after a shot the body is left Dynamic, and
    // without this a reloaded projectile would fall under gravity during
    // `loaded`, ignore setNextKinematicTranslation, and be released from a
    // stale pose — erratic reloads and a hung re-hold (stage 3 gate).
    this.projBody.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    const u = this.armDir(phi);
    const tip = this.pivot.clone().add(u.multiplyScalar(this.slingRadiusM()));
    this.projBody.setNextKinematicTranslation(tip);
    this.projBody.setTranslation(tip, true);
    this.projBody.setRotation(zQuat(0), true);
  }

  // ----------------------------------------------------------- public API

  setConfig(partial: Partial<TrebuchetConfig>): void {
    this.config = { ...this.config, ...partial };
    // Counterweight mass is a live collider property (plan T2.4: cheap,
    // once per aim phase).
    this.cwCollider.setMass(this.config.counterweightMass);
    // Re-park only while safely loaded (never mid-flight).
    if (this.state === 'loaded') this.placeLoaded();
  }

  getConfig(): Readonly<TrebuchetConfig> {
    return this.config;
  }

  /** Swap the loaded projectile (ammo choice). Ignored once firing starts. */
  setProjectile(shape: ProjectileShape): void {
    if (this.state !== 'loaded') return;
    this.projectile = shape;
    this.physics.world.removeCollider(this.projCollider, false);
    this.projCollider = this.buildProjectileCollider(this.projBody);
    if (this.projMesh !== undefined) {
      this.projMesh.geometry.dispose();
      this.projMesh.geometry = projectileGeometry(shape);
      (this.projMesh.material as THREE.MeshStandardMaterial).color.set(
        shape.color,
      );
    }
  }

  /** Remove a used-up projectile (it exploded) and start reloading. */
  consumeProjectile(): void {
    if (this.state !== 'released') return;
    this.projCollider.setEnabled(false);
    if (this.projMesh !== undefined) this.projMesh.visible = false;
    this.beginReset();
  }

  get projectileBody(): RigidBody {
    return this.projBody;
  }

  /** Begin the firing sequence (spec §10.2 step 5). */
  fire(): void {
    if (this.state !== 'loaded') return;
    this.state = 'firing';
    // Release the kinematic hold: arm + counterweight become dynamic and
    // the counterweight drop drives everything from here (no scripting).
    this.armBody.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    this.cwBody.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    this.armBody.wakeUp();
    this.cwBody.wakeUp();
    this.previousSpin = 0;
    this.phiRelease = (RELEASE_ARM_BASE_DEG + this.config.releaseAngleDeg) * DEG;
    // contPhi was seeded by placeLoaded() in the same angular branch as
    // phiRelease (both measured from +X up over the top), so the release
    // crossing compares consistently. Do NOT re-seed from armAngleRad()
    // here: it returns the (−π, π] branch and would false-release at once.
  }

  /**
   * Per-fixed-step state machine. Call BEFORE `physics.step` each step.
   */
  fixedUpdate(dt: number): void {
    switch (this.state) {
      case 'firing':
        this.updateFiring();
        break;
      case 'released':
        this.updateReleased(dt);
        break;
      case 'resetting':
        this.updateResetting(dt);
        break;
      default:
        break; // idle / loaded: kinematic hold, nothing to do
    }
  }

  private updateFiring(): void {
    // Park the (still kinematic) projectile at the moving sling tip.
    const previousPhi = this.contPhi;
    const phi = this.trackContinuousAngle();
    const spin = this.armBody.angvel().z;
    if (phi > this.phiRelease) {
      this.placeProjectileAtSlingTip(phi);
      this.previousSpin = spin;
      return;
    }
    // The clockwise swing crossed the release angle during the last step. The
    // arm turns ~7° per step, so releasing at the step's end pose would make
    // range jump by metres as power changes. Release at the crossing itself.
    const travelled = previousPhi - phi;
    const t = travelled > 0 ? (previousPhi - this.phiRelease) / travelled : 1;
    this.releaseProjectile(
      this.phiRelease,
      this.previousSpin + (spin - this.previousSpin) * t,
    );
  }

  /** Free the projectile at arm angle `phi` with the arm spinning at `spin`. */
  private releaseProjectile(phi: number, spin: number): void {
    this.placeProjectileAtSlingTip(phi);
    const r = this.armDir(phi).multiplyScalar(this.slingRadiusM());
    // v = ω × r, with ω purely about Z for this planar mechanism.
    const v = new THREE.Vector3(-spin * r.y, spin * r.x, 0);
    this.projBody.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
    this.projBody.setLinvel(v, true);
    this.projBody.wakeUp();
    this.releasedTimer = 0;
    this.state = 'released';
  }

  private static readonly SETTLE_TIMEOUT = 2.0; // s; hard cap on re-hold wait
  // Backstop: total wall-clock since release. settleTimer resets whenever the
  // ball moves, so a shot that never truly stops (e.g. a ball that keeps
  // rolling) would otherwise hold `released` forever. Angular damping makes
  // that rare, but this guarantees the machine always reloads.
  private static readonly RELEASE_TIMEOUT = 15.0; // s

  private updateReleased(dt: number): void {
    const p = this.projBody.translation();
    const v = this.projBody.linvel();
    const speed = Math.hypot(v.x, v.y, v.z);
    this.releasedTimer += dt; // independent of settle; see RELEASE_TIMEOUT
    const outOfBounds =
      Math.abs(p.x) > 250 || Math.abs(p.z) > 250 || p.y < -20;
    if (outOfBounds) {
      this.beginReset();
      return;
    }
    const onGround = p.y <= this.projectile.radius + 0.1;
    // Count continuous "at rest" time (speed below epsilon) rather than ground
    // time: a projectile that comes to rest on top of the castle — above the
    // ground plane — used to never accumulate settle time, so with the arm
    // still oscillating the reset never fired and the machine hung (stage 3
    // gate). Bouncing projectiles still reset the count, so the timeout only
    // fires once the shot has genuinely stopped.
    this.settleTimer = speed < 1.5 ? this.settleTimer + dt : 0;
    const armSlow =
      Math.abs(this.armBody.angvel().z) < 0.05 || this.armBody.isSleeping();
    const atRest = onGround && speed < 1.5;
    if (
      (atRest && armSlow) ||
      this.settleTimer >= Trebuchet.SETTLE_TIMEOUT ||
      this.releasedTimer >= Trebuchet.RELEASE_TIMEOUT
    ) {
      this.beginReset();
    }
  }

  /** Snapshot the swung pose, switch arm+cw back to kinematic, re-hold. */
  private beginReset(): void {
    const at = this.armBody.translation();
    const ar = this.armBody.rotation();
    const ct = this.cwBody.translation();
    this.resetFrom = {
      arm: new THREE.Vector3(at.x, at.y, at.z),
      armRot: { x: ar.x, y: ar.y, z: ar.z, w: ar.w },
      cw: new THREE.Vector3(ct.x, ct.y, ct.z),
    };
    this.armBody.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    this.cwBody.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    this.state = 'resetting';
    this.resetTimer = 0;
    this.settleTimer = 0;
  }

  private static readonly RESET_DURATION = 1.2; // s

  private updateResetting(dt: number): void {
    if (this.resetFrom === null) return; // snapshot taken on transition
    this.resetTimer += dt;
    const t = Math.min(this.resetTimer / Trebuchet.RESET_DURATION, 1);
    const eased = t * t * (3 - 2 * t); // smoothstep

    const phiTarget = this.loadedArmAngleRad();
    const start = this.resetFrom;
    const armTarget = this.pivot.clone().add(
      this.armDir(phiTarget).multiplyScalar(TREB.armShort),
    );
    const cur = new THREE.Vector3(
      start.arm.x + (armTarget.x - start.arm.x) * eased,
      start.arm.y + (armTarget.y - start.arm.y) * eased,
      start.arm.z + (armTarget.z - start.arm.z) * eased,
    );
    this.armBody.setTranslation(cur, true);
    this.armBody.setRotation(
      slerpZQuat(start.armRot, zQuat(phiTarget), eased),
      true,
    );
    const shortEnd = this.pivot.clone().sub(
      this.armDir(phiTarget).multiplyScalar(TREB.armShort),
    );
    const cwCur = new THREE.Vector3(
      start.cw.x + (shortEnd.x - start.cw.x) * eased,
      start.cw.y + (shortEnd.y - start.cw.y) * eased,
      start.cw.z + (shortEnd.z - start.cw.z) * eased,
    );
    this.cwBody.setTranslation(cwCur, true);
    this.cwBody.setRotation(zQuat(0), true);

    if (t >= 1) {
      // Reload: park a fresh projectile at the sling tip and re-hold.
      this.placeLoaded();
      this.resetFrom = null;
      this.state = 'loaded';
    }
  }

  private resetFrom: {
    arm: THREE.Vector3;
    armRot: { x: number; y: number; z: number; w: number };
    cw: THREE.Vector3;
  } | null = null;

  // ---------------------------------------------------------- angle maths

  /** Current long-arm angle from the body rotation (rad, (−π, π]). */
  private armAngleRad(): number {
    const { x, y, z, w } = this.armBody.rotation();
    // image of the arm-local +X axis under the body rotation
    const dirX = 1 - 2 * (y * y + z * z);
    const dirY = 2 * (x * y + z * w);
    return Math.atan2(dirY, dirX);
  }

  /** Unwrap the arm angle across the ±π boundary; returns continuous φ. */
  private trackContinuousAngle(): number {
    const raw = this.armAngleRad();
    let delta = raw - this.contPhi;
    while (delta > Math.PI) delta -= 2 * Math.PI;
    while (delta < -Math.PI) delta += 2 * Math.PI;
    this.contPhi += delta;
    return this.contPhi;
  }

  // ------------------------------------------------------------ getters

  getArmAngleDeg(): number {
    return this.contPhi / DEG;
  }

  getProjectilePosition(): THREE.Vector3 {
    const t = this.projBody.translation();
    return new THREE.Vector3(t.x, t.y, t.z);
  }

  getProjectileVelocity(): THREE.Vector3 {
    const v = this.projBody.linvel();
    return new THREE.Vector3(v.x, v.y, v.z);
  }

  /** Muzzle = current projectile position (preview origin while loaded). */
  getMuzzlePoint(): THREE.Vector3 {
    return this.getProjectilePosition();
  }

  /**
   * Release pose for the trajectory preview, found by swinging a throwaway copy
   * of the machine (about a second of simulation for five bodies). A formula
   * cannot follow the hinged counterweight: the earlier energy estimate was up
   * to 44% too fast at extreme settings (docs/balance.md). Cached per setting.
   */
  getPredictedRelease(): {
    position: THREE.Vector3;
    velocity: THREE.Vector3;
  } {
    const key = JSON.stringify(this.config);
    if (this.predicted?.key !== key) {
      this.predicted = { key, ...this.simulateRelease() };
    }
    return {
      position: this.predicted.position.clone(),
      velocity: this.predicted.velocity.clone(),
    };
  }

  private simulateRelease(): {
    position: THREE.Vector3;
    velocity: THREE.Vector3;
  } {
    const { world } = this.physics;
    const physics = PhysicsWorld.createReady({
      gravity: world.gravity,
      numSolverIterations: world.numSolverIterations,
    });
    try {
      const copy = new Trebuchet(physics, null, this.config, this.origin);
      copy.fire();
      for (let i = 0; i < MAX_SWING_STEPS; i += 1) {
        copy.fixedUpdate(PHYSICS_STEP);
        if (copy.state === 'released') break;
        physics.step(PHYSICS_STEP);
      }
      return {
        position: copy.getProjectilePosition(),
        velocity: copy.getProjectileVelocity(),
      };
    } finally {
      physics.dispose();
    }
  }

  // ------------------------------------------------------------ visuals

  private buildVisuals(scene: THREE.Object3D): void {
    const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.9 });
    const iron = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.6 });

    // frame: base slab + two side supports + pivot axle (grey-box mirrors
    // the colliders; the axle is visual-only)
    const base = new THREE.Mesh(new THREE.BoxGeometry(4, 0.3, 3), wood);
    base.position.set(0, 0.15, 0).add(this.origin);
    base.castShadow = base.receiveShadow = true;
    this.root.add(base);
    for (const z of [-1.2, 1.2]) {
      const post = new THREE.Mesh(
        new THREE.BoxGeometry(0.3, TREB.pivotHeight, 0.3),
        wood,
      );
      post.position.set(0, TREB.pivotHeight / 2, z).add(this.origin);
      post.castShadow = post.receiveShadow = true;
      this.root.add(post);
    }
    const axle = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 2.6), iron);
    axle.position.copy(this.pivot);
    this.root.add(axle);

    // arm: box along local X, centred on the body origin
    this.armMesh = new THREE.Mesh(
      new THREE.BoxGeometry(TREB.armLong + TREB.armShort, TREB.armThickness, TREB.armThickness),
      wood,
    );
    this.armMesh.castShadow = true;
    this.root.add(this.armMesh);

    // counterweight: box hanging below its origin (hook)
    this.cwMesh = new THREE.Mesh(
      new THREE.BoxGeometry(TREB.cwWidth, TREB.cwHeight, TREB.cwDepth),
      iron,
    );
    this.cwMesh.castShadow = this.cwMesh.receiveShadow = true;
    this.root.add(this.cwMesh);

    // projectile: stone sphere
    this.projMesh = new THREE.Mesh(
      projectileGeometry(this.projectile),
      new THREE.MeshStandardMaterial({
        color: this.projectile.color,
        roughness: 1,
      }),
    );
    this.projMesh.castShadow = true;
    this.root.add(this.projMesh);

    // sling: line from arm tip to projectile
    const slingGeo = new THREE.BufferGeometry();
    slingGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array(6), 3),
    );
    this.slingLine = new THREE.Line(
      slingGeo,
      new THREE.LineBasicMaterial({ color: 0x5a4632 }),
    );
    this.root.add(this.slingLine);

    scene.add(this.root);
  }

  /** Copy physics transforms onto the grey-box meshes (call per render). */
  syncRender(): void {
    if (
      this.armMesh === undefined ||
      this.cwMesh === undefined ||
      this.projMesh === undefined ||
      this.slingLine === undefined
    )
      return;
    const at = this.armBody.translation();
    const ar = this.armBody.rotation();
    this.armMesh.position.set(at.x, at.y, at.z);
    this.armMesh.quaternion.set(ar.x, ar.y, ar.z, ar.w);

    const ct = this.cwBody.translation();
    const cr = this.cwBody.rotation();
    this.cwMesh.position.set(ct.x, ct.y, ct.z);
    this.cwMesh.quaternion.set(cr.x, cr.y, cr.z, cr.w);

    const pt = this.projBody.translation();
    this.projMesh.position.set(pt.x, pt.y, pt.z);
    const pr = this.projBody.rotation();
    this.projMesh.quaternion.set(pr.x, pr.y, pr.z, pr.w);

    // sling: arm long-end (pivot + armLong·u) → projectile
    const phi = this.armAngleRad();
    const u = this.armDir(phi);
    const armTip = this.pivot.clone().add(u.multiplyScalar(TREB.armLong));
    const pos = this.slingLine.geometry.getAttribute(
      'position',
    ) as THREE.BufferAttribute;
    pos.setXYZ(0, armTip.x, armTip.y, armTip.z);
    pos.setXYZ(1, pt.x, pt.y, pt.z);
    pos.needsUpdate = true;
  }

  dispose(): void {
    // Remove bodies via the world; joints go with their bodies.
    for (const b of [this.projBody, this.cwBody, this.armBody, this.frameBody]) {
      this.physics.removeRigidBody(b);
    }
    this.root.removeFromParent();
  }
}

function projectileGeometry(shape: ProjectileShape): THREE.BufferGeometry {
  return shape.shape === 'barrel'
    ? new THREE.CylinderGeometry(
        shape.radius,
        shape.radius,
        shape.radius * BARREL_HALF_HEIGHT * 2,
        16,
      )
    : new THREE.SphereGeometry(shape.radius, 20, 16);
}

// ---- quaternion helpers (Z-axis rotations + slerp) ----

function zQuat(angleRad: number): { x: number; y: number; z: number; w: number } {
  const h = angleRad / 2;
  return { x: 0, y: 0, z: Math.sin(h), w: Math.cos(h) };
}

function slerpZQuat(
  a: { x: number; y: number; z: number; w: number },
  b: { x: number; y: number; z: number; w: number },
  t: number,
): { x: number; y: number; z: number; w: number } {
  // Both are Z-only quaternions → slerp reduces to lerping the half-angle.
  const angleA = 2 * Math.atan2(a.z, a.w);
  const angleB = 2 * Math.atan2(b.z, b.w);
  return zQuat(angleA + (angleB - angleA) * t);
}