/**
 * One attempt at one level (stage 4, T4.4–T4.7, T4.9).
 *
 * Pure simulation with its own physics world, so a retry starts clean and level
 * balance can be tested headlessly. `render/SessionView.ts` draws it.
 */
import RAPIER from '@dimforge/rapier3d-compat';
import type { RigidBody } from '@dimforge/rapier3d-compat';
import { EventBus } from '../core/EventBus';
import type { AmmoDef, AmmoId, AmmoTable } from '../data/ammunition';
import type { MaterialTable } from '../data/materials';
import { CollisionGroup, INTERACTION_GROUPS } from '../physics/collisionGroups';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { CastleBuilder, type Castle } from './CastleBuilder';
import {
  counterweightDamage,
  DamageSystem,
  type LiveProjectile,
} from './DamageSystem';
import { DestructionSystem } from './DestructionSystem';
import { GameState } from './GameState';
import { hillHull, hillPad } from './hill';
import type { Level } from './LevelLoader';
import {
  bodyMass,
  ChainBall,
  createAmmoEffect,
  PIERCE_SPEED_KEPT,
  projectileShape,
  type AmmoEffect,
} from './Projectile';
import { DEFAULT_TREBUCHET_CONFIG, Trebuchet } from './Trebuchet';
import type { Vector3 } from './types';
import {
  computeScore,
  evaluateOutcome,
  ruinedFraction,
  RUIN_DISTANCE,
  starsFor,
  type CastleStatus,
} from './WinLossEvaluator';

/** Half-size of the ground slab; covers the 250 m out-of-bounds limit. */
const GROUND_HALF_SIZE = 280;
const GROUND_ENTITY_ID = 0;
const TERRAIN_ENTITY_BASE = 50; // trebuchet 1–5, castle from 100

/** Settle detection (T4.6; docs/balance.md). */
const SETTLE_SPEED = 0.4; // m/s
const SETTLE_QUIET = 0.5; // s of continuous calm
const SETTLE_TIMEOUT = 8; // s

export interface LevelResult {
  levelId: string;
  won: boolean;
  score: number;
  stars: 0 | 1 | 2 | 3;
  damagePercent: number;
  shotsUsed: number;
  shotsHit: number;
  elapsed: number;
}

export interface LevelSessionOptions {
  materials: MaterialTable;
  ammo: AmmoTable;
  /** Debris randomness; injectable for repeatable tests. */
  random?: () => number;
}

export class LevelSession {
  readonly level: Level;
  readonly eventBus = new EventBus();
  readonly state = new GameState(this.eventBus);
  readonly physics: PhysicsWorld;
  readonly castle: Castle;
  readonly trebuchet: Trebuchet;
  readonly destruction: DestructionSystem;

  private readonly damage: DamageSystem;
  private readonly ammo: AmmoTable;
  private readonly startPositions = new Map<string, Vector3>();
  private readonly masses = new Map<string, number>();
  private readonly totalMass: number;

  private selected: AmmoId = 'stone';
  private effects: AmmoEffect[] = [];
  private shotEffect: AmmoEffect | null = null;
  private chain: ChainBall | null = null;
  private consumeShot = false;
  /** Components struck this step that the shot is to fly through. */
  private readonly piercing: string[] = [];
  /** Components the shot has flown through, with their usual groups. */
  private readonly pierced = new Map<string, number>();
  private shotLanded = false;
  private quietTime = 0;
  private settleTime = 0;
  private shots = 0;
  private hits = 0;
  private time = 0;

  static async create(
    level: Level,
    options: LevelSessionOptions,
  ): Promise<LevelSession> {
    const physics = await PhysicsWorld.create({
      gravity: level.environment.gravity,
      // Keeps the trebuchet joints stiff (docs/balance.md).
      numSolverIterations: 8,
    });
    return new LevelSession(level, physics, options);
  }

