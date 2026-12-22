/**
 * One attempt at one level (stage 4, T4.4–T4.7, T4.9).
 *
 * Owns its own physics world and scene subtree, so {@link LevelSession.dispose}
 * tears down everything a level created and a retry starts clean. Runs without
 * a renderer (`parent: null`), which is how level balance is tested.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { EventBus } from '../core/EventBus';
import type { AmmoDef, AmmoId, AmmoTable } from '../data/ammunition';
import type { MaterialTable } from '../data/materials';
import { INTERACTION_GROUPS } from '../physics/collisionGroups';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { DustPuffs } from '../render/DustPuffs';
import { CastleBuilder, type Castle } from './CastleBuilder';
import { DamageSystem, type LiveProjectile } from './DamageSystem';
import { DestructionSystem } from './DestructionSystem';
import { GameState } from './GameState';
import type { Level } from './LevelLoader';
import {
  bodyMass,
  ChainBall,
  createAmmoEffect,
  projectileShape,
  type AmmoEffect,
} from './Projectile';
import { TrajectoryPreview } from './TrajectoryPreview';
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
  /** Scene node to build under; null runs headless. */
  parent: THREE.Object3D | null;
  groundColor?: number;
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
  readonly preview: TrajectoryPreview | null;

  private readonly root: THREE.Group | null;
  private readonly damage: DamageSystem;
  private readonly dust: DustPuffs | null;
  private readonly ammo: AmmoTable;
  private readonly startPositions = new Map<string, Vector3>();
  private readonly masses = new Map<string, number>();
  private readonly totalMass: number;

  private selected: AmmoId = 'stone';
  private effects: AmmoEffect[] = [];
  private shotEffect: AmmoEffect | null = null;
  private chain: ChainBall | null = null;
  private consumeShot = false;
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
    this.root = options.parent === null ? null : new THREE.Group();
    if (this.root !== null) options.parent?.add(this.root);

    this.buildTerrain(options.groundColor ?? 0x74a654);
    this.trebuchet = new Trebuchet(
      physics,
      this.root,
      {
        ...DEFAULT_TREBUCHET_CONFIG,
        counterweightMass: level.trebuchet.defaultCounterweightMass,
      },
      level.trebuchet.position,
    );
    this.castle = new CastleBuilder(
      physics,
      this.root,
      options.materials,
    ).build(level.castle);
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
      debrisRoot: this.root,
      ...(options.random === undefined ? {} : { random: options.random }),
    });

    if (this.root === null) {
      this.dust = null;
      this.preview = null;
    } else {
      const dust = new DustPuffs(this.root);
      this.dust = dust;
      this.eventBus.on('component:destroyed', ({ position }) =>
        dust.spawn(position),
      );
      this.preview = new TrajectoryPreview(this.root, {
        gravityY: level.environment.gravity.y,
        wind: level.environment.wind,
      });
    }

    this.eventBus.on('projectile:impact', ({ position, componentId }) => {
      // A hit means the castle was the first thing struck, not a late bounce.
      if (componentId !== null && !this.shotLanded) this.hits += 1;
      this.shotLanded = true;
      const usedUp = this.shotEffect?.onImpact({
        damage: this.damage,
        position,
        componentId,
      });
      // Applied after the step: bodies cannot change mid event drain.
      if (usedUp === true) this.consumeShot = true;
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
    this.physics.step(dt);
    this.damage.postStep();
    this.destruction.update(dt);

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

  /** Copy physics onto meshes. `dt` is the real time since the last frame. */
  render(dt: number): void {
    this.trebuchet.syncRender();
    this.castle.syncRender();
    this.chain?.syncRender();
    if (!this.state.paused) this.dust?.update(dt);
  }

  dispose(): void {
    this.eventBus.clear();
    this.dust?.dispose();
    this.root?.traverse((object) => {
      if (
        object instanceof THREE.Mesh ||
        object instanceof THREE.Points ||
        object instanceof THREE.Line
      ) {
        const { geometry, material } = object as THREE.Mesh;
        geometry.dispose();
        for (const m of Array.isArray(material) ? material : [material]) {
          m.dispose();
        }
      }
    });
    this.root?.removeFromParent();
    this.physics.dispose();
  }

  // ----------------------------------------------------------- internals

  private get def(): AmmoDef {
    return this.ammo[this.selected];
  }

  private onRelease(): void {
    if (this.def.chained !== true) return;
    this.chain = new ChainBall(
      this.physics,
      this.trebuchet.projectileBody,
      this.def,
      this.root,
    );
  }

  private liveProjectiles(): LiveProjectile[] {
    if (this.trebuchet.state !== 'released') return [];
    const def = this.def;
    const bodies = [this.trebuchet.projectileBody];
    if (this.chain !== null) bodies.push(this.chain.body);
    return bodies.map((body) => ({
      bodyHandle: body.handle,
      velocity: body.linvel(),
      mass: bodyMass(def),
      damageMult: def.damageMultiplier,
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

  private buildTerrain(groundColor: number): void {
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
    if (this.root !== null) {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(GROUND_HALF_SIZE * 2, GROUND_HALF_SIZE * 2),
        new THREE.MeshStandardMaterial({ color: groundColor }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.001;
      mesh.receiveShadow = true;
      this.root.add(mesh);
    }

    // Terrain pieces are fixed boxes until stage 5 brings models.
    this.level.environment.terrain.forEach(({ position, scale }, i) => {
      const body = this.physics.createRigidBody(
        RAPIER.RigidBodyDesc.fixed().setTranslation(
          position.x,
          position.y,
          position.z,
        ),
        { entityId: TERRAIN_ENTITY_BASE + i },
      );
      this.physics.createCollider(
        RAPIER.ColliderDesc.cuboid(scale.x / 2, scale.y / 2, scale.z / 2)
          .setFriction(0.9)
          .setCollisionGroups(INTERACTION_GROUPS.STATIC),
        body,
      );
      if (this.root === null) return;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(scale.x, scale.y, scale.z),
        new THREE.MeshStandardMaterial({ color: groundColor }),
      );
      mesh.position.set(position.x, position.y, position.z);
      mesh.receiveShadow = true;
      this.root.add(mesh);
    });
  }
}
