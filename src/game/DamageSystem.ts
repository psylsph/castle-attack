/**
 * Damage system (stage 3, T3.7–T3.10; spec §8.4, §9.4, §9.5).
 *
 * Routes Rapier collision events into castle-component health:
 *
 *  - `preStep()` samples the in-flight projectile's velocity BEFORE the
 *    solver runs. Reading it after the step would see the post-collision
 *    velocity (the shot may have stopped or bounced), so the impact velocity
 *    is captured a step early and consumed by `postStep()`.
 *  - `postStep()` drains the step's collision events, keeps only
 *    PROJECTILE ↔ castle-component pairs (T3.7: collision-group membership +
 *    body-handle registry), applies damage, tints the mesh by health state
 *    (T3.9), and emits `component:damaged` / `component:destroyed` (T3.10).
 *
 * Damage model (spec §9.4 "suggested initial model"):
 *
 *     impactEnergy = 0.5 · mass · min(speed, V_MAX)²
 *     damage       = impactEnergy · materialMult · projectileMult
 *
 * V_MAX clamps extreme velocities (spec §9.4 balancing limit). The
 * multipliers are the tuning knobs: with the Stage-3 default
 * `projectileDamageMult` of 0.03, a typical ~30 m/s shot deals ~135 damage —
 * stone (300 HP) cracks over ~3 hits, glass (50 HP) shatters in one. Hits
 * below `minImpactEnergy` are ignored as glancing/soft contacts. Splash
 * (T3.8): components within `splashRadius` of the impact take `splashFactor`
 * (default 0.25) of the direct damage.
 *
 * Destruction is signalled, not executed: this system only reduces health and
 * emits `component:destroyed`; the DestructionSystem (T3.11) removes the body
 * and spawns debris. Connection `breakForce` stays unenforced (see the
 * CastleBuilder module note) — structural failure happens by destroying the
 * component whose body anchors the joint.
 */
import type { MeshStandardMaterial } from 'three';
import type { Collider } from '@dimforge/rapier3d-compat';
import type { EventBus } from '../core/EventBus';
import type { MaterialTable } from '../data/materials';
import { CollisionGroup } from '../physics/collisionGroups';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import {
  MATERIAL_GREYBOX_COLORS,
  type BuiltComponent,
  type Castle,
} from './CastleBuilder';
import { healthStateFor, type HealthState, type Vector3 } from './types';

/** Tunable damage parameters (T3.8); Stage-3 defaults documented above. */
export interface DamageSystemConfig {
  /** projectileDamageMultiplier from the spec formula. */
  projectileDamageMult?: number;
  /** Projectile mass (kg) for the energy formula — match the live shot. */
  projectileMass?: number;
  /** V_MAX (m/s): impact speed clamped here so extreme falls can't one-shot. */
  maxImpactVelocity?: number;
  /** Hits below this impact energy (J) are ignored (glancing/soft contacts). */
  minImpactEnergy?: number;
  /** Splash radius around the impact point (m). */
  splashRadius?: number;
  /** Splash damage as a fraction of the direct-hit damage. */
  splashFactor?: number;
}

/** Injected dependencies — no trebuchet/scene coupling, so tests stay headless. */
export interface DamageSystemDeps {
  physics: PhysicsWorld;
  castle: Castle;
  eventBus: EventBus;
  materials: MaterialTable;
  /**
   * In-flight projectile velocity, or `null` when nothing is airborne.
   * Sampled once per step in `preStep()`, before the solver changes it.
   */
  getProjectileVelocity: () => Vector3 | null;
}

/** Grey-box tint darkening per health state (T3.9; stage 5 swaps for cracks). */
const STATE_TINT_FACTOR: Record<HealthState, number> = {
  healthy: 1.0,
  damaged: 0.72,
  critical: 0.5,
  destroyed: 0.35,
};

const DEFAULT_CONFIG: Required<DamageSystemConfig> = {
  projectileDamageMult: 0.03,
  projectileMass: 10,
  maxImpactVelocity: 60,
  minImpactEnergy: 100,
  splashRadius: 2,
  splashFactor: 0.25,
};

/**
 * Impact kinetic energy with the speed clamped to `[0, maxSpeed]` — the spec
 * §9.4 balancing limit. Pure for unit tests (T3.16).
 */
export function computeImpactEnergy(
  mass: number,
  speed: number,
  maxSpeed: number,
): number {
  const v = Math.min(Math.max(speed, 0), maxSpeed);
  return 0.5 * mass * v * v;
}

/**
 * The spec §9.4 formula: `impactEnergy · materialMult · projectileMult`.
 * Pure for unit tests (T3.16) — the multipliers stack linearly.
 */
export function computeDamage(
  impactEnergy: number,
  materialMult: number,
  projectileMult: number,
): number {
  return impactEnergy * materialMult * projectileMult;
}

/** Membership bits live in the upper 16 of Rapier's interaction groups. */
function isProjectile(collider: Collider): boolean {
  return (
    ((collider.collisionGroups() >>> 16) & CollisionGroup.PROJECTILE) !== 0
  );
}

export class DamageSystem {
  private readonly physics: PhysicsWorld;
  private readonly castle: Castle;
  private readonly eventBus: EventBus;
  private readonly materials: MaterialTable;
  private readonly getProjectileVelocity: () => Vector3 | null;
  private readonly cfg: Required<DamageSystemConfig>;