  private constructor(
    level: Level,
    physics: PhysicsWorld,
    options: LevelSessionOptions,
  ) {
    this.level = level;
    this.physics = physics;
    this.ammo = options.ammo;

    this.buildTerrain();
    this.trebuchet = new Trebuchet(
      physics,
      {
        ...DEFAULT_TREBUCHET_CONFIG,
        counterweightMass: level.trebuchet.defaultCounterweightMass,
      },
      level.trebuchet.position,
    );
    this.castle = new CastleBuilder(physics, options.materials).build(
      level.castle,
    );
    let totalMass = 0;
    for (const [id, c] of this.castle.components) {
      const t = c.body.translation();
      this.startPositions.set(id, { x: t.x, y: t.y, z: t.z });
      // Fixed bodies report no mass of their own, so ask the collider.
      const mass = c.collider.mass();
      this.masses.set(id, mass);
      totalMass += mass;
    }
    this.totalMass = totalMass;

    this.damage = new DamageSystem({
      physics,
      castle: this.castle,
      eventBus: this.eventBus,
      materials: options.materials,
      getProjectiles: () => this.liveProjectiles(),
    });
    this.destruction = new DestructionSystem({
      physics,
      castle: this.castle,
      eventBus: this.eventBus,
      ...(options.random === undefined ? {} : { random: options.random }),
    });

    this.eventBus.on('projectile:impact', ({ position, componentId }) => {
      // A hit means the castle was the first thing struck, not a late bounce.
      if (componentId !== null && !this.shotLanded) this.hits += 1;
      this.shotLanded = true;
      const outcome = this.shotEffect?.onImpact({
        damage: this.damage,
        position,
        componentId,
      });
      // Applied after the step: bodies cannot change mid event drain.
      if (outcome === 'pierced' && componentId !== null) {
        this.piercing.push(componentId);
      }
      if (outcome === 'spent') {
        this.consumeShot = true;
        this.eventBus.emit('projectile:exploded', { position });
      }
    });

    this.selectAmmo(level.availableAmmo[0] ?? 'stone');
    this.state.transition('aiming');
  }

  // ------------------------------------------------------------- queries

  get selectedAmmo(): AmmoId {
    return this.selected;
  }

  get shotsUsed(): number {
    return this.shots;
  }

  get ammoLeft(): number {
    return this.level.maxAmmo - this.shots;
  }

  get elapsed(): number {
    return this.time;
  }

  /** Second ball of a chain shot in flight, or null. */
  get chainBody(): RigidBody | null {
    return this.chain?.body ?? null;
  }

  /** True from release until the shot first touches something. */
  get shotAirborne(): boolean {
    return this.trebuchet.state === 'released' && !this.shotLanded;
  }

  /** Ids of components on fire. */
  get burning(): string[] {
    return this.effects.flatMap((effect) => effect.burning);
  }

  /** Ids of components weakened by plague. */
  get weakened(): string[] {
    return this.damage.weakenedIds();
  }

  /** Ids of components made brittle by a quake shot. */
  get brittle(): string[] {
    return this.damage.brittleIds();
  }

  /** How much of the castle has been ruined so far. */
  status(): CastleStatus {
    const ruinedIds = new Set<string>();
    const targetIds: string[] = [];
    let ruinedMass = 0;
    for (const [id, c] of this.castle.components) {
      if (c.metadata.isTarget) targetIds.push(id);
      const start = this.startPositions.get(id);
      if (start === undefined) continue;
      if (!c.destroyed) {
        const t = c.body.translation();
        const moved = Math.hypot(t.x - start.x, t.y - start.y, t.z - start.z);
        if (moved <= RUIN_DISTANCE) continue;
      }
      ruinedIds.add(id);
      ruinedMass += this.masses.get(id) ?? 0;
    }
    return { totalMass: this.totalMass, ruinedMass, ruinedIds, targetIds };
  }

  // ------------------------------------------------------------- actions

  selectAmmo(id: AmmoId): void {
    if (!this.level.availableAmmo.includes(id)) return;
    if (this.trebuchet.state !== 'loaded') return;
    this.selected = id;
    this.trebuchet.setProjectile(projectileShape(this.ammo[id]));
  }

