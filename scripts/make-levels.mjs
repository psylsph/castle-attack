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
    {
      scale = { x: 1, y: 1, z: 1 },
      id,
      isTarget = false,
      rotation = ZERO,
      model = `${material}_block`,
      collider = 'box',
    } = {},
  ) => {
    components.push({
      id: id ?? `${material}_${components.length}`,
      model,
      position,
      rotation,
      scale,
      material,
      health: HEALTH[material],
      physics: { bodyType: 'dynamic', collider },
      ...(isTarget ? { isTarget } : {}),
    });
  };
  /** Hollow square tower, one block thick, with a beam roof. */
  const tower = (
    cx,
    cz,
    size,
    courses,
    timberCourses = [],
    { base = 0, reinforcedCourses = [] } = {},
  ) => {
    const half = (size - 1) / 2;
    for (let y = 0; y < courses; y += 1) {
      for (let gx = 0; gx < size; gx += 1) {
        for (let gz = 0; gz < size; gz += 1) {
          const inside = gx > 0 && gx < size - 1 && gz > 0 && gz < size - 1;
          if (inside) continue;
          const material = timberCourses.includes(y)
            ? 'wood'
            : reinforcedCourses.includes(y)
              ? 'reinforced_stone'
              : 'stone';
          add(material, {
            x: cx + gx - half,
            y: base + y + 0.5,
            z: cz + gz - half,
          });
        }
      }
    }
    for (let gz = 0; gz < size; gz += 1) {
      add(
        'wood',
        { x: cx, y: base + courses + 0.2, z: cz + gz - half },
        { scale: { x: size, y: 0.4, z: 1 }, model: 'beam' },
      );
    }
  };
  /** Battlement stones along the edge of a flat tower top. */
  const battlements = (cx, cz, size, top) => {
    const half = (size - 1) / 2;
    for (const dx of [-half, half]) {
      for (const dz of [-half, half]) {
        add(
          'stone',
          { x: cx + dx, y: top + 0.35, z: cz + dz },
          { scale: { x: 0.8, y: 0.7, z: 0.8 }, model: 'merlon' },
        );
      }
    }
  };
  /** Solid 2×2 turret under a pointed, tiled roof. */
  const turret = (cx, cz, courses) => {
    for (let y = 0; y < courses; y += 1) {
      for (const dx of [-0.5, 0.5]) {
        for (const dz of [-0.5, 0.5]) {
          add('stone', { x: cx + dx, y: y + 0.5, z: cz + dz });
        }
      }
    }
    add(
      'wood',
      { x: cx, y: courses + 1.1, z: cz },
      { scale: { x: 2.7, y: 2.2, z: 2.7 }, model: 'roof', collider: 'pyramid' },
    );
  };
  /** Wall across the line of fire, `half` blocks to each side of it. */
  const wall = (x, half, courses, material = 'stone') => {
    for (let y = 0; y < courses; y += 1) {
      for (let z = -half; z <= half; z += 1) {
        add(material, { x, y: y + 0.5, z });
      }
    }
  };
  /** Banner on a flat top, turned to show its face to the camera. */
  const banner = (x, top, { id = 'banner', isTarget = true } = {}) =>
    add(
      'wood',
      { x, y: top + 1.2, z: 0 },
      {
        id,
        isTarget,
        model: 'banner',
        rotation: { x: 0, y: Math.PI / 2, z: 0 },
        scale: { x: 1.6, y: 2.4, z: 1.6 },
      },
    );
  return { components, add, tower, battlements, turret, wall, banner };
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
  c.battlements(69, 0, 3, 7.4);
  c.add(
    'wood',
    { x: 69, y: 8.65, z: 0 },
    { scale: { x: 1.4, y: 2.5, z: 1.4 }, model: 'flag' },
  );
  write({
    id: 'level_001',
    name: 'First Strike',
    description: 'Bring down the watchtower.',
    difficulty: 1,
    requiredStars: 0,
    maxAmmo: 6,
    ...COMMON,
    castle: { components: c.components, connections: [] },
    winConditions: [{ type: 'destroyPercentage', threshold: 40 }],
    parScore: 6500,
  });
}