  /** Impact velocity captured in `preStep()`, consumed in `postStep()`. */
  private impactVelocity: Vector3 | null = null;

  constructor(deps: DamageSystemDeps, config: DamageSystemConfig = {}) {
    this.physics = deps.physics;
    this.castle = deps.castle;
    this.eventBus = deps.eventBus;
    this.materials = deps.materials;
    this.getProjectileVelocity = deps.getProjectileVelocity;
    this.cfg = {
      projectileDamageMult:
        config.projectileDamageMult ?? DEFAULT_CONFIG.projectileDamageMult,
      projectileMass: config.projectileMass ?? DEFAULT_CONFIG.projectileMass,
      maxImpactVelocity:
        config.maxImpactVelocity ?? DEFAULT_CONFIG.maxImpactVelocity,
      minImpactEnergy:
        config.minImpactEnergy ?? DEFAULT_CONFIG.minImpactEnergy,
      splashRadius: config.splashRadius ?? DEFAULT_CONFIG.splashRadius,
      splashFactor: config.splashFactor ?? DEFAULT_CONFIG.splashFactor,
    };
  }

  /** Sample the in-flight projectile velocity. Call BEFORE `physics.step`. */
  preStep(): void {
    this.impactVelocity = this.getProjectileVelocity();
  }

  /** Drain + process this step's collision events. Call AFTER `physics.step`. */
  postStep(): void {
    this.physics.drainCollisionEvents((h1, h2, started) => {
      if (started) this.processPair(h1, h2);
    });
  }

  /** Keep only PROJECTILE ↔ castle-component pairs (T3.7 filtering). */
  private processPair(h1: number, h2: number): void {
    const colliders = this.physics.world.colliders;
    const c1 = colliders.get(h1);
    const c2 = colliders.get(h2);
    if (c1 === null || c2 === null) return;

    const comp1 = this.castleComponentOf(c1);
    const comp2 = this.castleComponentOf(c2);
    let struck: BuiltComponent | undefined;
    if (isProjectile(c1)) struck = comp2;
    else if (isProjectile(c2)) struck = comp1;
    if (struck === undefined) return;

    this.applyHit(struck);
  }

  private castleComponentOf(collider: Collider): BuiltComponent | undefined {
    const body = collider.parent();
    if (body === null) return undefined;
    return this.castle.getByHandle(body.handle);
  }

  private applyHit(struck: BuiltComponent): void {
    const vel = this.impactVelocity;
    if (vel === null) return; // nothing airborne was captured this step
    const energy = computeImpactEnergy(
      this.cfg.projectileMass,
      Math.hypot(vel.x, vel.y, vel.z),
      this.cfg.maxImpactVelocity,
    );
    if (energy < this.cfg.minImpactEnergy) return; // soft/glancing contact

    const materialMult =
      this.materials[struck.metadata.material].damageMultiplier;
    const damage = computeDamage(
      energy,
      materialMult,
      this.cfg.projectileDamageMult,
    );

    const t = struck.body.translation();
    const impact: Vector3 = { x: t.x, y: t.y, z: t.z };
    this.applyDamage(struck, damage);
    this.applySplash(impact, damage * this.cfg.splashFactor, struck);
  }

  /** Reduced-factor damage to components inside the splash radius (T3.8). */
  private applySplash(
    impact: Vector3,
    damage: number,
    exclude: BuiltComponent,
  ): void {
    const r2 = this.cfg.splashRadius * this.cfg.splashRadius;
    for (const c of this.castle.components.values()) {
      if (c === exclude || c.metadata.hp <= 0) continue;
      const t = c.body.translation();
      const dx = t.x - impact.x;
      const dy = t.y - impact.y;
      const dz = t.z - impact.z;
      if (dx * dx + dy * dy + dz * dz <= r2) this.applyDamage(c, damage);
    }
  }

  /** Reduce health, tint by state, emit damaged/destroyed (T3.9–T3.10). */
  private applyDamage(component: BuiltComponent, damage: number): void {
    const md = component.metadata;
    if (md.hp <= 0) return; // already destroyed — don't re-emit
    const newHp = Math.max(0, md.hp - damage);
    if (newHp === md.hp) return; // zero damage — nothing to report
    md.hp = newHp;

    const state = healthStateFor(newHp, md.maxHp);
    this.tint(component, state);

    const t = component.body.translation();
    if (newHp <= 0) {
      this.eventBus.emit('component:destroyed', {
        metadata: md,
        position: { x: t.x, y: t.y, z: t.z },
      });
    } else {
      this.eventBus.emit('component:damaged', {
        id: md.id,
        material: md.material,
        hp: newHp,
        maxHp: md.maxHp,
        state,
      });
    }
  }

  /** Grey-box darkening by health state (T3.9). */
  private tint(component: BuiltComponent, state: HealthState): void {
    if (component.mesh === null) return;
    const mat = component.mesh.material as MeshStandardMaterial;
    mat.color.setHex(MATERIAL_GREYBOX_COLORS[component.metadata.material]);
    mat.color.multiplyScalar(STATE_TINT_FACTOR[state]);
  }
}