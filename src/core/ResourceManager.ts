import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * GLB/GLTF asset loader with in-flight + completed caching
 * (stage 1, T1.18).
 *
 * `load(id)` resolves to a *shared* `GLTF`. `render/AssetLibrary.ts` maps the
 * model ids of `assetCatalog.json` (ROADMAP D10) onto these files.
 */
export class ResourceManager {
  private readonly loader = new GLTFLoader();
  private readonly inFlight = new Map<string, Promise<GLTF>>();
  private readonly loaded = new Map<string, GLTF>();
  private readonly baseUrl: string;

  // Follows Vite's base so the build works on a subpath (GitHub Pages) as
  // well as at a domain root; `import.meta.env.BASE_URL` is './' in builds.
  constructor(baseUrl = `${import.meta.env.BASE_URL}assets/`) {
    this.baseUrl = baseUrl;
  }

  /** Load (or return the cached) GLTF for `id`, e.g. 'models/test/cube.glb'. */
  load(id: string): Promise<GLTF> {
    const cached = this.loaded.get(id);
    if (cached !== undefined) return Promise.resolve(cached);

    const pending = this.inFlight.get(id);
    if (pending !== undefined) return pending;

    const promise = this.loader.loadAsync(this.baseUrl + id).then(
      (gltf) => {
        this.loaded.set(id, gltf);
        this.inFlight.delete(id);
        return gltf;
      },
      (error: unknown) => {
        // Drop the entry so the failed id can be retried.
        this.inFlight.delete(id);
        throw error;
      },
    );

    this.inFlight.set(id, promise);
    return promise;
  }

  /** Load an image as a tiling texture. The caller owns it. */
  async loadTexture(id: string): Promise<THREE.Texture> {
    const texture = await new THREE.TextureLoader().loadAsync(
      this.baseUrl + id,
    );
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    return texture;
  }

  /** True when `id` has finished loading (cache hit without a promise). */
  isLoaded(id: string): boolean {
    return this.loaded.has(id);
  }

  /** Dispose GPU resources of every loaded GLTF. Call on teardown. */
  dispose(): void {
    for (const gltf of this.loaded.values()) {
      gltf.scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
        const material = mesh.material;
        if (Array.isArray(material)) {
          for (const entry of material) entry.dispose();
        } else {
          material.dispose();
        }
      });
    }
    this.loaded.clear();
    this.inFlight.clear();
  }
}
