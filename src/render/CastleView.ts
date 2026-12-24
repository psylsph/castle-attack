/**
 * Draws the castle and its rubble (stage 5, T5.1, T5.7).
 *
 * Components that share a model and a damage state are one instanced batch, so
 * a 150-block castle costs a handful of draw calls. The batches are refilled
 * from the physics bodies every frame.
 */
import * as THREE from 'three';
import type { BuiltComponent, Castle } from '../game/CastleBuilder';
import type { DebrisChunk } from '../game/DestructionSystem';
import { healthStateFor, type MaterialName } from '../game/types';
import type { AssetLibrary, ModelPart } from './AssetLibrary';
import { WEAR_STATES, type WearState } from './materials';

const MAX_DEBRIS = 120;
/** Rubble models are about 1 m across; colliders are 0.3 m cubes. */
const DEBRIS_SCALE = 0.42;
/** These look alike on every side, so turning them hides the repetition. */
const TURNABLE = new Set(['stone_block', 'reinforced_stone_block']);
const PLAGUE_TINT = new THREE.Color(0.62, 0.95, 0.42);
const BRITTLE_TINT = new THREE.Color(0.86, 0.68, 1.12);

/** Copies of one model in one damage state. */
class Batch {
  private readonly meshes: THREE.InstancedMesh[];
  private count = 0;

  constructor(
    root: THREE.Object3D,
    assets: AssetLibrary,
    parts: readonly ModelPart[],
    capacity: number,
    state: WearState,
  ) {
    this.meshes = parts.map(({ geometry, material }) => {
      const mesh = new THREE.InstancedMesh(
        geometry,
        assets.materials.get(material, state),
        capacity,
      );
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      // Instances move every frame, so a cached bounding sphere would be wrong.
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
      return mesh;
    });
  }

  begin(): void {
    this.count = 0;
  }

  add(matrix: THREE.Matrix4, color: THREE.Color): void {
    for (const mesh of this.meshes) {
      mesh.setMatrixAt(this.count, matrix);
      mesh.setColorAt(this.count, color);
    }
    this.count += 1;
  }

  end(): void {
    for (const mesh of this.meshes) {
      mesh.count = this.count;
      mesh.visible = this.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const mesh of this.meshes) {
      mesh.removeFromParent();
      mesh.dispose(); // instance buffers only; geometry is shared
    }
  }
}

interface ComponentLook {
  component: BuiltComponent;
  batches: Record<WearState, Batch>;
  /** Fixed per-block turn and shade, so a wall does not look stamped. */
  turn: THREE.Matrix4 | null;
  shade: number;
}

export class CastleView {
  private readonly looks: ComponentLook[] = [];
  private readonly rubble = new Map<MaterialName, Batch[]>();
  private readonly all: Batch[] = [];

  private readonly matrix = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();
  private readonly color = new THREE.Color();

  constructor(root: THREE.Object3D, assets: AssetLibrary, castle: Castle) {
    const groups = new Map<string, BuiltComponent[]>();
    for (const component of castle.components.values()) {
      const model = modelFor(assets, component);
      groups.set(model, [...(groups.get(model) ?? []), component]);
    }
    const batch = (
      parts: readonly ModelPart[],
      capacity: number,
      state: WearState,
    ): Batch => {
      const made = new Batch(root, assets, parts, capacity, state);
      this.all.push(made);
      return made;
    };
    for (const [model, components] of groups) {
      const parts = assets.parts(model);
      const [healthy, damaged, critical] = WEAR_STATES.map((state) =>
        batch(parts, components.length, state),
      ) as [Batch, Batch, Batch];
      for (const component of components) {
        const hash = hashId(component.metadata.id);
        this.looks.push({
          component,
          batches: { healthy, damaged, critical },
          turn: TURNABLE.has(model)
            ? new THREE.Matrix4().makeRotationY(((hash % 4) * Math.PI) / 2)
            : null,
          shade: 0.88 + ((hash >> 4) % 16) / 80,
        });
      }
    }
    const used = new Set(
      [...castle.components.values()].map((c) => c.metadata.material),
    );
    for (const material of used) {
      const kind = material === 'wood' ? 'wood' : 'stone';
      this.rubble.set(
        material,
        [0, 1].map((i) =>
          batch(
            assets
              .parts(`chunk_${kind}_${i}`)
              .map(({ geometry }) => ({ geometry, material })),
            MAX_DEBRIS,
            'healthy',
          ),
        ),
      );
    }
  }

  update(
    debris: readonly DebrisChunk[],
    weakened: readonly string[],
    brittle: readonly string[],
  ): void {
    for (const batch of this.all) batch.begin();
    const sick = new Set(weakened);
    const cracked = new Set(brittle);
    for (const { component, batches, turn, shade } of this.looks) {
      if (component.destroyed) continue;
      const { id, hp, maxHp } = component.metadata;
      const state = healthStateFor(hp, maxHp);
      if (state === 'destroyed') continue;
      this.scale.copy(component.scale);
      // Badly damaged pieces sit slightly shrunken, opening up the joints.
      if (state === 'critical') this.scale.multiplyScalar(0.97);
      this.place(component.body);
      if (turn !== null) this.matrix.multiply(turn);
      this.color.setScalar(shade);
      if (sick.has(id)) this.color.multiply(PLAGUE_TINT);
      else if (cracked.has(id)) this.color.multiply(BRITTLE_TINT);
      batches[state].add(this.matrix, this.color);
    }
    for (const chunk of debris) {
      const batches = this.rubble.get(chunk.material);
      const batch = batches?.[chunk.id % 2];
      if (batch === undefined) continue;
      this.scale.setScalar(DEBRIS_SCALE * chunk.fade);
      this.place(chunk.body);
      this.color.setScalar(0.95);
      batch.add(this.matrix, this.color);
    }
    for (const batch of this.all) batch.end();
  }

  dispose(): void {
    for (const batch of this.all) batch.dispose();
  }

  private place(body: BuiltComponent['body']): void {
    this.position.copy(body.translation());
    this.rotation.copy(body.rotation());
    this.matrix.compose(this.position, this.rotation, this.scale);
  }
}

/** Unknown models fall back to a plain block of the right material. */
function modelFor(assets: AssetLibrary, component: BuiltComponent): string {
  if (assets.has(component.model)) return component.model;
  console.warn(`No model "${component.model}"; drawing a plain block.`);
  return `${component.metadata.material}_block`;
}

function hashId(id: string): number {
  let hash = 7;
  for (let i = 0; i < id.length; i += 1) {
    hash = (Math.imul(hash, 31) + id.charCodeAt(i)) >>> 0;
  }
  return (hash ^ (hash >>> 13)) >>> 0;
}
