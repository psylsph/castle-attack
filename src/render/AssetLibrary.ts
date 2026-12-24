/**
 * Models and materials by id (stage 5, T5.1; ROADMAP D10).
 *
 * Geometry and materials are shared by everything on screen and live for the
 * whole visit, so views must never dispose of them.
 */
import * as THREE from 'three';
import catalogJson from '../data/assetCatalog.json';
import { ResourceManager } from '../core/ResourceManager';
import { MaterialLibrary, textureNames } from './materials';

/** One draw call's worth of a model. */
export interface ModelPart {
  geometry: THREE.BufferGeometry;
  /** Name for {@link MaterialLibrary.get}. */
  material: string;
}

const CATALOG: Record<string, { file: string; materials: string[] }> =
  catalogJson;

export class AssetLibrary {
  readonly materials: MaterialLibrary;
  private readonly models: ReadonlyMap<string, readonly ModelPart[]>;

  constructor(
    materials: MaterialLibrary,
    models: ReadonlyMap<string, readonly ModelPart[]>,
  ) {
    this.materials = materials;
    this.models = models;
  }

  /** Load everything. `onProgress` gets the finished fraction, 0–1. */
  static async load(
    options: { normalMaps: boolean; onProgress?: (fraction: number) => void },
    resources = new ResourceManager(),
  ): Promise<AssetLibrary> {
    const files = [...new Set(Object.values(CATALOG).map((m) => m.file))];
    const names = textureNames(options.normalMaps);
    let done = 0;
    const track = async <T>(task: Promise<T>): Promise<T> => {
      const value = await task;
      done += 1;
      options.onProgress?.(done / (files.length + names.length));
      return value;
    };
    const [gltfs, textures] = await Promise.all([
      Promise.all(files.map((file) => track(resources.load(file)))),
      Promise.all(
        names.map(
          async (name) =>
            [
              name,
              await track(resources.loadTexture(`textures/${name}.jpg`)),
            ] as const,
        ),
      ),
    ]);

    const models = new Map<string, ModelPart[]>();
    for (const [id, { file }] of Object.entries(CATALOG)) {
      const root = gltfs[files.indexOf(file)]?.scene.getObjectByName(id);
      if (root === undefined) throw new Error(`${file} has no model "${id}"`);
      const parts: ModelPart[] = [];
      root.traverse((object) => {
        if (!(object instanceof THREE.Mesh)) return;
        const mesh = object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
        parts.push({ geometry: mesh.geometry, material: mesh.material.name });
      });
      models.set(id, parts);
    }
    return new AssetLibrary(new MaterialLibrary(new Map(textures)), models);
  }

  has(id: string): boolean {
    return this.models.has(id);
  }

  parts(id: string): readonly ModelPart[] {
    const parts = this.models.get(id);
    if (parts === undefined) throw new Error(`Unknown model "${id}"`);
    return parts;
  }

  /** A new scene node showing `id`, sharing geometry and materials. */
  instantiate(id: string, tint?: string): THREE.Group {
    const group = new THREE.Group();
    for (const { geometry, material } of this.parts(id)) {
      const mesh = new THREE.Mesh(
        geometry,
        tint === undefined
          ? this.materials.get(material)
          : this.materials.tinted(material, tint),
      );
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }
}
