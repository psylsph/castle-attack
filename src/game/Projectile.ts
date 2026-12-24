/**
 * Ammo behaviour (stage 4, T4.9–T4.10; spec §11).
 *
 * The trebuchet owns the main projectile body; this module turns an ammo
 * definition into its launch shape, its damage profile, its special effect and,
 * for chain shot, the second ball.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import type { RigidBody } from '@dimforge/rapier3d-compat';
import type { AmmoDef, AmmoEffectDef } from '../data/ammunition';
import { INTERACTION_GROUPS } from '../physics/collisionGroups';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { DamageSystem } from './DamageSystem';
import type { ProjectileShape } from './Trebuchet';
import type { Vector3 } from './types';

/** Mass of one flying body: chained ammo is two balls sharing the total. */
export function bodyMass(def: AmmoDef): number {
  return def.chained === true ? def.mass / 2 : def.mass;
}

export function projectileShape(def: AmmoDef): ProjectileShape {
  return {
    mass: bodyMass(def),
    radius: def.radius,
    shape: def.shape,
    launchSpeed: def.launchSpeed ?? 1,
  };
}

export interface ImpactContext {
  damage: DamageSystem;
  position: Vector3;
  /** Struck castle component, or null for the ground, terrain or debris. */
  componentId: string | null;
}

export interface TickContext {
  damage: DamageSystem;
}

/** What a contact does to the projectile itself. */
export type ImpactOutcome =
  /** Bounces or rests, as physics has it. */
  | 'normal'
  /** Used up: removed at once. */
  | 'spent'
  /** Flies on through the component it struck. */
  | 'pierced';

/** Fraction of its speed a shot keeps after going through a component. */
export const PIERCE_SPEED_KEPT = 0.85;

/** One shot's special behaviour. New ammo adds a strategy, not core code. */
export interface AmmoEffect {
  /** True while the outcome must wait for this effect to finish. */
  readonly pending: boolean;
  /** Called for every contact. */
  onImpact(ctx: ImpactContext): ImpactOutcome;
  onTick(ctx: TickContext, dt: number): void;
  /** Components this effect is burning right now (for the view). */
  readonly burning: readonly string[];
}

/** Seconds between burn damage ticks. */
const BURN_INTERVAL = 0.5;

class BurnEffect implements AmmoEffect {
  private readonly def: Extract<AmmoEffectDef, { id: 'burn' }>;
  private targets: string[] | null = null;
  private ticksLeft = 0;
  private sinceTick = 0;

  get pending(): boolean {
    return this.ticksLeft > 0;
  }

  get burning(): readonly string[] {
    return this.pending ? (this.targets ?? []) : [];
  }

  constructor(def: Extract<AmmoEffectDef, { id: 'burn' }>) {
    this.def = def;
  }

  onImpact({ damage, position, componentId }: ImpactContext): ImpactOutcome {
    if (this.targets !== null || componentId === null) return 'normal';
    this.targets = damage.componentsWithin(position, this.def.radius);
    if (!this.targets.includes(componentId)) this.targets.push(componentId);
    this.ticksLeft = Math.round(this.def.duration / BURN_INTERVAL);
    return 'normal';
  }

  onTick({ damage }: TickContext, dt: number): void {
    if (this.targets === null || this.ticksLeft <= 0) return;
    this.sinceTick += dt;
    while (this.sinceTick >= BURN_INTERVAL && this.ticksLeft > 0) {
      this.sinceTick -= BURN_INTERVAL;
      this.ticksLeft -= 1;
      for (const id of this.targets) {
        damage.damageComponent(id, this.def.damagePerSecond * BURN_INTERVAL);
      }
    }
  }
}

class WeakenEffect implements AmmoEffect {
  private readonly def: Extract<AmmoEffectDef, { id: 'weaken' }>;
  readonly pending = false;
  readonly burning: readonly string[] = [];
  private used = false;

  constructor(def: Extract<AmmoEffectDef, { id: 'weaken' }>) {
    this.def = def;
  }

  onImpact({ damage, position, componentId }: ImpactContext): ImpactOutcome {
    if (this.used || componentId === null) return 'normal';
    this.used = true;
    for (const id of damage.componentsWithin(position, this.def.radius)) {
      damage.weaken(id, 1 / this.def.durability, this.def.duration);
    }
    return 'normal';
  }

