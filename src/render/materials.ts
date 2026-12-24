/**
 * Shared material library (stage 5, T5.1, T5.7).
 *
 * The GLBs carry only material *names*; this maps each name to one shared
 * material, so every model made of stone uses the same texture. Castle
 * materials also have `damaged` and `critical` variants with painted cracks.
 * Textures come from blender/scripts/textures.py; one tile is one metre.
 */
import * as THREE from 'three';
import type { HealthState } from '../game/types';

export type WearState = Exclude<HealthState, 'destroyed'>;
export const WEAR_STATES: readonly WearState[] = [
  'healthy',
  'damaged',
  'critical',
];

interface MaterialSpec {
  /** Texture base name in assets/textures. */
  texture?: string;
  /** Has `_damaged` and `_critical` textures. */
  wears?: boolean;
  color?: number;
  roughness?: number;
  metalness?: number;
  emissive?: number;
  opacity?: number;
  flat?: boolean;
}

const SPECS: Record<string, MaterialSpec> = {
  stone: { texture: 'stone', wears: true },
  reinforced_stone: { texture: 'reinforced_stone', wears: true },
  wood: { texture: 'wood', wears: true },
  iron: { texture: 'iron', wears: true, roughness: 0.55, metalness: 0.35 },
  glass: { texture: 'glass', wears: true, roughness: 0.2, opacity: 0.8 },
  timber: { texture: 'timber' },
  rooftile: { texture: 'rooftile', roughness: 0.8 },
  rock: { texture: 'rock' },
  rope: { color: 0xb08a4e },
  cloth: { color: 0xb3201c, roughness: 0.8 },
  gold: { color: 0xe0a83a, roughness: 0.45, metalness: 0.3 },
  bark: { color: 0x6b4a30 },
  foliage: { color: 0x5b8c3a, flat: true },
  plaster: { color: 0xe6d6b4 },
  redpaint: { color: 0xb8322a, roughness: 0.7 },
  ember: { color: 0xff8a2a, emissive: 0xff5a10 },
  plague: { color: 0x8fd048, emissive: 0x4c9a18 },
  mountain: { color: 0x7488a0, flat: true },
  snow: { color: 0xf4f8fc },
};

/** Every texture file the library needs, without the extension. */
export function textureNames(normals: boolean): string[] {
  const names = ['ground'];
  for (const { texture, wears } of Object.values(SPECS)) {
    if (texture === undefined) continue;
    names.push(texture);
    if (wears === true) names.push(`${texture}_damaged`, `${texture}_critical`);
    if (normals) names.push(`${texture}_n`);
  }
  return names;
}

export class MaterialLibrary {
  readonly ground: THREE.Texture | null;
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>();

  constructor(textures: ReadonlyMap<string, THREE.Texture>) {
    for (const [name, texture] of textures) {
      texture.colorSpace = name.endsWith('_n')
        ? THREE.NoColorSpace
        : THREE.SRGBColorSpace;
    }
    this.ground = textures.get('ground') ?? null;
    for (const [name, spec] of Object.entries(SPECS)) {
      for (const state of WEAR_STATES) {
        if (state !== 'healthy' && spec.wears !== true) continue;
        const suffix = state === 'healthy' ? '' : `_${state}`;
        const { texture, opacity } = spec;
        const material = new THREE.MeshStandardMaterial({
          name: name + suffix,
          color: spec.color ?? 0xffffff,
          roughness: spec.roughness ?? 0.92,
          metalness: spec.metalness ?? 0,
          emissive: spec.emissive ?? 0x000000,
          flatShading: spec.flat ?? false,
          ...(opacity === undefined ? {} : { opacity, transparent: true }),
        });
        if (texture !== undefined) {
          material.map = textures.get(texture + suffix) ?? null;
          material.normalMap = textures.get(`${texture}_n`) ?? null;
        }
        this.materials.set(name + suffix, material);
      }
    }
  }

  /** The material for `name`; unworn if it has no variant for `state`. */
  get(name: string, state: WearState = 'healthy'): THREE.MeshStandardMaterial {
    const material =
      (state === 'healthy'
        ? undefined
        : this.materials.get(`${name}_${state}`)) ?? this.materials.get(name);
    if (material === undefined) throw new Error(`Unknown material "${name}"`);
    return material;
  }

  /** `name` tinted with a colour; made once and kept, like the rest. */
  tinted(name: string, tint: string): THREE.MeshStandardMaterial {
    const key = `${name} ${tint}`;
    let material = this.materials.get(key);
    if (material === undefined) {
      material = this.get(name).clone();
      material.color.multiply(new THREE.Color(tint));
      this.materials.set(key, material);
    }
    return material;
  }

  /** Every texture in use, for uploading ahead of time. */
  get textures(): THREE.Texture[] {
    return [...this.materials.values()].flatMap(({ map, normalMap }) =>
      [map, normalMap].filter((texture) => texture !== null),
    );
  }

  has(name: string): boolean {
    return this.materials.has(name);
  }
}
