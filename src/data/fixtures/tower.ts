import type { Level } from '../../game/LevelLoader';
import type { CastleComponent } from '../../game/types';

/**
 * Stage 3 gate tower fixture (T3.13).
 *
 * A script-generated 150-block grey-box tower: a hollow 4×4 stone shell, 12
 * courses tall, with timber courses in the wall and a beam roof. The trebuchet
 * stands at the origin and fires toward +X, so the tower is placed downrange
 * at {@link TOWER_ORIGIN_X}.
 *
 * Shape rationale (plan §4): the wall is one block thick, so every block
 * carries the ones above it. Knocking out a block drops the wall over it, which
 * is what makes the collapse natural. (A solid stepped pile does not work: its
 * outer blocks support nothing, so it only erodes.) Blocks are aligned with no
 * initial penetration, so the tower still settles and sleeps at rest.
 */

/** Downrange offset of the tower axis from the trebuchet (which fires +X):
 *  the default shot (pullback 45, release 0) strikes the lower wall here. */
export const TOWER_ORIGIN_X = 81;

/** Outer footprint edge in blocks; the interior is hollow. */
const FOOTPRINT = 4;
/** Wall height in 1 m courses: 12 courses × 12 perimeter blocks = 144. */
const COURSES = 12;
/** Courses built from timber instead of stone — the wall's weak points. */
const TIMBER_COURSES: ReadonlySet<number> = new Set([3, 7]);
const BEAM_THICKNESS = 0.4;

function block(
  id: string,
  position: CastleComponent['position'],
  scale: CastleComponent['scale'],
  material: 'stone' | 'wood',
): CastleComponent {
  return {
    id,
    model: `${material}_block`,
    position,
    rotation: { x: 0, y: 0, z: 0 },
    scale,
    material,
    health: material === 'stone' ? 300 : 100,
    physics: { bodyType: 'dynamic', collider: 'box' },
    isTarget: false,
  };
}

/**
 * Build the 150-block gate tower: 144 wall blocks, 4 roof beams and 2 stone
 * merlons. Component ids are unique (`stone_n` / `wood_n`).
 */
export function buildTowerFixture(): CastleComponent[] {
  const components: CastleComponent[] = [];
  const add = (
    material: 'stone' | 'wood',
    position: CastleComponent['position'],
    scale: CastleComponent['scale'] = { x: 1, y: 1, z: 1 },
  ): void => {
    const id = `${material}_${components.length}`;
    components.push(block(id, position, scale, material));
  };

  const half = (FOOTPRINT - 1) / 2;
  const edge = FOOTPRINT - 1;
  for (let course = 0; course < COURSES; course += 1) {
    const material = TIMBER_COURSES.has(course) ? 'wood' : 'stone';
    for (let gx = 0; gx < FOOTPRINT; gx += 1) {
      for (let gz = 0; gz < FOOTPRINT; gz += 1) {
        if (gx > 0 && gx < edge && gz > 0 && gz < edge) continue; // hollow
        add(material, {
          x: TOWER_ORIGIN_X + gx - half,
          y: course + 0.5,
          z: gz - half,
        });
      }
    }
  }

  // Roof: beams spanning the shell along X, one per block row.
  for (let gz = 0; gz < FOOTPRINT; gz += 1) {
    add(
      'wood',
      { x: TOWER_ORIGIN_X, y: COURSES + BEAM_THICKNESS / 2, z: gz - half },
      { x: FOOTPRINT, y: BEAM_THICKNESS, z: 1 },
    );
  }
  // Merlons on opposite corners, directly over the wall below.
  for (const side of [-half, half]) {
    add('stone', {
      x: TOWER_ORIGIN_X + side,
      y: COURSES + BEAM_THICKNESS + 0.5,
      z: side,
    });
  }

  return components;
}

/** The gate tower as a level: the `?level=tower` performance sandbox. */
export function buildTowerLevel(): Level {
  return {
    id: 'tower',
    name: 'Performance tower',
    description: '150-block collapse test.',
    version: '1.0.0',
    difficulty: 1,
    requiredStars: 0,
    maxAmmo: 99,
    environment: {
      gravity: { x: 0, y: -9.81, z: 0 },
      wind: { x: 0, y: 0, z: 0 },
      background: 'countryside_day',
      terrain: [],
    },
    trebuchet: {
      position: { x: 0, y: 0, z: 0 },
      model: 'trebuchet_basic',
      defaultCounterweightMass: 200,
      unlockedFeatures: ['counterweight', 'sling'],
    },
    castle: { components: buildTowerFixture(), connections: [] },
    winConditions: [{ type: 'destroyPercentage', threshold: 100 }],
    loseConditions: [{ type: 'ammoDepleted' }],
    availableAmmo: ['stone'],
  };
}
