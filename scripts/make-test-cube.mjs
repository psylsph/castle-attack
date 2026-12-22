#!/usr/bin/env node
/**
 * Generate a minimal, valid cube GLB for the Stage-1 asset pipeline test
 * (phase-1-foundation.md T1.18: "hand-written minimal GLB" is explicitly
 * allowed; the asset track replaces it with Blender exports from Stage 2).
 *
 * Output: public/assets/models/test/cube.glb
 * A 1 m unit cube centred at the origin, per-face flat normals, CCW winding
 * (glTF front faces), one PBR material.
 *
 * Usage: node scripts/make-test-cube.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outputPath = join(root, 'public', 'assets', 'models', 'test', 'cube.glb');

const H = 0.5; // half-extent → 1 m cube

// Six faces, CCW winding viewed from outside (verified normal cross products).
const faces = [
  {
    normal: [0, 0, 1],
    corners: [
      [-H, -H, H],
      [H, -H, H],
      [H, H, H],
      [-H, H, H],
    ],
  },
  {
    normal: [0, 0, -1],
    corners: [
      [H, -H, -H],
      [-H, -H, -H],
      [-H, H, -H],
      [H, H, -H],
    ],
  },
  {
    normal: [1, 0, 0],
    corners: [
      [H, -H, H],
      [H, -H, -H],
      [H, H, -H],
      [H, H, H],
    ],
  },
  {
    normal: [-1, 0, 0],
    corners: [
      [-H, -H, -H],
      [-H, -H, H],
      [-H, H, H],
      [-H, H, -H],
    ],
  },
  {
    normal: [0, 1, 0],
    corners: [
      [-H, H, H],
      [H, H, H],
      [H, H, -H],
      [-H, H, -H],
    ],
  },
  {
    normal: [0, -1, 0],
    corners: [
      [-H, -H, -H],
      [H, -H, -H],
      [H, -H, H],
      [-H, -H, H],
    ],
  },
];

const positions = [];
const normals = [];
const indices = [];
faces.forEach((face, faceIndex) => {
  for (const corner of face.corners) {
    positions.push(...corner);
    normals.push(...face.normal);
  }
  const base = faceIndex * 4;
  indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
});

// --- binary buffer: indices (u16) | positions (f32×3) | normals (f32×3) ---
const indexBytes = Buffer.from(new Uint16Array(indices).buffer);
const positionBytes = Buffer.from(new Float32Array(positions).buffer);
const normalBytes = Buffer.from(new Float32Array(normals).buffer);

const pad4 = (n) => (n + 3) & ~3;
const indexOffset = 0;
const positionOffset = indexOffset + pad4(indexBytes.length);
const normalOffset = positionOffset + pad4(positionBytes.length);
const binLength = normalOffset + pad4(normalBytes.length);

const bin = Buffer.alloc(binLength);
indexBytes.copy(bin, indexOffset);
positionBytes.copy(bin, positionOffset);
normalBytes.copy(bin, normalOffset);

const gltf = {
  asset: {
    version: '2.0',
    generator: 'siege-by-trebuchet stage-1 test-cube generator',
  },
  scene: 0,
  scenes: [{ nodes: [0] }],
  nodes: [{ mesh: 0, name: 'TestCube' }],
  meshes: [
    {
      primitives: [
        { attributes: { POSITION: 1, NORMAL: 2 }, indices: 0, material: 0 },
      ],
    },
  ],
  materials: [
    {
      name: 'TestCube',
      pbrMetallicRoughness: {
        baseColorFactor: [0.79, 0.54, 0.24, 1],
        metallicFactor: 0,
        roughnessFactor: 0.7,
      },
    },
  ],
  accessors: [
    {
      bufferView: 0,
      componentType: 5123, // UNSIGNED_SHORT
      count: indices.length,
      type: 'SCALAR',
    },
    {
      bufferView: 1,
      componentType: 5126, // FLOAT
      count: positions.length / 3,
      type: 'VEC3',
      min: [-H, -H, -H],
      max: [H, H, H],
    },
    {
      bufferView: 2,
      componentType: 5126,
      count: normals.length / 3,
      type: 'VEC3',
    },
  ],
  bufferViews: [
    {
      buffer: 0,
      byteOffset: indexOffset,
      byteLength: indexBytes.length,
      target: 34963, // ELEMENT_ARRAY_BUFFER
    },
    {
      buffer: 0,
      byteOffset: positionOffset,
      byteLength: positionBytes.length,
      target: 34962, // ARRAY_BUFFER
    },
    {
      buffer: 0,
      byteOffset: normalOffset,
      byteLength: normalBytes.length,
      target: 34962,
    },
  ],
  buffers: [{ byteLength: binLength }],
};

// --- assemble the GLB (header + JSON chunk + BIN chunk) ---
const jsonString = JSON.stringify(gltf);
const jsonPadding = (4 - (jsonString.length % 4)) % 4;
const jsonBuffer = Buffer.concat([
  Buffer.from(jsonString, 'utf8'),
  Buffer.alloc(jsonPadding, 0x20), // JSON chunks pad with spaces
]);

const header = Buffer.alloc(12);
header.writeUInt32LE(0x46546c67, 0); // 'glTF'
header.writeUInt32LE(2, 4); // version
const totalLength = 12 + 8 + jsonBuffer.length + 8 + bin.length;
header.writeUInt32LE(totalLength, 8);

const jsonChunk = Buffer.alloc(8);
jsonChunk.writeUInt32LE(jsonBuffer.length, 0);
jsonChunk.writeUInt32LE(0x4e4f534a, 4); // 'JSON'

const binChunk = Buffer.alloc(8);
binChunk.writeUInt32LE(bin.length, 0);
binChunk.writeUInt32LE(0x004e4942, 4); // 'BIN\0'

const glb = Buffer.concat([header, jsonChunk, jsonBuffer, binChunk, bin]);

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, glb);
console.log(`wrote ${outputPath} (${glb.length} bytes)`);
