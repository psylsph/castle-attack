/**
 * Every visual effect in play (stage 5, T5.8; spec §18.1): trail, impact,
 * dust, splinters, fire, plague vapour, explosion and victory confetti.
 * One instance serves the whole visit; `attach` points it at a session.
 */
import * as THREE from 'three';
import type { LevelSession } from '../../game/LevelSession';
import type { Vector3 } from '../../game/types';
import { inRiver } from '../environments/river';
import { Particles } from './Particles';

export interface EffectsOptions {
  /** Most particles alive at once, over both layers. */
  budget: number;
  /** Fewer particles, no flash and no confetti. */
  calm: boolean;
}

const color = (hex: number): THREE.Color => new THREE.Color(hex);
const DUST = [color(0xcbbb9d), color(0xb5a68b), color(0xd8cbb2)];
const SMOKE = [color(0x57504a), color(0x6f665d)];
const FLAME = [color(0xff7a1a), color(0xffb030), color(0xff4a10)];
const VAPOUR = [color(0x8fcf4a), color(0xa9dd60)];
const SPLINTER = [color(0x8a5a30), color(0xa8733f), color(0x6d4422)];
const SPARK = [color(0xffd890), color(0xffb860)];
const GLASS = [color(0xbfe4f2), color(0xe6f6fc)];
const CONFETTI = [0xc92a23, 0xf0b429, 0x3f8f4f, 0x3a72b8, 0xf6ecd2].map(color);
const SPLASH = [color(0xe8f4f8), color(0xb9d8e4)];
const TRAIL = color(0xfff8e8);

const FLASH_TIME = 0.35;
const RING_RADIUS = 7;
/** Spawns per second. */
const TRAIL_RATE = 70;
const FIRE_RATE = 26;
const VAPOUR_RATE = 5;

export class Effects {
  private readonly puffs: Particles;
  private readonly glow: Particles;
  private readonly light = new THREE.PointLight(0xff8a30, 0, 45, 1.6);
  private readonly ring: THREE.Mesh<
    THREE.RingGeometry,
    THREE.MeshBasicMaterial
  >;
  private readonly calm: boolean;
  private session: LevelSession | null = null;
  private unsubscribe: (() => void)[] = [];
  private flashAge = Infinity;
  private trailDue = 0;
  private fireDue = 0;
  private vapourDue = 0;
  private time = 0;