  /** Fire the selected ammo. Returns false if the level is not ready to. */
  fire(): boolean {
    if (this.state.phase !== 'aiming' || this.state.paused) return false;
    if (this.ammoLeft <= 0 || this.trebuchet.state !== 'loaded') return false;
    this.shots += 1;
    this.shotLanded = false;
    this.shotEffect = createAmmoEffect(this.def);
    if (this.shotEffect !== null) this.effects.push(this.shotEffect);
    this.trebuchet.fire();
    this.eventBus.emit('shot:fired', { ammo: this.selected });
    this.state.transition('flight');
    return true;
  }

  /** Advance one fixed physics step. */
  step(dt: number): void {
    if (this.state.paused) return;
    const phase = this.state.phase;
    if (phase === 'aiming' || phase === 'flight') this.time += dt;

    const before = this.trebuchet.state;
    this.trebuchet.fixedUpdate(dt);
    if (before === 'firing' && this.trebuchet.state === 'released') {
      this.onRelease();
    }
    this.applyWind(dt);
    this.damage.preStep();
    const approach = this.trebuchet.projectileBody.linvel();
    this.physics.step(dt);
    this.damage.postStep();
    this.destruction.update(dt);
    this.pierceStruck(approach);

    if (this.consumeShot) {
      this.consumeShot = false;
      this.trebuchet.consumeProjectile();
    }
    // Timed effects run only while a shot plays out, so time spent aiming
    // does not use up a plague barrel.
    if (phase === 'flight' || phase === 'evaluating') {
      this.damage.tick(dt);
      for (const effect of this.effects) {
        effect.onTick({ damage: this.damage }, dt);
      }
    }
    this.advancePhase(dt);
  }

  dispose(): void {
    this.eventBus.clear();
    this.physics.dispose();
  }

  // ----------------------------------------------------------- internals

  private get def(): AmmoDef {
    return this.ammo[this.selected];
  }

  private onRelease(): void {
    this.eventBus.emit('shot:released', { ammo: this.selected });
    if (this.def.chained !== true) return;
    this.chain = new ChainBall(
      this.physics,
      this.trebuchet.projectileBody,
      this.def,
    );
  }

  private liveProjectiles(): LiveProjectile[] {
    if (this.trebuchet.state !== 'released') return [];
    const def = this.def;
    const bodies = [this.trebuchet.projectileBody];
    if (this.chain !== null) bodies.push(this.chain.body);
    const { counterweightMass } = this.trebuchet.getConfig();
    const damageMult =
      def.damageMultiplier * counterweightDamage(counterweightMass);
    return bodies.map((body) => ({
      bodyHandle: body.handle,
      velocity: body.linvel(),
      mass: bodyMass(def),
      damageMult,
      materialMults: def.materialMultipliers,
    }));
  }

  /** Wind is an acceleration on the projectile, matching the preview. */
  private applyWind(dt: number): void {
    const { x, z } = this.level.environment.wind;
    if ((x === 0 && z === 0) || this.shotLanded) return;
    for (const p of this.liveProjectiles()) {
      this.physics.world
        .getRigidBody(p.bodyHandle)
        .applyImpulse({ x: x * p.mass * dt, y: 0, z: z * p.mass * dt }, true);
    }
  }

  private advancePhase(dt: number): void {
    switch (this.state.phase) {
      case 'aiming':
        if (
          this.level.timeLimit !== undefined &&
          this.time >= this.level.timeLimit
        ) {
          this.finishIfDecided();
        }
        break;
      case 'flight': {
        const { state } = this.trebuchet;
        if (state === 'resetting' || state === 'loaded') {
          this.quietTime = 0;
          this.settleTime = 0;
          this.state.transition('evaluating');
        }
        break;
      }
      case 'evaluating':
        this.settleTime += dt;
        this.quietTime = this.isQuiet() ? this.quietTime + dt : 0;
        if (
          this.trebuchet.state === 'loaded' &&
          (this.quietTime >= SETTLE_QUIET || this.settleTime >= SETTLE_TIMEOUT)
        ) {
          this.endShot();
          if (!this.finishIfDecided()) this.state.transition('aiming');
        }
        break;
      default:
        break;
    }
  }