{
  const c = castle();
  // An outer wall shields the foot of the keep; the banner stands on its roof.
  for (let y = 0; y < 3; y += 1) {
    for (let z = -3; z <= 3; z += 1) c.add('stone', { x: 70, y: y + 0.5, z });
  }
  for (const z of [-3, -1, 1, 3]) {
    c.add(
      'stone',
      { x: 70, y: 3.35, z },
      { scale: { x: 0.8, y: 0.7, z: 0.8 }, model: 'merlon' },
    );
  }
  c.turret(70, -4.6, 5);
  c.turret(70, 4.6, 5);
  c.tower(77, 0, 4, 7, [3]);
  c.battlements(77, 0, 4, 7.4);
  c.add(
    'wood',
    { x: 77, y: 8.6, z: 0 },
    {
      id: 'banner',
      isTarget: true,
      model: 'banner',
      // Turned to show its face to the camera.
      rotation: { x: 0, y: Math.PI / 2, z: 0 },
      scale: { x: 1.6, y: 2.4, z: 1.6 },
    },
  );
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
      { type: 'destroyPercentage', threshold: 30 },
    ],
    parScore: 5500,
  });
}

/** Shared settings with another sky and, if given, wind along the range. */
const setting = (background, windX = 0) => ({
  ...COMMON,
  environment: {
    ...COMMON.environment,
    background,
    wind: { x: windX, y: 0, z: 0 },
  },
});
/**
 * Put a finished castle on a hill: lifts every piece and adds the ground under it.
 * `top` is the size of the flat top; the slopes add 1.35 m per metre of height.
 */
const onHill = (level, x, height, top) => {
  for (const c of level.castle.components) c.position.y += height;
  const spread = 2 * height * 1.35;
  return {
    ...level,
    environment: {
      ...level.environment,
      terrain: [
        {
          position: { x, y: 0, z: 0 },
          scale: { x: top.x + spread, y: height, z: top.z + spread },
          material: 'rock',
          collider: 'hill',
        },
      ],
    },
  };
};
const destroy = (threshold) => ({ type: 'destroyPercentage', threshold });
const TARGETS = { type: 'destroyTarget', threshold: 100 };

{
  // One near, one far: each needs its own power.
  const c = castle();
  c.tower(64, 0, 3, 5, [1]);
  c.banner(64, 5.4, { id: 'near_banner' });
  for (let x = 66; x <= 76; x += 1) {
    for (const y of [0.5, 1.5]) c.add('stone', { x, y, z: 0 });
  }
  c.tower(78, 0, 3, 7, [2]);
  c.banner(78, 7.4, { id: 'far_banner' });
  write({
    id: 'level_003',
    name: 'Twin Towers',
    description: 'Two towers, two banners. Bring both down.',
    difficulty: 2,
    requiredStars: 2,
    maxAmmo: 8,
    ...setting('countryside_day'),
    castle: { components: c.components, connections: [] },
    winConditions: [TARGETS],
    parScore: 5600,
  });
}

{
  // Timber storeys carry the stone above them.
  const c = castle();
  c.tower(67, 0, 4, 6, [0, 3]);
  c.battlements(67, 0, 4, 6.4);
  c.tower(75, 0, 3, 4, [0, 1, 2, 3]);
  c.add(
    'wood',
    { x: 75, y: 5.5, z: 0 },
    { scale: { x: 3.4, y: 2.2, z: 3.4 }, model: 'roof', collider: 'pyramid' },
  );
  write(
    onHill(
      {
        id: 'level_004',
        name: 'Mixed Fortifications',
        description:
          'Timber breaks far sooner than stone. Find what holds it up.',
        difficulty: 2,
        requiredStars: 3,
        maxAmmo: 7,
        ...setting('river_valley'),
        castle: { components: c.components, connections: [] },
        winConditions: [destroy(50)],
        parScore: 6000,
      },
      70.5,
      5,
      { x: 17, z: 9 },
    ),
  );
}

{
  // A long timber fort: fire spreads along it, a stone makes one hole.
  const c = castle();
  c.wall(63, 2, 2);
  for (const x of [68, 72, 76]) c.tower(x, 0, 3, 5, [0, 1, 2, 3, 4]);
  for (const x of [68, 76]) {
    c.add(
      'wood',
      { x, y: 6.5, z: 0 },
      { scale: { x: 3.4, y: 2.2, z: 3.4 }, model: 'roof', collider: 'pyramid' },
    );
  }
  c.banner(72, 5.4, { isTarget: false });
  write({
    id: 'level_005',
    name: 'Fire From Above',
    description: 'A fort built of timber. Something hot would help.',
    difficulty: 3,
    requiredStars: 4,
    maxAmmo: 8,
    ...setting('river_valley'),
    castle: { components: c.components, connections: [] },
    winConditions: [destroy(45)],
    parScore: 6000,
  });
}

