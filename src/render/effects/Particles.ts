/**
 * Fixed-size particle pool drawn as one point cloud (stage 5, T5.8–T5.9).
 *
 * The capacity is the budget: when the pool is full the oldest particle is
 * reused, so a big collapse gets thinner smoke rather than a slower frame.
 */
import * as THREE from 'three';

export interface ParticleSpec {
  position: { x: number; y: number; z: number };
  velocity?: { x: number; y: number; z: number };
  color: THREE.Color;
  opacity?: number;
  /** Diameter in metres at birth and death. */
  size: number;
  endSize?: number;
  /** Seconds. */
  life: number;
  /** Downward acceleration (m/s²); negative rises. */
  gravity?: number;
  /** Fraction of speed lost per second. */
  drag?: number;
  /** Tumbling chip (splinters, confetti) rather than a soft puff. */
  chip?: boolean;
}

interface Particle {
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  gravity: number;
  drag: number;
  size: number;
  endSize: number;
  opacity: number;
}

const VERTEX = /* glsl */ `
attribute vec4 aColor;
attribute vec2 aLook; // size in metres, chip angle (0 = soft puff)
uniform float uScale;
varying vec4 vColor;
varying float vAngle;
void main() {
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * view;
  gl_PointSize = aLook.x * uScale / max(-view.z, 0.1);
  vColor = aColor;
  vAngle = aLook.y;
}`;

const FRAGMENT = /* glsl */ `
varying vec4 vColor;
varying float vAngle;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float alpha;
  if (vAngle == 0.0) {
    alpha = smoothstep(1.0, 0.15, length(p));
  } else {
    float c = cos(vAngle), s = sin(vAngle);
    p = mat2(c, -s, s, c) * p;
    alpha = step(abs(p.x), 0.7) * step(abs(p.y), 0.32);
  }
  if (alpha * vColor.a < 0.01) discard;
  gl_FragColor = vec4(vColor.rgb, alpha * vColor.a);
  #include <colorspace_fragment>
}`;

export class Particles {
  private readonly pool: (Particle | null)[];
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly points: THREE.Points;
  private readonly position: THREE.BufferAttribute;
  private readonly color: THREE.BufferAttribute;
  private readonly look: THREE.BufferAttribute;
  private next = 0;
  private live = 0;

  constructor(parent: THREE.Object3D, capacity: number, glowing: boolean) {
    this.pool = new Array<Particle | null>(capacity).fill(null);
    const attribute = (size: number): THREE.BufferAttribute =>
      new THREE.BufferAttribute(
        new Float32Array(capacity * size),
        size,
      ).setUsage(THREE.DynamicDrawUsage);
    this.position = attribute(3);
    this.color = attribute(4);
    this.look = attribute(2);
    this.geometry.setAttribute('position', this.position);
    this.geometry.setAttribute('aColor', this.color);
    this.geometry.setAttribute('aLook', this.look);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { uScale: { value: 500 } },
      transparent: true,
      depthWrite: false,
      blending: glowing ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = glowing ? 2 : 1; // flames show through smoke
    this.points.visible = false;
    parent.add(this.points);
  }

  get activeCount(): number {
    return this.live;
  }

  get capacity(): number {
    return this.pool.length;
  }

  spawn(spec: ParticleSpec): void {
    const i = this.next;
    this.next = (i + 1) % this.pool.length;
    if (this.pool[i] === null) this.live += 1;
    this.pool[i] = {
      age: 0,
      life: spec.life,
      vx: spec.velocity?.x ?? 0,
      vy: spec.velocity?.y ?? 0,
      vz: spec.velocity?.z ?? 0,
      gravity: spec.gravity ?? 0,
      drag: spec.drag ?? 0,
      size: spec.size,
      endSize: spec.endSize ?? spec.size,
      opacity: spec.opacity ?? 1,
    };
    const { x, y, z } = spec.position;
    this.position.setXYZ(i, x, y, z);
    const { r, g, b } = spec.color;
    this.color.setXYZW(i, r, g, b, spec.opacity ?? 1);
    this.look.setXY(i, spec.size, spec.chip === true ? 0.01 + (i % 6) : 0);
  }

  /** `scale` is pixels per metre at one metre from the camera. */
  update(dt: number, scale: number): void {
    this.material.uniforms.uScale = { value: scale };
    if (this.live === 0) {
      this.points.visible = false;
      return;
    }
    this.pool.forEach((p, i) => {
      if (p === null) return;
      p.age += dt;
      if (p.age >= p.life) {
        this.pool[i] = null;
        this.live -= 1;
        this.look.setX(i, 0);
        this.color.setW(i, 0);
        return;
      }
      const keep = Math.max(0, 1 - p.drag * dt);
      p.vx *= keep;
      p.vy = p.vy * keep - p.gravity * dt;
      p.vz *= keep;
      this.position.setXYZ(
        i,
        this.position.getX(i) + p.vx * dt,
        this.position.getY(i) + p.vy * dt,
        this.position.getZ(i) + p.vz * dt,
      );
      const t = p.age / p.life;
      this.look.setX(i, p.size + (p.endSize - p.size) * Math.sqrt(t));
      const angle = this.look.getY(i);
      if (angle !== 0) this.look.setY(i, angle + dt * 7);
      this.color.setW(i, p.opacity * (1 - t * t));
    });
    this.points.visible = true;
    this.position.needsUpdate = true;
    this.color.needsUpdate = true;
    this.look.needsUpdate = true;
  }

  clear(): void {
    this.pool.fill(null);
    this.live = 0;
    for (let i = 0; i < this.pool.length; i += 1) {
      this.look.setX(i, 0);
      this.color.setW(i, 0);
    }
    this.points.visible = false;
  }

  dispose(): void {
    this.points.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
