/** Stage 4 unit tests — level schema + loader (T4.1–T4.3, T4.25). */
import { describe, expect, it, vi } from 'vitest';
import { loadAmmunition } from '../../src/data/ammunition';
import {
  LevelError,
  LevelLoader,
  parseLevel,
  type Level,
} from '../../src/game/LevelLoader';

const loader = LevelLoader.bundled();

function variant(change: (level: Record<string, unknown>) => void): unknown {
  const raw = structuredClone(loader.load('level_001')) as unknown as Record<
    string,
    unknown
  >;
  change(raw);
  return raw;
}

function problems(raw: unknown, strict = true): readonly string[] {
  try {
    parseLevel('x', raw, strict);
  } catch (error) {
    if (error instanceof LevelError) return error.problems;
    throw error;
  }
  return [];
}

describe('bundled levels', () => {
  it.each(loader.ids)('%s is valid', (id) => {
    expect(loader.load(id).id).toBe(id);
  });

  it('start with one that needs no stars', () => {
    expect(loader.ids[0]).toBe('level_001');
    expect(loader.load('level_001').requiredStars).toBe(0);
  });
});

describe('the campaign', () => {
  const levels = loader.ids.map((id) => loader.load(id));

  it('has two runs of ten levels, neither ever getting easier', () => {
    expect(levels).toHaveLength(20);
    const difficulty = levels.map((l) => l.difficulty);
    // Level 11 steps back from the finale of the first ten (stage 8 plan).
    for (const run of [difficulty.slice(0, 10), difficulty.slice(10)]) {
      expect(run).toEqual([...run].sort());
    }
  });

  it('offers each new ammo from its unlock level, and never before 11', () => {
    const ammo = loadAmmunition();
    levels.forEach((l, i) => {
      for (const id of [
        'boulder',
        'breach_shot',
        'quake_shot',
        'wildfire_pot',
      ] as const) {
        expect(l.availableAmmo.includes(id)).toBe(
          i + 1 >= ammo[id].unlockLevel,
        );
      }
    });
    expect(levels.at(-1)?.availableAmmo).toHaveLength(10);
  });

  it('never outgrows level 10, the measured performance budget', () => {
    const blocks = levels.map((l) => l.castle.components.length);
    expect(Math.max(...blocks)).toBe(blocks[9]);
  });

  it('opens each level after one star on every level before it', () => {
    levels.forEach((l, i) => expect(l.requiredStars).toBeLessThanOrEqual(i));
  });

  it('has a thumbnail for every level', () => {
    const files = Object.keys(
      import.meta.glob('../../public/assets/ui/thumbnails/*.jpg'),
    );
    for (const id of loader.ids) {
      expect(files.some((f) => f.endsWith(`/${id}.jpg`))).toBe(true);
    }
  });
});

describe('level validation', () => {
  it('names the path of a bad field', () => {
    const raw = variant((l) => {
      (l.castle as Level['castle']).components[3]!.position.y =
        'high' as unknown as number;
    });
    expect(problems(raw)[0]).toMatch(/^castle\.components\.3\.position\.y: /);
  });

  it('rejects references to missing components', () => {
    const raw = variant((l) => {
      l.winConditions = [
        { type: 'destroySpecific', threshold: 100, targetIds: ['ghost'] },
      ];
      (l.castle as Level['castle']).connections = [
        { id: 'j', componentA: 'ghost', componentB: 'stone_0', type: 'fixed' },
      ];
    });
    expect(problems(raw).join('\n')).toMatch(/connections\.0\.componentA/);
    expect(problems(raw).join('\n')).toMatch(/winConditions\.0\.targetIds\.0/);
  });

  it('rejects impossible conditions, duplicate ids and unknown ammo', () => {
    expect(
      problems(
        variant((l) => {
          l.winConditions = [{ type: 'destroyTarget', threshold: 100 }];
        }),
      )[0],
    ).toMatch(/isTarget/);
    expect(
      problems(
        variant((l) => {
          l.loseConditions = [{ type: 'timeExpired' }];
        }),
      )[0],
    ).toMatch(/^timeLimit/);
    expect(
      problems(
        variant((l) => {
          const { components } = l.castle as Level['castle'];
          components[1]!.id = components[0]!.id;
        }),
      )[0],
    ).toMatch(/duplicate id/);
    expect(
      problems(
        variant((l) => {
          l.availableAmmo = ['cow'];
        }),
      )[0],
    ).toMatch(/^availableAmmo\.0/);
  });

  it('rejects unknown fields when strict and warns otherwise', () => {
    const raw = variant((l) => {
      (l.environment as Record<string, unknown>).fogg = 1;
    });
    expect(problems(raw)).toEqual(['environment.fogg: unknown field']);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(problems(raw, false)).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('reports a level that does not exist', () => {
    expect(() => loader.load('level_999')).toThrow(/no such level/);
  });
});