{
  const c = castle();
  c.wall(58, 2, 2);
  c.tower(64, 0, 4, 8, [2, 5]);
  c.battlements(64, 0, 4, 8.4);
  c.banner(64, 8.4, { isTarget: false });
  write({
    id: 'level_006',
    name: 'Windward Keep',
    description: 'A headwind drags every shot short. Pull harder.',
    difficulty: 3,
    requiredStars: 5,
    maxAmmo: 9,
    ...setting('snow_day', -1.2),
    castle: { components: c.components, connections: [] },
    winConditions: [destroy(40)],
    parScore: 6000,
  });
}

{
  // The wall soaks up shots; the keep behind it stands on timber legs.
  const c = castle();
  c.wall(66, 2, 4, 'reinforced_stone');
  c.tower(73, 0, 3, 7, [0, 1, 2]);
  c.battlements(73, 0, 3, 7.4);
  c.banner(73, 7.4);
  write({
    id: 'level_007',
    name: 'The Reinforced Wall',
    description: 'Do not waste shots on the wall. Drop one over it.',
    difficulty: 3,
    requiredStars: 6,
    maxAmmo: 7,
    ...setting('snow_day'),
    castle: { components: c.components, connections: [] },
    winConditions: [TARGETS, destroy(25)],
    parScore: 6000,
  });
}

{
  // Three small posts, each behind its own shield.
  const c = castle();
  for (const [i, x] of [60, 71, 82].entries()) {
    c.wall(x - 3, 1, 2);
    c.tower(x, 0, 2, 3, [1]);
    c.banner(x, 3.4, { id: `post_${i + 1}` });
  }
  write({
    id: 'level_008',
    name: 'Precision Shot',
    description: 'Three lookout posts, three distances. Hit them all.',
    difficulty: 4,
    requiredStars: 7,
    maxAmmo: 9,
    ...setting('sunset'),
    castle: { components: c.components, connections: [] },
    winConditions: [TARGETS],
    parScore: 5200,
  });
}

{
  const c = castle();
  c.tower(66, 0, 4, 7, [5], { reinforcedCourses: [0, 1, 2] });
  c.battlements(66, 0, 4, 7.4);
  c.banner(66, 7.4, { isTarget: false });
  write(
    onHill(
      {
        id: 'level_009',
        name: 'Plague Works',
        description: 'Reinforced at the foot. Rot the stone, then strike.',
        difficulty: 4,
        requiredStars: 8,
        maxAmmo: 10,
        ...setting('sunset'),
        castle: { components: c.components, connections: [] },
        winConditions: [destroy(42)],
        parScore: 6000,
      },
      66,
      6,
      { x: 11, z: 9 },
    ),
  );
}

{
  const c = castle();
  c.wall(61, 3, 3);
  c.turret(61, -4.6, 5);
  c.turret(61, 4.6, 5);
  c.tower(67, 0, 3, 5, [1]);
  c.battlements(67, 0, 3, 5.4);
  c.tower(76, 0, 4, 8, [3, 6], { reinforcedCourses: [0] });
  c.battlements(76, 0, 4, 8.4);
  c.banner(76, 8.4);
  c.tower(83, 0, 3, 4, [1]);
  c.battlements(83, 0, 3, 4.4);
  write({
    id: 'level_010',
    name: 'The Grand Fortress',
    description:
      'Break the keep in the middle; its timber courses are the weak spots.',
    difficulty: 5,
    requiredStars: 9,
    maxAmmo: 12,
    ...setting('countryside_day'),
    castle: { components: c.components, connections: [] },
    winConditions: [TARGETS, destroy(38)],
    parScore: 5400,
  });
}

// ------------------------------------------------ expansion, levels 11–20

/** The six MVP kinds, plus the new ones unlocked by `level` (stage 8). */
const ammoFor = (level) => [
  ...COMMON.availableAmmo,
  ...[
    ['boulder', 11],
    ['breach_shot', 13],
    ['quake_shot', 15],
    ['wildfire_pot', 17],
  ].flatMap(([id, unlock]) => (level >= unlock ? [id] : [])),
];
/**
 * One mound per building, so that loose pieces roll away down the slopes. Each
 * piece goes up with the mound whose flat top it stands over.
 */
const onMounds = (level, mounds) => {
  for (const c of level.castle.components) {
    const under = mounds.find((m) => Math.abs(c.position.x - m.x) <= m.top / 2);
    if (under === undefined) throw new Error(`${level.id}: ${c.id} is off it`);
    c.position.y += under.height;
  }
  return {
    ...level,
    environment: {
      ...level.environment,
      terrain: mounds.map(({ x, height, top }) => ({
        position: { x, y: 0, z: 0 },
        scale: {
          x: top + 2 * height * 1.35,
          y: height,
          z: top + 2 * height * 1.35,
        },
        material: 'rock',
        collider: 'hill',
      })),
    },
  };
};
/** Peaked roof over a tower of the given size. */
const peak = (c, x, top, size) =>
  c.add(
    'wood',
    { x, y: top + 1.1, z: 0 },
    {
      scale: { x: size + 0.4, y: 2.2, z: size + 0.4 },
      model: 'roof',
      collider: 'pyramid',
    },
  );
