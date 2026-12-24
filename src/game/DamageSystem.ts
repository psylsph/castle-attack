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
 *    body-handle registry), applies damage and emits `component:damaged` / `component:destroyed` (T3.10).
 *
 * Damage model (spec §9.4 "suggested initial model"):
 *
 *     impactEnergy = 0.5 · mass · min(speed, V_MAX)²
 *     damage       = impactEnergy · materialMult · projectileMult
 *
 * V_MAX clamps extreme velocities (spec §9.4 balancing limit). The
 * multipliers are the tuning knobs: with the Stage-3 default
 * `projectileDamageMult` of 0.05, a typical ~30 m/s shot deals ~225 damage —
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
import type { Collider } from '@dimforge/rapier3d-compat';
import type { EventBus } from '../core/EventBus';
import type { MaterialTable } from '../data/materials';
import { CollisionGroup } from '../physics/collisionGroups';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import { type BuiltComponent, type Castle } from './CastleBuilder';
import { isTrebuchetEntity } from './Trebuchet';
import { healthStateFor, type MaterialName, type Vector3 } from './types';

/** Tunable damage parameters (T3.8); Stage-3 defaults documented above. */
export interface DamageSystemConfig {
  /** projectileDamageMultiplier from the spec formula. */
  projectileDamageMult?: number;
  /** V_MAX (m/s): impact speed clamped here so extreme falls can't one-shot. */
  maxImpactVelocity?: number;
  /** Hits below this impact energy (J) are ignored (glancing/soft contacts). */
  minImpactEnergy?: number;
  /** Splash radius around the impact point (m). */
  splashRadius?: number;
  /** Splash damage as a fraction of the direct-hit damage. */
  splashFactor?: number;
}

/** One flying body, sampled before the solver changes its velocity. */
export interface LiveProjectile {
  bodyHandle: number;
  velocity: Vector3;
  mass: number;
  /** Ammo damage multiplier (spec §11). */
  damageMult: number;
  /** Extra per-material multipliers, e.g. spiked ball against wood. */
  materialMults?: Partial<Record<MaterialName, number | undefined>> | undefined;
}

/** Injected dependencies — no trebuchet/scene coupling, so tests stay headless. */
export interface DamageSystemDeps {
  physics: PhysicsWorld;
  castle: Castle;
  eventBus: EventBus;
  materials: MaterialTable;
  /**
   * Released projectile bodies; empty when nothing is in flight. Sampled once
   * per step in `preStep()`, before the solver changes the velocities.
   */
  getProjectiles: () => readonly LiveProjectile[];
}