  onTick(): void {
    // The damage system counts weakening down itself.
  }
}

class ExplodeEffect implements AmmoEffect {
  private readonly def: Extract<AmmoEffectDef, { id: 'explode' }>;
  readonly pending = false;
  readonly burning: readonly string[] = [];
  private used = false;

  constructor(def: Extract<AmmoEffectDef, { id: 'explode' }>) {
    this.def = def;
  }

  onImpact({ damage, position }: ImpactContext): ImpactOutcome {
    if (this.used) return 'normal';
    this.used = true;
    damage.damageRadius(position, this.def.radius, this.def.damage);
    return 'spent';
  }

  onTick(): void {
    // Instant effect.
  }
}

class PierceEffect implements AmmoEffect {
  readonly pending = false;
  readonly burning: readonly string[] = [];
  private left: number;

  constructor(def: Extract<AmmoEffectDef, { id: 'pierce' }>) {
    this.left = def.maxPierces;
  }

  onImpact({ componentId }: ImpactContext): ImpactOutcome {
    // The ground, a hill or rubble stops it for good.
    if (componentId === null) this.left = 0;
    if (this.left <= 0) return 'normal';
    this.left -= 1;
    return 'pierced';
  }

  onTick(): void {
    // Acts on contact only.
  }
}

class BrittleEffect implements AmmoEffect {
  private readonly def: Extract<AmmoEffectDef, { id: 'brittle' }>;
  readonly pending = false;
  readonly burning: readonly string[] = [];
  private used = false;

  constructor(def: Extract<AmmoEffectDef, { id: 'brittle' }>) {
    this.def = def;
  }

  onImpact({ damage, position, componentId }: ImpactContext): ImpactOutcome {
    if (this.used || componentId === null) return 'normal';
    this.used = true;
    for (const id of damage.componentsWithin(position, this.def.radius)) {
      damage.makeBrittle(id, 1 + this.def.damageAmp, this.def.duration);
    }
    return 'normal';
  }

  onTick(): void {
    // The damage system counts brittleness down itself.
  }
}

export function createAmmoEffect(def: AmmoDef): AmmoEffect | null {
  switch (def.effect?.id) {
    case 'burn':
      return new BurnEffect(def.effect);
    case 'weaken':
      return new WeakenEffect(def.effect);
    case 'explode':
      return new ExplodeEffect(def.effect);
    case 'pierce':
      return new PierceEffect(def.effect);
    case 'brittle':
      return new BrittleEffect(def.effect);
    case undefined:
      return null;
  }
}

const CHAIN_ENTITY_ID = 5; // trebuchet bodies use 1–4
const CHAIN_GAP = 0.9; // m between ball centres at launch
const CHAIN_LENGTH = 1.2; // m, rope-joint limit

/**
 * The second ball of a chain shot, roped to the main projectile. Created at
 * release, beside the first ball and with the same velocity, so the joint
 * starts slack and applies no impulse.
 */
export class ChainBall {
  readonly body: RigidBody;
  private readonly physics: PhysicsWorld;

  constructor(physics: PhysicsWorld, partner: RigidBody, def: AmmoDef) {
    this.physics = physics;
    const p = partner.translation();
    const v = partner.linvel();
    this.body = physics.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(p.x, p.y, p.z + CHAIN_GAP)
        .setLinvel(v.x, v.y, v.z)
        .setAngularDamping(1)
        .setCcdEnabled(true),
      { entityId: CHAIN_ENTITY_ID },
    );
    physics.createCollider(
      RAPIER.ColliderDesc.ball(def.radius)
        .setMass(bodyMass(def))
        .setFriction(0.6)
        .setRestitution(0.1)
        .setCollisionGroups(INTERACTION_GROUPS.PROJECTILE)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      this.body,
    );
    const origin = { x: 0, y: 0, z: 0 };
    physics.world.createImpulseJoint(
      RAPIER.JointData.rope(CHAIN_LENGTH, origin, origin),
      partner,
      this.body,
      true,
    );
  }

  dispose(): void {
    this.physics.removeRigidBody(this.body); // takes the joint with it
  }
}