/** Everything levels 11–20 have in common. */
const expansion = (number, background, castleData, rest) => ({
  id: `level_${String(number).padStart(3, '0')}`,
  requiredStars: number - 1,
  ...setting(background),
  availableAmmo: ammoFor(number),
  castle: { components: castleData.components, connections: [] },
  ...rest,
});

{
  // A slim beacon tower on a high hill: far off, and it falls down the slope.
  const c = castle();
  c.tower(72, 0, 3, 7, [4], { reinforcedCourses: [0] });
  c.battlements(72, 0, 3, 7.4);
  c.add(
    'wood',
    { x: 72, y: 8.65, z: 0 },
    { scale: { x: 1.4, y: 2.5, z: 1.4 }, model: 'flag' },
  );
  write(
    onMounds(
      expansion(11, 'countryside_day', c, {
        name: 'The Beacon Hills',
        description: 'High and far away. A boulder hits hard but falls short.',
        difficulty: 3,
        maxAmmo: 6,
        winConditions: [destroy(75)],
        parScore: 7600,
      }),
      [{ x: 72, height: 7, top: 5 }],
    ),
  );
}

{
  // Three watchtowers; only the outer two carry banners.
  const c = castle();
  c.tower(60, 0, 3, 5, [1]);
  c.banner(60, 5.4, { id: 'near_watch' });
  c.tower(69, 0, 3, 4, [0, 1, 2, 3]);
  peak(c, 69, 4.4, 3);
  c.tower(78, 0, 3, 6, [2]);
  c.banner(78, 6.4, { id: 'far_watch' });
  write(
    expansion(12, 'snow_day', c, {
      name: 'The Watch Line',
      description: 'Only the outer towers matter. Leave the one between.',
      difficulty: 3,
      maxAmmo: 6,
      winConditions: [TARGETS],
      parScore: 6000,
    }),
  );
}

{
  // The gatehouse: a stone tower on a timber sill, its front all gate.
  const c = castle();
  const gate = [];
  for (let y = 0; y < 5; y += 1) {
    for (const x of [67, 68, 69]) {
      for (let z = -1; z <= 1; z += 1) {
        if (x === 68 && z === 0) continue;
        const at = { x, y: y + 0.5, z };
        if (y < 2 || (y < 4 && x > 67)) c.add('wood', at);
        else if (x > 67) c.add('stone', at);
        else {
          const id = `gate_${gate.length + 1}`;
          gate.push(id);
          c.add('reinforced_stone', at, { id, isTarget: true });
        }
      }
    }
  }
  c.battlements(68, 0, 3, 5);
  for (const x of [75, 82]) {
    c.tower(x, 0, 3, 3, [0, 1, 2]);
    peak(c, x, 3.4, 3);
  }
  write(
    onMounds(
      expansion(13, 'countryside_day', c, {
        name: 'The Iron Gate',
        description: 'Thin the gate, then finish it. Breach shot goes through.',
        difficulty: 4,
        maxAmmo: 6,
        winConditions: [
          { type: 'destroySpecific', threshold: 30, targetIds: gate },
        ],
        parScore: 6400,
      }),
      [
        { x: 68, height: 2, top: 5 },
        { x: 75, height: 2, top: 5 },
        { x: 82, height: 2, top: 5 },
      ],
    ),
  );
}

{
  // Timber barns round one stone storehouse.
  const c = castle();
  c.tower(66, 0, 3, 4, [0, 1, 2, 3]);
  peak(c, 66, 4.4, 3);
  c.tower(73, 0, 3, 6, [0, 1]);
  c.battlements(73, 0, 3, 6.4);
  c.tower(80, 0, 3, 4, [0, 1, 2, 3]);
  peak(c, 80, 4.4, 3);
  write(
    onMounds(
      expansion(14, 'sunset', c, {
        name: 'The Granary',
        description:
          'Dry timber round a stone store. Burn one, break the other.',
        difficulty: 4,
        maxAmmo: 5,
        winConditions: [destroy(70)],
        parScore: 7000,
      }),
      [66, 73, 80].map((x) => ({ x, height: 3, top: 5 })),
    ),
  );
}