const DEFAULT_CONFIG: Required<DamageSystemConfig> = {
  projectileDamageMult: 0.05,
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

function distanceTo(component: BuiltComponent, point: Vector3): number {
  const t = component.body.translation();
  return Math.hypot(t.x - point.x, t.y - point.y, t.z - point.z);
}

/** Counterweight (kg) at which a shot deals its normal damage. */
const STANDARD_COUNTERWEIGHT = 200;
/** Extra kilograms that add another 100% damage. */
const COUNTERWEIGHT_DOUBLING = 1200;

/**
 * Damage factor for a counterweight: 100 kg 0.92, 200 kg 1, 500 kg 1.25. The
 * launch physics makes a heavier weight throw *shorter* (docs/balance.md), so
 * this is what the player gets in exchange for the range.
 */
export function counterweightDamage(massKg: number): number {
  return 1 + (massKg - STANDARD_COUNTERWEIGHT) / COUNTERWEIGHT_DOUBLING;
}

/** Extra damage taken for a while. */
interface Debuff {
  factor: number;
  remaining: number;
}

export class DamageSystem {
  private readonly physics: PhysicsWorld;
  private readonly castle: Castle;
  private readonly eventBus: EventBus;
  private readonly materials: MaterialTable;
  private readonly getProjectiles: () => readonly LiveProjectile[];
  private readonly cfg: Required<DamageSystemConfig>;

  /** Projectiles captured in `preStep()`, by body handle. */
  private readonly live = new Map<number, LiveProjectile>();
  /** Components taking extra damage for a while (plague barrel). */
  private readonly weakened = new Map<string, Debuff>();
  /** The same from quake shot, with its own look and clock. */
  private readonly brittle = new Map<string, Debuff>();
  /** Brittle components whose clock waits for the current shot to end. */
  private readonly held = new Set<string>();

  constructor(deps: DamageSystemDeps, config: DamageSystemConfig = {}) {
    this.physics = deps.physics;
    this.castle = deps.castle;
    this.eventBus = deps.eventBus;
    this.materials = deps.materials;
    this.getProjectiles = deps.getProjectiles;
    this.cfg = {
      projectileDamageMult:
        config.projectileDamageMult ?? DEFAULT_CONFIG.projectileDamageMult,
      maxImpactVelocity:
        config.maxImpactVelocity ?? DEFAULT_CONFIG.maxImpactVelocity,
      minImpactEnergy: config.minImpactEnergy ?? DEFAULT_CONFIG.minImpactEnergy,
      splashRadius: config.splashRadius ?? DEFAULT_CONFIG.splashRadius,
      splashFactor: config.splashFactor ?? DEFAULT_CONFIG.splashFactor,
    };
  }

  /** Sample the in-flight projectile velocity. Call BEFORE `physics.step`. */
  preStep(): void {
    this.live.clear();
    for (const p of this.getProjectiles()) this.live.set(p.bodyHandle, p);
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

    const [shot, other] = isProjectile(c1) ? [c1, c2] : [c2, c1];
    if (!isProjectile(shot)) return;
    const shotBody = shot.parent();
    const otherBody = other.parent();
    if (shotBody === null || otherBody === null) return;
    const projectile = this.live.get(shotBody.handle);
    if (projectile === undefined) return; // not in flight when sampled
    const entity = this.physics.getRegistry().get(otherBody.handle);
    if (entity !== undefined && isTrebuchetEntity(entity.entityId)) return;

    const struck = this.castleComponentOf(other);
    const t = shotBody.translation();
    // Hit first, so effects act on the castle as the impact left it.
    if (struck !== undefined) this.applyHit(struck, projectile);
    this.eventBus.emit('projectile:impact', {
      position: { x: t.x, y: t.y, z: t.z },
      componentId: struck?.metadata.id ?? null,
    });
  }

  /** Count down debuffs. Call once per step while the level is live. */
  tick(dt: number): void {
    for (const debuffs of [this.weakened, this.brittle]) {
      for (const [id, d] of debuffs) {
        if (debuffs === this.brittle && this.held.has(id)) continue;
        d.remaining -= dt;
        if (d.remaining <= 0) debuffs.delete(id);
      }
    }
  }

  /** Make a component take `factor`× damage for `duration` seconds. */
  weaken(id: string, factor: number, duration: number): void {
    this.weakened.set(id, { factor, remaining: duration });
  }

  /** Components currently weakened by plague. */
  weakenedIds(): string[] {
    return [...this.weakened.keys()];
  }

  /**
   * Make a component brittle: `factor`× damage for `duration` seconds. Repeats
   * do not multiply; the stronger factor and the longer time left win. The
   * clock starts at {@link shotEnded}: a castle takes most of 8 s to settle,
   * so otherwise it would run out before the next shot could land.
   */
  makeBrittle(id: string, factor: number, duration: number): void {
    const old = this.brittle.get(id);
    this.brittle.set(id, {
      factor: Math.max(factor, old?.factor ?? 1),
      remaining: Math.max(duration, old?.remaining ?? 0),
    });
    this.held.add(id);
  }

  /** The shot has settled: brittleness it caused starts running out. */
  shotEnded(): void {
    this.held.clear();
  }

  /** Components currently brittle from a quake shot. */
  brittleIds(): string[] {
    return [...this.brittle.keys()];
  }

  /** Ids of standing components whose centre is within `radius` of a point. */
  componentsWithin(point: Vector3, radius: number): string[] {
    const ids: string[] = [];
    for (const [id, c] of this.castle.components) {
      if (c.metadata.hp <= 0) continue;
      if (distanceTo(c, point) <= radius) ids.push(id);
    }
    return ids;
  }

  /** Damage one component directly (burning). */
  damageComponent(id: string, damage: number): void {
    const c = this.castle.getComponent(id);
    if (c !== undefined) this.applyDamage(c, damage);
  }

  /** Damage everything around a point, falling off linearly to the edge. */
  damageRadius(point: Vector3, radius: number, damage: number): void {
    // Take every distance first: each destruction pushes its neighbours.
    const hits: [BuiltComponent, number][] = [];
    for (const c of this.castle.components.values()) {
      if (c.metadata.hp <= 0) continue;
      const distance = distanceTo(c, point);
      if (distance < radius) hits.push([c, damage * (1 - distance / radius)]);
    }
    for (const [c, amount] of hits) this.applyDamage(c, amount);
  }

  private castleComponentOf(collider: Collider): BuiltComponent | undefined {
    const body = collider.parent();
    if (body === null) return undefined;
    return this.castle.getByHandle(body.handle);
  }

  private applyHit(struck: BuiltComponent, projectile: LiveProjectile): void {
    if (struck.metadata.hp <= 0) return;
    const vel = projectile.velocity;
    const energy = computeImpactEnergy(
      projectile.mass,
      Math.hypot(vel.x, vel.y, vel.z),
      this.cfg.maxImpactVelocity,
    );
    if (energy < this.cfg.minImpactEnergy) return; // soft/glancing contact

    const material = struck.metadata.material;
    const base = computeDamage(
      energy,
      this.materials[material].damageMultiplier,
      this.cfg.projectileDamageMult * projectile.damageMult,
    );

    const t = struck.body.translation();
    const impact: Vector3 = { x: t.x, y: t.y, z: t.z };
    const bonus = (m: MaterialName): number =>
      projectile.materialMults?.[m] ?? 1;
    this.applyDamage(struck, base * bonus(material));
    this.applySplash(impact, base * this.cfg.splashFactor, struck, bonus);
  }

  /** Reduced-factor damage to components inside the splash radius (T3.8). */
  private applySplash(
    impact: Vector3,
    damage: number,
    exclude: BuiltComponent,
    bonus: (material: MaterialName) => number,
  ): void {
    for (const c of this.castle.components.values()) {
      if (c === exclude || c.metadata.hp <= 0) continue;
      if (distanceTo(c, impact) <= this.cfg.splashRadius) {
        this.applyDamage(c, damage * bonus(c.metadata.material));
      }
    }
  }

  /** Reduce health and emit damaged/destroyed (T3.9–T3.10). */
  private applyDamage(component: BuiltComponent, damage: number): void {
    const md = component.metadata;
    if (md.hp <= 0) return; // already destroyed — don't re-emit
    // Plague and quake do not multiply either: the stronger one counts.
    const factor = Math.max(
      this.weakened.get(md.id)?.factor ?? 1,
      this.brittle.get(md.id)?.factor ?? 1,
    );
    const newHp = Math.max(0, md.hp - damage * factor);
    if (newHp === md.hp) return; // zero damage — nothing to report
    md.hp = newHp;

    const state = healthStateFor(newHp, md.maxHp);

    const t = component.body.translation();
    if (newHp <= 0) {
      this.weakened.delete(md.id);
      this.brittle.delete(md.id);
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
}
