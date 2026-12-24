/** Stage 5 — the parts of the render layer that need no WebGL. */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import catalog from '../../src/data/assetCatalog.json';
import { loadAmmunition } from '../../src/data/ammunition';
import { loadMaterials } from '../../src/data/materials';
import { CastleBuilder } from '../../src/game/CastleBuilder';
import { LevelLoader } from '../../src/game/LevelLoader';
import { PhysicsWorld } from '../../src/physics/PhysicsWorld';
import { AssetLibrary, type ModelPart } from '../../src/render/AssetLibrary';
import { CastleView } from '../../src/render/CastleView';
import { Particles } from '../../src/render/effects/Particles';
import { terrainHeight } from '../../src/render/environments/EnvironmentView';
import { inRiver, riverDistance } from '../../src/render/environments/river';
import {
  isEnvironmentId,
  PRESETS,
} from '../../src/render/environments/presets';
import { MaterialLibrary, textureNames } from '../../src/render/materials';

/** The real catalogue with stand-in geometry and textures. */
function fakeAssets(): AssetLibrary {
  const textures = new Map(
    textureNames(false).map((name) => {
      const texture = new THREE.Texture();
      texture.name = name;
      return [name, texture] as const;
    }),
  );
  const models = new Map<string, ModelPart[]>(
    Object.entries(catalog).map(([id, { materials }]) => [
      id,
      materials.map((material) => ({
        geometry: new THREE.BufferGeometry(),
        material,
      })),
    ]),
  );
  return new AssetLibrary(new MaterialLibrary(textures), models);
}

const loader = LevelLoader.bundled();

describe('asset catalogue', () => {
  const assets = fakeAssets();

  it('uses only materials the library knows', () => {
    for (const { materials } of Object.values(catalog)) {
      for (const name of materials) {
        expect(assets.materials.has(name), name).toBe(true);
      }
    }
  });

  it('has a model for everything the levels, ammo and scenery ask for', () => {
    for (const id of loader.ids) {
      const level = loader.load(id);
      expect(isEnvironmentId(level.environment.background)).toBe(true);
      expect(assets.has(`${level.trebuchet.model}_frame`)).toBe(true);
      for (const { model } of level.castle.components) {
        expect(assets.has(model), model).toBe(true);
      }
    }
    for (const [id, { modelOf }] of Object.entries(loadAmmunition())) {
      expect(assets.has(`ammo_${modelOf ?? id}`), id).toBe(true);
    }
    for (const { props, mountains } of Object.values(PRESETS)) {
      for (const model of [...props.map((p) => p.model), ...mountains.models]) {
        expect(assets.has(model), model).toBe(true);
      }
    }
  });
});

describe('CastleView', () => {
  it('moves a component to the cracked batch as it loses health', async () => {
    const physics = await PhysicsWorld.create({});
    const castle = new CastleBuilder(physics, loadMaterials()).build({
      components: ['a', 'b', 'c'].map((id, i) => ({
        id,
        model: 'stone_block',
        position: { x: i * 2, y: 0.5, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
        scale: { x: 1, y: 1, z: 1 },
        material: 'stone',
        health: 300,
        physics: { bodyType: 'dynamic', collider: 'box' },
      })),
      connections: [],
    });
    const root = new THREE.Group();
    const view = new CastleView(root, fakeAssets(), castle);
    /** Instances drawn per texture. */
    const drawn = (): Record<string, number> => {
      view.update([], [], []);
      const counts: Record<string, number> = {};
      for (const mesh of root.children as THREE.InstancedMesh[]) {
        if (!mesh.visible) continue;
        const { map } = mesh.material as THREE.MeshStandardMaterial;
        counts[map?.name ?? ''] = mesh.count;
      }
      return counts;
    };
    const hurt = (id: string, hp: number): void => {
      const c = castle.getComponent(id);
      if (c === undefined) throw new Error(id);
      c.metadata.hp = hp;
    };
    expect(drawn()).toEqual({ stone: 3 });
    hurt('a', 150);
    hurt('b', 50);
    expect(drawn()).toEqual({ stone: 1, stone_damaged: 1, stone_critical: 1 });
    hurt('a', 0);
    castle.destroyComponent('a');
    expect(drawn()).toEqual({ stone: 1, stone_critical: 1 });
    view.dispose();
    expect(root.children).toHaveLength(0);
    physics.dispose();
  });
});

describe('Particles', () => {
  const puff = {
    position: { x: 0, y: 0, z: 0 },
    color: new THREE.Color(1, 1, 1),
    size: 1,
    life: 1,
  };

  it('never exceeds its budget and frees particles after their life', () => {
    const root = new THREE.Group();
    const particles = new Particles(root, 10, false);
    for (let i = 0; i < 25; i += 1) particles.spawn(puff);
    expect(particles.activeCount).toBe(10);
    particles.update(0.5, 100);
    expect(particles.activeCount).toBe(10);
    particles.update(0.6, 100);
    expect(particles.activeCount).toBe(0);
    particles.dispose();
    expect(root.children).toHaveLength(0);
  });
});

describe('environments', () => {
  it('draws flat ground wherever the physics ground is played on', () => {
    for (let x = -45; x <= 150; x += 5) {
      for (let z = -26; z <= 100; z += 5) {
        if (riverDistance(x, z) < 9) continue;
        expect(terrainHeight(x, z, 30)).toBe(0);
      }
    }
    expect(terrainHeight(140, -200, 30)).toBeGreaterThan(5);
  });

  it('runs the river between the trebuchet and every castle', () => {
    expect(inRiver(27, 0)).toBe(true);
    expect(terrainHeight(27, 0, 30)).toBeLessThan(-1);
    for (let z = -10; z <= 10; z += 1) {
      expect(inRiver(0, z)).toBe(false); // the siege camp
      for (const id of loader.ids) {
        for (const c of loader.load(id).castle.components) {
          expect(inRiver(c.position.x, z)).toBe(false);
        }
      }
    }
  });
});