{
  // One tall keep, soft at the waist.
  const c = castle();
  c.tower(74, 0, 4, 11, [8], { reinforcedCourses: [0, 1] });
  c.battlements(74, 0, 4, 11.4);
  c.banner(74, 11.4);
  write(
    expansion(15, 'snow_day', c, {
      name: 'The Frozen Bastion',
      description: 'Shake it with a quake shot, then strike while it cracks.',
      difficulty: 4,
      maxAmmo: 6,
      winConditions: [TARGETS, destroy(55)],
      parScore: 7300,
    }),
  );
}

{
  // The near keep is reinforced, the far one timber.
  const c = castle();
  c.tower(68, 0, 3, 7, [0, 1, 2], { reinforcedCourses: [6] });
  c.battlements(68, 0, 3, 7.4);
  c.tower(80, 0, 3, 7, [0, 1, 2, 3, 4]);
  c.battlements(80, 0, 3, 7.4);
  c.banner(80, 7.4, { id: 'keep' });
  write(
    onMounds(
      expansion(16, 'countryside_day', c, {
        name: 'Twin Keeps',
        description: 'One is hard, one is soft. Choose where to spend shots.',
        difficulty: 5,
        maxAmmo: 7,
        winConditions: [TARGETS, destroy(60)],
        parScore: 7000,
      }),
      [68, 80].map((x) => ({ x, height: 4, top: 5 })),
    ),
  );
}

{
  // Two banks with a gap between: timber on the near one, stone on the far.
  const c = castle();
  c.tower(60, 0, 3, 4, [0, 1, 2, 3]);
  peak(c, 60, 4.4, 3);
  c.tower(79, 0, 3, 6, [0, 1]);
  c.battlements(79, 0, 3, 6.4);
  c.banner(79, 6.4, { isTarget: false });
  write(
    onMounds(
      expansion(17, 'river_valley', c, {
        name: 'The River Crossing',
        description: 'Clear the near bank, then reach for the far one.',
        difficulty: 5,
        maxAmmo: 7,
        winConditions: [destroy(85)],
        parScore: 8300,
      }),
      [
        { x: 60, height: 3, top: 5 },
        { x: 79, height: 5, top: 5 },
      ],
    ),
  );
}

{
  // Long low huts, one behind another.
  const c = castle();
  for (const x of [59, 66, 73, 80]) {
    c.tower(x, 0, 3, 3, [0, 1]);
    peak(c, x, 3.4, 3);
  }
  write(
    onMounds(
      expansion(18, 'sunset', c, {
        name: 'The Barracks Lines',
        description: 'Low huts in a row. Every shot has to count.',
        difficulty: 5,
        maxAmmo: 6,
        winConditions: [destroy(55)],
        parScore: 6300,
      }),
      [59, 66, 73, 80].map((x) => ({ x, height: 2, top: 5 })),
    ),
  );
}

{
  // A stone shell round a timber core; the core carries the banner.
  const c = castle();
  c.wall(64, 2, 3, 'reinforced_stone');
  c.tower(71, 0, 5, 7, [], { reinforcedCourses: [0, 1] });
  c.tower(71, 0, 3, 8, [0, 1, 2, 3, 4, 5, 6, 7]);
  c.banner(71, 8.4);
  write(
    expansion(19, 'snow_day', c, {
      name: 'The Black Keep',
      description:
        'All stone outside, all timber within. Break through or go over.',
      difficulty: 5,
      maxAmmo: 7,
      winConditions: [TARGETS, destroy(45)],
      parScore: 6600,
    }),
  );
}

{
  const c = castle();
  c.tower(60, 0, 3, 4, [0, 1]);
  c.battlements(60, 0, 3, 4.4);
  c.tower(68, 0, 3, 6, [0, 1, 2]);
  peak(c, 68, 6.4, 3);
  c.tower(76, 0, 4, 8, [0, 1, 4], { reinforcedCourses: [6] });
  c.battlements(76, 0, 4, 8.4);
  c.banner(76, 8.4);
  c.tower(84, 0, 3, 6, [0, 1, 2]);
  peak(c, 84, 6.4, 3);
  write(
    onMounds(
      expansion(20, 'countryside_day', c, {
        name: 'The Imperial Citadel',
        description: 'Gate, towers and keep. Bring everything you have.',
        difficulty: 5,
        maxAmmo: 12,
        winConditions: [TARGETS, destroy(60)],
        parScore: 6600,
      }),
      [
        { x: 60, height: 2, top: 5 },
        { x: 68, height: 3, top: 5 },
        { x: 76, height: 4, top: 6.6 },
        { x: 84, height: 3, top: 5 },
      ],
    ),
  );
}