  constructor(parent: THREE.Object3D, options: EffectsOptions) {
    this.calm = options.calm;
    const budget = options.budget * (options.calm ? 0.4 : 1);
    this.puffs = new Particles(parent, Math.round(budget * 0.65), false);
    this.glow = new Particles(parent, Math.round(budget * 0.35), true);
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.82, 1, 40),
      new THREE.MeshBasicMaterial({
        color: 0xfff0cc,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.ring.visible = false;
    // Always present at zero brightness: adding a light recompiles shaders.
    parent.add(this.light, this.ring);
  }

  get activeCount(): number {
    return this.puffs.activeCount + this.glow.activeCount;
  }

  get budget(): number {
    return this.puffs.capacity + this.glow.capacity;
  }

  /** Follow a new session, dropping everything from the last one. */
  attach(session: LevelSession): void {
    for (const off of this.unsubscribe) off();
    this.puffs.clear();
    this.glow.clear();
    this.flashAge = Infinity;
    this.session = session;
    const { eventBus } = session;
    this.unsubscribe = [
      eventBus.on('projectile:impact', ({ position }) => this.impact(position)),
      eventBus.on('projectile:exploded', ({ position }) =>
        this.explode(position),
      ),
      eventBus.on('component:destroyed', ({ position, metadata }) =>
        this.crumble(position, metadata.material),
      ),
      eventBus.on('level:finished', ({ won }) => {
        if (won) this.celebrate();
      }),
    ];
  }

  update(dt: number, scale: number): void {
    this.time += dt;
    this.emitContinuous(dt);
    this.updateFlash(dt);
    this.puffs.update(dt, scale);
    this.glow.update(dt, scale);
  }

  // ------------------------------------------------------------ one-shots

  private splash(at: Vector3): void {
    this.burst(this.puffs, 34, () => ({
      position: jitter({ x: at.x, y: 0, z: at.z }, 0.8),
      velocity: { x: between(-3, 3), y: between(3, 9), z: between(-3, 3) },
      color: pick(SPLASH),
      opacity: 0.8,
      size: between(0.3, 0.7),
      endSize: 0.9,
      life: between(0.6, 1.2),
      gravity: 12,
    }));
  }

  private impact(at: Vector3): void {
    if (at.y < 1 && inRiver(at.x, at.z)) {
      this.splash(at);
      return;
    }
    this.burst(this.puffs, 7, () => ({
      position: jitter(at, 0.3),
      velocity: scatter(2.5, 1.5),
      color: pick(DUST),
      opacity: 0.55,
      size: 0.5,
      endSize: 2,
      life: 0.8,
      drag: 2,
    }));
    this.burst(this.glow, 10, () => ({
      position: at,
      velocity: scatter(9, 4),
      color: pick(SPARK),
      size: 0.22,
      endSize: 0.05,
      life: 0.35,
      gravity: 9,
    }));
  }

  private crumble(at: Vector3, material: string): void {
    this.burst(this.puffs, 12, () => ({
      position: jitter(at, 1),
      velocity: scatter(2, 1.2),
      color: pick(DUST),
      opacity: 0.5,
      size: 0.9,
      endSize: 3.2,
      life: between(0.9, 1.7),
      drag: 1.6,
      gravity: -0.3,
    }));
    if (material !== 'wood' && material !== 'glass') return;
    const palette = material === 'wood' ? SPLINTER : GLASS;
    this.burst(this.puffs, 14, () => ({
      position: jitter(at, 0.8),
      velocity: scatter(6, 4),
      color: pick(palette),
      size: between(0.2, 0.45),
      life: between(0.7, 1.3),
      gravity: 12,
      chip: true,
    }));
  }

  private explode(at: Vector3): void {
    this.burst(this.glow, 45, () => ({
      position: jitter(at, 0.8),
      velocity: scatter(9, 3),
      color: pick(FLAME),
      size: between(1.2, 2.4),
      endSize: 0.4,
      life: between(0.3, 0.7),
      drag: 3,
    }));
    this.burst(this.puffs, 24, () => ({
      position: jitter(at, 1.2),
      velocity: scatter(4, 3),
      color: pick(SMOKE),
      opacity: 0.6,
      size: 1.4,
      endSize: 4.5,
      life: between(1.2, 2.4),
      drag: 1.5,
      gravity: -0.8,
    }));
    if (this.calm) return;
    this.flashAge = 0;
    this.light.position.set(at.x, at.y + 1, at.z + 1);
    this.ring.position.set(at.x, at.y, at.z);
  }

  private celebrate(): void {
    if (this.calm || this.session === null) return;
    const xs = this.session.level.castle.components.map((c) => c.position.x);
    const middle = (Math.min(...xs) + Math.max(...xs)) / 2;
    this.burst(this.puffs, 260, () => ({
      position: {
        x: middle + between(-40, 14),
        y: between(12, 30),
        z: between(-6, 16),
      },
      velocity: { x: between(-2, 2), y: between(-1, 4), z: between(-1, 1) },
      color: pick(CONFETTI),
      size: between(0.5, 0.9),
      life: between(3, 6),
      gravity: 2.4,
      drag: 0.9,
      chip: true,
    }));
  }

  // ----------------------------------------------------------- continuous

  private emitContinuous(dt: number): void {
    const { session } = this;
    if (session === null || dt <= 0) return;

    if (session.shotAirborne) this.trail(session, dt);
    else this.trailDue = 0;

    const burning = this.positions(session, session.burning);
    if (burning.length > 0) {
      this.fireDue += dt * FIRE_RATE * Math.min(burning.length, 6);
      for (; this.fireDue >= 1; this.fireDue -= 1) this.flame(pick(burning));
    }
    if (this.flashAge >= FLASH_TIME) {
      const first = burning[0];
      this.light.intensity =
        first === undefined ? 0 : 60 + 25 * Math.sin(this.time * 23);
      if (first !== undefined) {
        this.light.position.set(first.x, first.y + 1.5, first.z + 1.5);
      }
    }

    const sick = this.positions(session, session.weakened);
    if (sick.length > 0) {
      this.vapourDue += dt * VAPOUR_RATE * Math.min(sick.length, 6);
      for (; this.vapourDue >= 1; this.vapourDue -= 1) {
        this.puffs.spawn({
          position: jitter(pick(sick), 1.2),
          velocity: { x: 0, y: 0.8, z: 0 },
          color: pick(VAPOUR),
          opacity: 0.35,
          size: 0.7,
          endSize: 2.2,
          life: 1.8,
        });
      }
    }
  }

  private trail(session: LevelSession, dt: number): void {
    const id = session.selectedAmmo;
    const at = session.trebuchet.getProjectilePosition();
    const v = session.trebuchet.projectileBody.linvel();
    this.trailDue += dt * TRAIL_RATE;
    const due = Math.floor(this.trailDue);
    this.trailDue -= due;
    for (let i = 0; i < due; i += 1) {
      // Spread over the distance covered this frame, so the trail is even.
      const back = (dt * i) / due;
      const position = {
        x: at.x - v.x * back,
        y: at.y - v.y * back,
        z: at.z - v.z * back,
      };
      if (id === 'fire_pot' || id === 'wildfire_pot') this.flame(position);
      this.puffs.spawn({
        position,
        color: id === 'plague_barrel' ? pick(VAPOUR) : TRAIL,
        opacity: 0.75,
        size: 0.7,
        endSize: 0.2,
        life: 0.9,
      });
    }
  }

  private flame(at: Vector3): void {
    this.glow.spawn({
      position: jitter(at, 0.9),
      velocity: { x: between(-0.4, 0.4), y: between(1.2, 2.6), z: 0 },
      color: pick(FLAME),
      opacity: 0.8,
      size: between(0.7, 1.2),
      endSize: 0.15,
      life: between(0.4, 0.8),
    });
    if (Math.random() < 0.2) {
      this.puffs.spawn({
        position: { x: at.x, y: at.y + 1, z: at.z },
        velocity: { x: 0.4, y: 1.8, z: 0 },
        color: pick(SMOKE),
        opacity: 0.35,
        size: 0.6,
        endSize: 2.2,
        life: 1.8,
      });
    }
  }

  private updateFlash(dt: number): void {
    if (this.flashAge >= FLASH_TIME) {
      this.ring.visible = false;
      return;
    }
    this.flashAge += dt;
    const t = Math.min(this.flashAge / FLASH_TIME, 1);
    this.light.intensity = 900 * (1 - t);
    this.ring.visible = t < 1;
    this.ring.scale.setScalar(0.5 + RING_RADIUS * Math.sqrt(t));
    this.ring.material.opacity = 0.7 * (1 - t);
  }

  private positions(session: LevelSession, ids: readonly string[]): Vector3[] {
    const found: Vector3[] = [];
    for (const id of ids) {
      const c = session.castle.getComponent(id);
      if (c !== undefined && !c.destroyed) found.push(c.body.translation());
    }
    return found;
  }

  private burst(
    layer: Particles,
    count: number,
    make: () => Parameters<Particles['spawn']>[0],
  ): void {
    // Scaled to the budget: a phone gets the same effect, thinner.
    const n = Math.ceil(count * Math.min(1, this.budget / 1000));
    for (let i = 0; i < n; i += 1) layer.spawn(make());
  }
}

function between(low: number, high: number): number {
  return low + Math.random() * (high - low);
}

function pick<T>(from: readonly T[]): T {
  return from[Math.floor(Math.random() * from.length)] as T;
}

function jitter(at: Vector3, size: number): Vector3 {
  const half = size / 2;
  return {
    x: at.x + between(-half, half),
    y: at.y + between(-half, half),
    z: at.z + between(-half, half),
  };
}

function scatter(speed: number, lift: number): Vector3 {
  return {
    x: between(-speed, speed),
    y: between(-speed * 0.4, speed) + lift,
    z: between(-speed, speed),
  };
}
