/**
 * Sky, ground, hills and scenery for one preset (stage 5, T5.4–T5.6).
 *
 * Decoration only: the physics ground is a flat slab, so the drawn ground is
 * flat wherever the game is played and rises only behind it. Placement is
 * seeded, so a level always looks the same.
 */
import * as THREE from 'three';
import type { AssetLibrary } from '../AssetLibrary';
import type { EnvironmentPreset, PropSpec } from './presets';
import {
  River,
  RIVER_HALF_WIDTH,
  riverBed,
  riverDistance,
  riverX,
} from './river';

const FIELD = { left: -45, right: 150, back: -26 };
const GROUND = { width: 1300, back: -560, front: 340 };
const SKY_RADIUS = 800;
/** Nothing may stand between the trebuchet and the castle. */
const LANE_HALF_WIDTH = 9;
/** Hills keep back from the river, which leaves it a valley (m). */
const VALLEY_HALF_WIDTH = 75;
const BRIDGE_Z = -14;
const CLOUD_SPEED = 0.8; // m/s
const CLOUD_SPAN = 900;

/** Smooth 2D value noise in [0, 1]. */
export function noise2(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fade = (t: number): number => t * t * (3 - 2 * t);
  const at = (i: number, j: number): number => {
    const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
    return h - Math.floor(h);
  };
  const u = fade(x - xi);
  const v = fade(y - yi);
  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(at(xi, yi), at(xi + 1, yi), u),
    THREE.MathUtils.lerp(at(xi, yi + 1), at(xi + 1, yi + 1), u),
    v,
  );
}

/** Drawn ground height: zero over the field of play, but for the river. */
export function terrainHeight(x: number, z: number, hills: number): number {
  const beyond = Math.max(FIELD.back - z, 0);
  const side =
    Math.max(FIELD.left - x, x - FIELD.right, 0) *
    THREE.MathUtils.smoothstep(-z, 0, 30);
  const rise = THREE.MathUtils.smoothstep(beyond + side * 0.5, 0, 170);
  const valley = THREE.MathUtils.smoothstep(
    riverDistance(x, z),
    RIVER_HALF_WIDTH,
    VALLEY_HALF_WIDTH,
  );
  const roll = noise2(x / 62 + 40, z / 62) * 0.7 + noise2(x / 23, z / 23) * 0.3;
  return rise * valley * hills * (0.25 + 1.1 * roll) + riverBed(x, z);
}

export class EnvironmentView {
  readonly root = new THREE.Group();
  private readonly sky: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly clouds = new THREE.Group();
  private readonly owned: { dispose(): void }[] = [];
  private readonly river: River;
  private readonly random: () => number;

  constructor(assets: AssetLibrary, preset: EnvironmentPreset) {
    let seed = 20260;
    this.random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    this.sky = this.buildSky(preset);
    this.river = new River(preset.water, preset.sky.horizon);
    this.owned.push(this.river);
    this.root.add(
      this.sky,
      this.buildGround(assets, preset),
      this.river.mesh,
      this.clouds,
    );
    this.addInstances(
      this.root,
      assets,
      'bridge',
      [new THREE.Matrix4().makeTranslation(riverX(BRIDGE_Z), 0, BRIDGE_Z)],
      undefined,
      true,
    );
    for (const prop of preset.props) {
      this.addInstances(
        this.root,
        assets,
        prop.model,
        this.scatter(prop, preset.hills),
        prop.tint,
        true,
      );
    }
    this.buildMountains(assets, preset);
    this.buildClouds(assets, preset);
  }

  update(dt: number, camera: THREE.Camera): void {
    this.river.update(dt);
    this.sky.position.copy(camera.position); // never closer, never clipped
    for (const cloud of this.clouds.children) {
      cloud.position.x += CLOUD_SPEED * dt;
      if (cloud.position.x > CLOUD_SPAN / 2) cloud.position.x -= CLOUD_SPAN;
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const item of this.owned) item.dispose();
  }

