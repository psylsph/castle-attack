/**
 * A castle hill: a flat-topped mound, wide enough to build on. The physics and
 * the view both take its shape from here, so blocks rest on what is drawn.
 */
import type { TerrainDefinition } from './LevelLoader';

/** Metres out for every metre down: about 37°. */
const SLOPE = 1.35;
const SIDES = 32;

/** Half-sizes of the flat top. `scale` is the full size at the foot. */
export function hillTop({ scale }: TerrainDefinition): {
  x: number;
  z: number;
} {
  const run = scale.y * SLOPE;
  return { x: scale.x / 2 - run, z: scale.z / 2 - run };
}

/** One level ring of the hill, `down` running from 0 (top) to 1 (foot). */
export function hillRing(
  hill: TerrainDefinition,
  down: number,
  sides = SIDES,
): { x: number; y: number; z: number }[] {
  const top = hillTop(hill);
  const run = hill.scale.y * SLOPE * down;
  return Array.from({ length: sides }, (_, i) => {
    const turn = (i / sides) * Math.PI * 2;
    return {
      x: Math.cos(turn) * (top.x + run),
      y: hill.scale.y * (1 - down),
      z: Math.sin(turn) * (top.z + run),
    };
  });
}

/** How far the solid hill stops short of the flat top (m). */
const PAD_LIP = 0.02;

/**
 * The box a castle stands on: the largest square-on one inside the flat top.
 * Blocks resting straight on the many-sided hull never quite settle, and creep
 * until the castle falls by itself.
 */
export function hillPad(hill: TerrainDefinition): {
  half: { x: number; y: number; z: number };
  y: number;
} {
  const top = hillTop(hill);
  const half = {
    x: top.x * Math.SQRT1_2,
    y: hill.scale.y / 2,
    z: top.z * Math.SQRT1_2,
  };
  return { half, y: half.y };
}

/** Corners of the solid hill, around its own position. */
export function hillHull(hill: TerrainDefinition): Float32Array {
  const corners = [
    ...hillRing(hill, 0).map((p) => ({ ...p, y: p.y - PAD_LIP })),
    ...hillRing(hill, 1),
  ];
  return new Float32Array(corners.flatMap(({ x, y, z }) => [x, y, z]));
}

/** Whether a point on the firing line is inside the hill. */
export function insideHill(
  hill: TerrainDefinition,
  p: { x: number; y: number },
): boolean {
  const { position, scale } = hill;
  const height = p.y - position.y;
  if (height >= scale.y) return false;
  const reach = scale.x / 2 - Math.max(height, 0) * SLOPE;
  return Math.abs(p.x - position.x) < reach;
}
