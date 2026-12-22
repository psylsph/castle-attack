/**
 * Writes the block-by-block castle data for the bundled levels.
 *
 * Usage: node scripts/make-levels.mjs
 * Edit the layouts here rather than the generated JSON.
 */
import { writeFileSync } from 'node:fs';

const HEALTH = {
  wood: 100,
  stone: 300,
  reinforced_stone: 600,
  iron: 1000,
  glass: 50,
};
const ZERO = { x: 0, y: 0, z: 0 };

/** Collects components with sequential ids. */
function castle() {
  const components = [];
  const add = (
    material,
    position,
    { scale = { x: 1, y: 1, z: 1 }, id, isTarget = false } = {},
  ) => {
    components.push({
      id: id ?? `${material}_${components.length}`,
      model: `${material}_block`,
      position,
      rotation: ZERO,
      scale,
      material,
      health: HEALTH[material],
      physics: { bodyType: 'dynamic', collider: 'box' },
      ...(isTarget ? { isTarget } : {}),
    });
  };
  /** Hollow square tower, one block thick, with a beam roof. */
  const tower = (cx, cz, size, courses, timberCourses = []) => {
    const half = (size - 1) / 2;
    for (let y = 0; y < courses; y += 1) {
      for (let gx = 0; gx < size; gx += 1) {
        for (let gz = 0; gz < size; gz += 1) {
          const inside = gx > 0 && gx < size - 1 && gz > 0 && gz < size - 1;
          if (inside) continue;
          add(timberCourses.includes(y) ? 'wood' : 'stone', {
            x: cx + gx - half,
            y: y + 0.5,
            z: cz + gz - half,
          });
        }
      }
    }
    for (let gz = 0; gz < size; gz += 1) {
      add(
        'wood',
        { x: cx, y: courses + 0.2, z: cz + gz - half },
        { scale: { x: size, y: 0.4, z: 1 } },
      );
    }
  };
  return { components, add, tower };
}

function write(level) {
  const path = new URL(`../src/data/levels/${level.id}.json`, import.meta.url);
  writeFileSync(path, `${JSON.stringify(level, null, 2)}\n`);
  console.log(level.id, level.castle.components.length, 'components');
}

const COMMON = {
  version: '1.0.0',
  environment: {
    gravity: { x: 0, y: -9.81, z: 0 },
    wind: ZERO,
    background: 'countryside_day',
    terrain: [],
  },
  trebuchet: {
    position: { x: -10, y: 0, z: 0 },
    model: 'trebuchet_basic',
    defaultCounterweightMass: 200,
    unlockedFeatures: [],
  },
  loseConditions: [{ type: 'ammoDepleted' }],
  availableAmmo: [
    'stone',
    'fire_pot',
    'plague_barrel',
    'spiked_ball',
    'chain_shot',
    'explosive_barrel',
  ],
};

{
  const c = castle();
  c.tower(69, 0, 3, 7, [2]);
  write({
    id: 'level_001',
    name: 'First Strike',
    description: 'Bring down the watchtower.',
    difficulty: 1,
    requiredStars: 0,
    maxAmmo: 5,
    ...COMMON,
    castle: { components: c.components, connections: [] },
    winConditions: [{ type: 'destroyPercentage', threshold: 50 }],
    parScore: 6500,
  });
}

{
  const c = castle();
  // An outer wall shields the foot of the keep; the banner stands on its roof.
  for (let y = 0; y < 3; y += 1) {
    for (let z = -3; z <= 3; z += 1) c.add('stone', { x: 70, y: y + 0.5, z });
  }
  c.tower(77, 0, 4, 7, [3]);
  c.add('wood', { x: 77, y: 7.9, z: 0 }, { id: 'banner', isTarget: true });
  write({
    id: 'level_002',
    name: 'Over the Wall',
    description: 'Clear the outer wall and bring down the banner.',
    difficulty: 1,
    requiredStars: 1,
    maxAmmo: 6,
    ...COMMON,
    castle: { components: c.components, connections: [] },
    winConditions: [
      { type: 'destroyTarget', threshold: 100 },
      { type: 'destroyPercentage', threshold: 25 },
    ],
    parScore: 5500,
  });
}