  private buildSky(
    preset: EnvironmentPreset,
  ): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
    const material = new THREE.ShaderMaterial({
      uniforms: {
        top: { value: new THREE.Color(preset.sky.top) },
        horizon: { value: new THREE.Color(preset.sky.horizon) },
      },
      vertexShader: /* glsl */ `
        varying float vHeight;
        void main() {
          vHeight = normalize(position).y;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 top;
        uniform vec3 horizon;
        varying float vHeight;
        void main() {
          float t = pow(clamp(vHeight * 2.1, 0.0, 1.0), 0.7);
          gl_FragColor = vec4(mix(horizon, top, t), 1.0);
          #include <colorspace_fragment>
        }`,
      side: THREE.BackSide,
      depthWrite: false,
    });
    const geometry = new THREE.SphereGeometry(SKY_RADIUS, 24, 16);
    this.owned.push(material, geometry);
    const sky = new THREE.Mesh(geometry, material);
    sky.renderOrder = -1;
    sky.frustumCulled = false;
    return sky;
  }

  private buildGround(
    assets: AssetLibrary,
    preset: EnvironmentPreset,
  ): THREE.Mesh {
    const columns = 150;
    const rows = 110;
    const geometry = new THREE.PlaneGeometry(1, 1, columns, rows);
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
    const colors = new Float32Array(position.count * 3);
    const base = new THREE.Color(preset.ground.base);
    const patch = new THREE.Color(preset.ground.patch);
    const path = new THREE.Color(preset.ground.path);
    const mixed = new THREE.Color();
    // Rows and columns bunch up around the field, where the detail matters.
    const spread = (t: number): number =>
      Math.sign(t) * (0.22 * Math.abs(t) + 0.78 * Math.abs(t) ** 3);
    for (let i = 0; i < position.count; i += 1) {
      const across = spread(position.getX(i) * 2);
      const deep = spread(position.getY(i) * -2);
      const x = 45 + across * (GROUND.width / 2);
      const z = deep < 0 ? -deep * GROUND.back : deep * GROUND.front;
      position.setXYZ(i, x, terrainHeight(x, z, preset.hills), z);
      uv.setXY(i, x / 5, z / 5);
      mixed.lerpColors(base, patch, noise2(x / 13, z / 13));
      // Trodden earth along the lane and round the siege camp and castle.
      const lane = Math.abs(z + 1.5 + Math.sin(x / 11) * 1.6);
      const camp = Math.hypot(x + 10, z) - 5;
      const wear = Math.min(lane / 2.6, Math.max(camp, 0) / 3);
      const edge = noise2(x / 3, z / 3) * 0.8;
      if (x > -22 && x < 110) {
        mixed.lerp(path, 0.75 * THREE.MathUtils.clamp(1.3 - wear - edge, 0, 1));
      }
      // Bare earth where the bank meets the water.
      const bank = Math.abs(riverDistance(x, z) - RIVER_HALF_WIDTH) / 2.2;
      mixed.lerp(path, 0.6 * THREE.MathUtils.clamp(1.2 - bank - edge, 0, 1));
      mixed.toArray(colors, i * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({
      map: assets.materials.ground,
      vertexColors: true,
      roughness: 1,
    });
    this.owned.push(geometry, material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    return mesh;
  }

  private scatter(prop: PropSpec, hills: number): THREE.Matrix4[] {
    const matrices: THREE.Matrix4[] = [];
    const { random } = this;
    for (let tries = 0; tries < prop.count * 12; tries += 1) {
      if (matrices.length >= prop.count) break;
      const z = prop.near + random() * (prop.far - prop.near);
      // Wider with distance, following the view.
      const half = 95 + Math.max(0, -z) * 0.9;
      const x = 38 + (random() * 2 - 1) * half;
      if (Math.abs(z) < LANE_HALF_WIDTH) continue;
      if (riverDistance(x, z) < RIVER_HALF_WIDTH + 3) continue;
      if (Math.hypot(x - riverX(BRIDGE_Z), z - BRIDGE_Z) < 13) continue;
      if (prop.clustered === true && noise2(x / 34 + 9, z / 34) < 0.5) continue;
      const [low, high] = prop.scale;
      const size = low + random() * (high - low);
      const turn = prop.model === 'fence' ? 0 : random() * Math.PI * 2;
      matrices.push(
        new THREE.Matrix4().compose(
          new THREE.Vector3(x, terrainHeight(x, z, hills) - 0.05, z),
          new THREE.Quaternion().setFromAxisAngle(
            new THREE.Vector3(0, 1, 0),
            prop.model === 'cottage' ? (turn - Math.PI) * 0.2 : turn,
          ),
          new THREE.Vector3(size, size, size),
        ),
      );
    }
    return matrices;
  }

  private buildMountains(
    assets: AssetLibrary,
    { mountains }: EnvironmentPreset,
  ): void {
    const { random } = this;
    const count = 9;
    const places = Array.from({ length: count }, (_, i) => {
      const width = 190 + random() * 130;
      return new THREE.Matrix4().compose(
        new THREE.Vector3(
          45 + (i - (count - 1) / 2) * 115 + random() * 40,
          0,
          -430 - random() * 90,
        ),
        new THREE.Quaternion().setFromAxisAngle(
          new THREE.Vector3(0, 1, 0),
          random() * 6,
        ),
        new THREE.Vector3(
          width,
          mountains.height * (0.75 + random() * 0.7),
          width,
        ),
      );
    });
    mountains.models.forEach((model, m) => {
      this.addInstances(
        this.root,
        assets,
        model,
        places.filter((_, i) => i % mountains.models.length === m),
        mountains.tint,
        false,
      );
    });
  }

  private buildClouds(
    assets: AssetLibrary,
    { clouds }: EnvironmentPreset,
  ): void {
    const { random } = this;
    const material = new THREE.MeshStandardMaterial({
      color: clouds.tint,
      emissive: clouds.tint,
      emissiveIntensity: 0.45,
      roughness: 1,
      fog: false,
    });
    this.owned.push(material);
    for (let i = 0; i < clouds.count; i += 1) {
      const cloud = new THREE.Group();
      for (const { geometry } of assets.parts('cloud')) {
        cloud.add(new THREE.Mesh(geometry, material));
      }
      cloud.position.set(
        (i / clouds.count - 0.5) * CLOUD_SPAN + random() * 50,
        105 + random() * 110,
        -380 - random() * 160,
      );
      const size = 14 + random() * 16;
      cloud.scale.set(size * 1.3, size * 0.75, size);
      this.clouds.add(cloud);
    }
  }

  private addInstances(
    parent: THREE.Object3D,
    assets: AssetLibrary,
    model: string,
    places: readonly THREE.Matrix4[],
    tint: number | undefined,
    shadows: boolean,
  ): void {
    if (places.length === 0) return;
    const color = new THREE.Color(tint ?? 0xffffff);
    for (const { geometry, material } of assets.parts(model)) {
      const mesh = new THREE.InstancedMesh(
        geometry,
        assets.materials.get(material),
        places.length,
      );
      places.forEach((matrix, i) => {
        mesh.setMatrixAt(i, matrix);
        if (tint !== undefined) mesh.setColorAt(i, color);
      });
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
      this.owned.push(mesh);
      parent.add(mesh);
    }
  }
}