  /**
   * Let the shot carry on through what it struck this step: give back most of
   * the speed the collision took and stop the two from touching again.
   */
  private pierceStruck(approach: Vector3): void {
    if (this.piercing.length === 0) return;
    for (const id of this.piercing.splice(0)) {
      const c = this.castle.getComponent(id);
      if (c === undefined || c.destroyed || this.pierced.has(id)) continue;
      const groups = c.collider.collisionGroups();
      this.pierced.set(id, groups);
      c.collider.setCollisionGroups(
        (groups & ~CollisionGroup.PROJECTILE) >>> 0,
      );
    }
    const k = PIERCE_SPEED_KEPT;
    this.trebuchet.projectileBody.setLinvel(
      { x: approach.x * k, y: approach.y * k, z: approach.z * k },
      true,
    );
  }

  /** Nothing the player is waiting on is still moving or burning. */
  private isQuiet(): boolean {
    if (this.effects.some((effect) => effect.pending)) return false;
    if (this.destruction.maxDebrisSpeed() > SETTLE_SPEED) return false;
    for (const c of this.castle.components.values()) {
      if (c.destroyed || c.body.isSleeping()) continue;
      const v = c.body.linvel();
      if (Math.hypot(v.x, v.y, v.z) > SETTLE_SPEED) return false;
    }
    return true;
  }

  private endShot(): void {
    this.chain?.dispose();
    this.chain = null;
    this.shotEffect = null;
    for (const [id, groups] of this.pierced) {
      const c = this.castle.getComponent(id);
      if (c?.destroyed === false) c.collider.setCollisionGroups(groups);
    }
    this.pierced.clear();
    this.damage.shotEnded();
    this.effects = this.effects.filter((effect) => effect.pending);
  }

  private finishIfDecided(): boolean {
    const { level } = this;
    const status = this.status();
    const outcome = evaluateOutcome({
      winConditions: level.winConditions,
      loseConditions: level.loseConditions,
      status,
      shotsUsed: this.shots,
      ammoLeft: this.ammoLeft,
      elapsed: this.time,
      timeLimit: level.timeLimit,
    });
    if (outcome === null) return false;
    const won = outcome === 'won';
    const damageFraction = ruinedFraction(status);
    const score = computeScore({
      damageFraction,
      shotsUsed: this.shots,
      shotsHit: this.hits,
      maxAmmo: level.maxAmmo,
      elapsed: this.time,
      timeLimit: level.timeLimit,
    });
    this.state.transition('result');
    this.eventBus.emit('level:finished', {
      levelId: level.id,
      won,
      score,
      stars: starsFor(won, score, level.parScore),
      damagePercent: damageFraction * 100,
      shotsUsed: this.shots,
      shotsHit: this.hits,
      elapsed: this.time,
    });
    return true;
  }

  private buildTerrain(): void {
    const ground = this.physics.createRigidBody(
      RAPIER.RigidBodyDesc.fixed().setTranslation(0, -0.5, 0),
      { entityId: GROUND_ENTITY_ID },
    );
    this.physics.createCollider(
      RAPIER.ColliderDesc.cuboid(GROUND_HALF_SIZE, 0.5, GROUND_HALF_SIZE)
        .setFriction(0.9)
        .setRestitution(0)
        .setCollisionGroups(INTERACTION_GROUPS.STATIC),
      ground,
    );

    this.level.environment.terrain.forEach((piece, i) => {
      const { position, scale } = piece;
      const body = this.physics.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(
          position.x,
          position.y,
          position.z,
        ),
        { entityId: TERRAIN_ENTITY_BASE + i },
      );
      const box = RAPIER.ColliderDesc.cuboid(
        scale.x / 2,
        scale.y / 2,
        scale.z / 2,
      );
      const shape =
        piece.collider === 'hill'
          ? (RAPIER.ColliderDesc.convexHull(hillHull(piece)) ?? box)
          : box;
      this.physics.createCollider(
        shape.setFriction(0.9).setCollisionGroups(INTERACTION_GROUPS.STATIC),
        body,
      );
      if (piece.collider === 'hill') {
        const { half, y } = hillPad(piece);
        this.physics.createCollider(
          RAPIER.ColliderDesc.cuboid(half.x, half.y, half.z)
            .setTranslation(0, y, 0)
            .setFriction(0.9)
            .setCollisionGroups(INTERACTION_GROUPS.STATIC),
          body,
        );
      }
    });
  }
}
