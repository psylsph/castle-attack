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

/** Corners of the solid hill, around its own position. */
export function hillHull(hill: TerrainDefinition): Float32Array {
  const corners = [...hillRing(hill, 0), ...hillRing(hill, 1)];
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
