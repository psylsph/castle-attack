/** Physics assist (stage 5, T5.16; spec §10.4): a power that should hit. */
import { insideHill } from './hill';
import type { LevelSession } from './LevelSession';
import { integrateBallistic } from './TrajectoryPreview';

const COARSE_STEP = 6;
const MAX_POWER = 180;
/** Fraction of the height to hit: low enough to topple the tower. */
const AIM_HEIGHT = 0.5;
/** Blocks this close along the range (m) belong to the same tower. */
const TOWER_REACH = 3;
/** Width of the lane a shot flies down (m). */
const SHOT_WIDTH = 0.75;

/**
 * Pullback (degrees) whose predicted arc strikes the front wall of the tower
 * under a standing target, or otherwise of the tallest part that is left. Keeps the
 * player's other settings. Null when nothing is left standing.
 */
export function suggestPower(session: LevelSession): number | null {
  const blocks = reachableParts(session);
  const parts = session.level.castle.components;
  const floor = Math.min(...parts.map((c) => c.position.y - c.scale.y / 2));
  const aim = aimPoint(blocks, floor);
  if (aim === null) return null;
  const { gravity, wind, terrain } = session.level.environment;
  const hills = terrain.filter((piece) => piece.collider === 'hill');
  const blocked = (p: { x: number; y: number }): boolean =>
    hills.some((hill) => insideHill(hill, p)) ||
    blocks.some(
      (c) =>
        Math.abs(p.x - c.at.x) <= c.half.x &&
        Math.abs(p.y - c.at.y) <= c.half.y,
    );
  const miss = (pullbackDeg: number): number => {
    const { position, velocity } = session.trebuchet.predictFor({
      pullbackDeg,
    });
    const arc = integrateBallistic(
      position,
      velocity,
      gravity.y,
      1 / 60,
      900,
      0,
      wind,
    );
    // Only what comes before the first wall counts: the shot stops there.
    const wall = arc.findIndex(blocked);
    const flown = wall === -1 ? arc : arc.slice(0, wall + 1);
    return Math.min(...flown.map((p) => Math.hypot(p.x - aim.x, p.y - aim.y)));
  };
  const best = (candidates: number[]): number =>
    candidates.reduce((a, b) => (miss(b) < miss(a) ? b : a));
  const range = (from: number, to: number, step: number): number[] => {
    const values: number[] = [];
    for (let v = Math.max(0, from); v <= Math.min(MAX_POWER, to); v += step) {
      values.push(v);
    }
    return values;
  };
  const near = best(range(0, MAX_POWER, COARSE_STEP));
  return best(range(near - COARSE_STEP + 1, near + COARSE_STEP - 1, 1));
}

function aimPoint(
  standing: readonly StandingPart[],
  floor: number,
): { x: number; y: number } | null {
  if (standing.length === 0) return null;
  const tallest = standing.reduce((a, b) => (b.at.y > a.at.y ? b : a));
  const { at } = standing.find((c) => c.target) ?? tallest;
  // Whatever stands on a tower falls with it, so hit the wall underneath.
  const y = floor + (at.y - floor) * AIM_HEIGHT;
  const wall = standing.filter(
    (c) => Math.abs(c.at.x - at.x) <= TOWER_REACH && Math.abs(c.at.y - y) <= 1,
  );
  return { x: Math.min(at.x, ...wall.map((c) => c.at.x)), y };
}

interface StandingPart {
  target: boolean;
  at: { x: number; y: number; z: number };
  half: { x: number; y: number; z: number };
}

/** Parts still standing that a shot can hit: the machine cannot turn sideways. */
function reachableParts(session: LevelSession): StandingPart[] {
  const { ruinedIds } = session.status();
  const sizes = new Map(
    session.level.castle.components.map((c) => [c.id, c.scale]),
  );
  return [...session.castle.components.entries()]
    .filter(([id]) => !ruinedIds.has(id))
    .map(([id, c]) => {
      const { x, y, z } = sizes.get(id) ?? { x: 1, y: 1, z: 1 };
      return {
        target: c.metadata.isTarget,
        at: c.body.translation(),
        half: { x: x / 2, y: y / 2, z: z / 2 },
      };
    })
    .filter((c) => Math.abs(c.at.z) <= c.half.z + SHOT_WIDTH / 2);
}
