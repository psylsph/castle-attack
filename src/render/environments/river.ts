/**
 * The river between the siege camp and the castle: its course, and its water.
 *
 * Scenery only. The physics ground stays flat, so a shot that lands here is
 * drawn sinking (`TrebuchetView`) with a splash (`Effects`).
 */
import * as THREE from 'three';

/** Half the width of the water (m). */
export const RIVER_HALF_WIDTH = 6;
const BANK = 2.5;
const BED_DEPTH = 1.7;
const WATER_LEVEL = -0.4;
const COURSE = { front: 320, back: -540, step: 4 };

/** Downrange position of the middle of the river at depth `z`. */
export function riverX(z: number): number {
  const far = THREE.MathUtils.smoothstep(-z, 30, 200);
  return 27 + 8 * Math.sin(z / 24) + far * 45 * Math.sin(z / 95);
}

/** Metres from the middle of the river. */
export function riverDistance(x: number, z: number): number {
  return Math.abs(x - riverX(z));
}

export function inRiver(x: number, z: number): boolean {
  return riverDistance(x, z) < RIVER_HALF_WIDTH;
}

/** How far the ground is cut away for the river bed; zero or negative. */
export function riverBed(x: number, z: number): number {
  const d = riverDistance(x, z);
  if (d >= RIVER_HALF_WIDTH + BANK) return 0;
  const bank = THREE.MathUtils.smoothstep(
    d,
    RIVER_HALF_WIDTH - BANK,
    RIVER_HALF_WIDTH + BANK,
  );
  return -BED_DEPTH * (1 - bank);
}

export interface WaterLook {
  deep: number;
  shallow: number;
  /** Speed of the ripples (m/s); 0 for ice. */
  flow: number;
}

export class River {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly flow: number;

  constructor(look: WaterLook, sky: number) {
    this.flow = look.flow;
    const half = RIVER_HALF_WIDTH + BANK;
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    for (let z = COURSE.front; z >= COURSE.back; z -= COURSE.step) {
      const row = position.length / 3;
      for (const side of [-1, 1]) {
        position.push(riverX(z) + side * half, WATER_LEVEL, z);
        uv.push(side * half, z);
      }
      if (z - COURSE.step >= COURSE.back) {
        index.push(row, row + 1, row + 2, row + 1, row + 3, row + 2);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(position, 3),
    );
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        deep: { value: new THREE.Color(look.deep) },
        shallow: { value: new THREE.Color(look.shallow) },
        sky: { value: new THREE.Color(sky) },
        time: { value: 0 },
      },
      vertexShader: /* glsl */ `
        #include <fog_pars_vertex>
        varying vec2 vWater;
        void main() {
          vWater = uv;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */ `
        #include <fog_pars_fragment>
        uniform vec3 deep;
        uniform vec3 shallow;
        uniform vec3 sky;
        uniform float time;
        varying vec2 vWater;
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
            f.y);
        }
        void main() {
          // Ripples run with the current; two layers keep them from repeating.
          float a = noise(vec2(vWater.x * 0.5, vWater.y * 0.9 - time));
          float b = noise(vec2(vWater.x * 0.9 + 7.0, vWater.y * 1.7 - time * 1.6));
          float edge = smoothstep(3.0, 7.0, abs(vWater.x) + a);
          vec3 color = mix(deep, shallow, edge * 0.8);
          color = mix(color, sky, 0.12 + 0.38 * smoothstep(0.35, 0.8, a * 0.6 + b * 0.4));
          color += 0.35 * smoothstep(0.76, 0.9, a * 0.5 + b * 0.5);
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
      fog: true,
    });
    this.mesh = new THREE.Mesh(geometry, material);
  }

  update(dt: number): void {
    const { time } = this.mesh.material.uniforms;
    if (time !== undefined) time.value += this.flow * dt;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
