/**
 * Stage 3 foundation tests: the material table validates against the schema
 * (T3.1/T3.2) and the health-state thresholds are correct (T3.9 / T3.16).
 */
import { describe, expect, it } from 'vitest';
import {
  MATERIAL_NAMES,
  loadMaterials,
  materialsTableSchema,
} from '../../src/data/materials';
import { healthStateFor } from '../../src/game/types';

describe('materials table (T3.1/T3.2)', () => {
  it('loads and contains exactly the five known materials', () => {
    const table = loadMaterials();
    expect(Object.keys(table).sort()).toEqual([...MATERIAL_NAMES].sort());
  });

  it('matches the spec §9.3 durability figures', () => {
    const table = loadMaterials();
    expect(table.wood.hp).toBe(100);
    expect(table.stone.hp).toBe(300);
    expect(table.reinforced_stone.hp).toBe(600);
    expect(table.iron.hp).toBe(1000);
    expect(table.glass.hp).toBe(50);
    expect(table.wood.density).toBe(500);
    expect(table.stone.density).toBe(2000);
    expect(table.iron.density).toBe(7000);
  });

  it('rejects a malformed table', () => {
    expect(() =>
      materialsTableSchema.parse({ wood: { density: -1, hp: 0 } }),
    ).toThrow();
    expect(() => materialsTableSchema.parse({})).toThrow();
  });
});

describe('healthStateFor (T3.9 / T3.16)', () => {
  it('maps health fractions to the four states', () => {
    expect(healthStateFor(100, 100)).toBe('healthy'); // 1.0
    expect(healthStateFor(70, 100)).toBe('healthy'); // > ⅔
    expect(healthStateFor(50, 100)).toBe('damaged'); // ⅓ < f ≤ ⅔
    expect(healthStateFor(40, 100)).toBe('damaged');
    expect(healthStateFor(30, 100)).toBe('critical'); // 0 < f ≤ ⅓
    expect(healthStateFor(1, 100)).toBe('critical');
    expect(healthStateFor(0, 100)).toBe('destroyed');
    expect(healthStateFor(-5, 100)).toBe('destroyed');
    expect(healthStateFor(0, 0)).toBe('destroyed');
    expect(healthStateFor(5, 0)).toBe('critical'); // degenerate max
  });

  it('handles boundary fractions', () => {
    expect(healthStateFor(67, 100)).toBe('healthy'); // 0.67 > ⅔
    expect(healthStateFor(66, 100)).toBe('damaged'); // 0.66 ≤ ⅔
    expect(healthStateFor(34, 100)).toBe('damaged'); // 0.34 > ⅓
    expect(healthStateFor(33, 100)).toBe('critical'); // 0.33 ≤ ⅓
  });
});
