/** Draws a castle hill in the colours of the ground around it. */
import * as THREE from 'three';
import { hillRing } from '../game/hill';
import type { TerrainDefinition } from '../game/LevelLoader';
import type { AssetLibrary } from './AssetLibrary';
import { noise2 } from './environments/EnvironmentView';
import type { EnvironmentPreset } from './environments/presets';

const SIDES = 64;
/** Rings on the flat top, then down the slope to just below the ground. */
const TOP_RINGS = [0.02, 0.35, 0.7, 1];
const SLOPE_RINGS = [0.06, 0.2, 0.4, 0.6, 0.8, 1, 1.12];

export class HillView {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;

  constructor(
    hill: TerrainDefinition,
    assets: AssetLibrary,
    preset: EnvironmentPreset,
  ) {
    const rim = hillRing(hill, 0, SIDES);
    const rings = [
      ...TOP_RINGS.map((r) =>
        rim.map(({ x, y, z }) => ({ x: x * r, y, z: z * r })),
      ),
      ...SLOPE_RINGS.map((down) => hillRing(hill, down, SIDES)),
    ];
    const base = new THREE.Color(preset.ground.base);
    const patch = new THREE.Color(preset.ground.patch);
    const mixed = new THREE.Color();
    const position: number[] = [];
    const uv: number[] = [];
    const color: number[] = [];
    const index: number[] = [];
    rings.forEach((ring, r) => {
      ring.forEach((p, i) => {
        const x = p.x + hill.position.x;
        const z = p.z + hill.position.z;
        position.push(x, p.y + hill.position.y, z);
        uv.push(x / 5, (z + p.y) / 5);
        mixed.lerpColors(base, patch, noise2(x / 13, z / 13));
        color.push(mixed.r, mixed.g, mixed.b);
        if (r === 0) return;
        const next = (i + 1) % SIDES;
        const [a, b] = [(r - 1) * SIDES + i, (r - 1) * SIDES + next];
        const [c, d] = [r * SIDES + i, r * SIDES + next];
        index.push(a, b, c, b, d, c);
      });
    });
    for (let i = 1; i < SIDES - 1; i += 1) index.push(0, i + 1, i);
    const geometry = new THREE.BufferGeometry();
    const set = (name: string, data: number[], size: number): void => {
      geometry.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
    };
    set('position', position, 3);
    set('uv', uv, 2);
    set('color', color, 3);
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    this.mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        map: assets.materials.ground,
        vertexColors: true,
        roughness: 1,
      }),
    );
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
