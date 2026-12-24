/** Stage 4 unit tests — economy, unlocks and saves (T4.25). */
import { describe, expect, it, vi } from 'vitest';
import {
  LocalStorageSaveStore,
  migrateSave,
  newSave,
} from '../../src/core/SaveStore';
import { loadAmmunition } from '../../src/data/ammunition';
import { LevelLoader } from '../../src/game/LevelLoader';
import {
  canUseAmmo,
  claimDailyBonus,
  completeLevel,
  grantEarnedAmmo,
  isLevelUnlocked,
  localDay,
  reachedLevel,
  spendAmmo,
  totalStars,
} from '../../src/game/Progression';

const ammo = loadAmmunition();
const ids = Array.from({ length: 25 }, (_, i) => `l${i + 1}`);

describe('progression', () => {
  it('rewards wins, keeps the best stars and ignores losses', () => {
    const lost = completeLevel(newSave(), 'l1', 0, ids, ammo);
    expect(lost.save).toEqual(newSave());
    const three = completeLevel(newSave(), 'l1', 3, ids, ammo);
    expect(three.pointsEarned).toBe(10);
    const one = completeLevel(three.save, 'l1', 1, ids, ammo);
    expect(one.save.stars.l1).toBe(3);
    expect(one.save.ammoPoints).toBe(15);
    expect(totalStars(one.save)).toBe(3);
    expect(isLevelUnlocked(one.save, 3)).toBe(true);
    expect(isLevelUnlocked(one.save, 4)).toBe(false);
  });

  it('unlocks ammo and features on reaching their level', () => {
    const at3 = completeLevel(newSave(), 'l3', 1, ids, ammo);
    expect(reachedLevel(at3.save, ids)).toBe(4);
    expect(at3.newAmmo).toEqual(['spiked_ball']);
    const at4 = completeLevel(at3.save, 'l4', 1, ids, ammo);
    expect(at4.newAmmo).toEqual(['fire_pot']);
    expect(at4.newFeatures).toEqual(['counterweight']);
    expect(completeLevel(at4.save, 'l4', 1, ids, ammo).newAmmo).toEqual([]);
  });

  it('unlocks every ammo type within the bundled levels', () => {
    const { ids: bundled } = LevelLoader.bundled();
    const last = bundled.at(-2) ?? '';
    const { save } = completeLevel(newSave(), last, 1, bundled, ammo);
    expect([...save.unlockedAmmo].sort()).toEqual(Object.keys(ammo).sort());
  });

  it('gives an old save the ammo it has earned', () => {
    const old = { ...newSave(), stars: { l2: 1 } };
    const granted = grantEarnedAmmo(old, ids, ammo);
    expect(granted.unlockedAmmo).toEqual(['stone', 'spiked_ball']);
    expect(grantEarnedAmmo(granted, ids, ammo)).toBe(granted);
  });

  it('carries a v0.1.0 save into the twenty-level campaign (T8.5)', () => {
    const { ids: bundled } = LevelLoader.bundled();
    const old = {
      version: 1,
      stars: Object.fromEntries(bundled.slice(0, 10).map((id) => [id, 2])),
      ammoPoints: 31,
      unlockedAmmo: [
        'stone',
        'spiked_ball',
        'fire_pot',
        'chain_shot',
        'plague_barrel',
        'explosive_barrel',
      ],
      lastDailyBonus: '2026-12-23',
      settings: newSave().settings,
    };
    const storage = memoryStorage();
    storage.setItem('siege-by-trebuchet.save', JSON.stringify(old));
    const loaded = new LocalStorageSaveStore(storage).load();
    expect(loaded).toEqual(old);
    const save = grantEarnedAmmo(loaded ?? newSave(), bundled, ammo);
    expect(save).toEqual({
      ...old,
      unlockedAmmo: [...old.unlockedAmmo, 'boulder'],
    });
    expect(canUseAmmo(save, ammo, 'boulder')).toBe(true);
    expect(canUseAmmo(save, ammo, 'quake_shot')).toBe(false);
  });

  it('charges for ammo and refuses locked or unaffordable shots', () => {
    const save = { ...newSave(), ammoPoints: 3 };
    expect(canUseAmmo(save, ammo, 'stone')).toBe(true);
    expect(() => spendAmmo(save, ammo, 'fire_pot')).toThrow(); // locked
    save.unlockedAmmo = ['stone', 'fire_pot'];
    const after = spendAmmo(save, ammo, 'fire_pot');
    expect(after.ammoPoints).toBe(1);
    expect(canUseAmmo(after, ammo, 'fire_pot')).toBe(false);
    expect(spendAmmo(after, ammo, 'stone').ammoPoints).toBe(1);
  });

  it('gives the daily bonus once per day', () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    const first = claimDailyBonus(newSave(), '2026-01-05');
    expect(first.ammoPoints).toBe(5);
    expect(claimDailyBonus(first, '2026-01-05')).toBe(first);
    expect(claimDailyBonus(first, '2026-01-06').ammoPoints).toBe(10);
  });
});

/** Minimal in-memory Storage. */
function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  };
}

describe('saves', () => {
  it('round-trips', () => {
    const store = new LocalStorageSaveStore(memoryStorage());
    expect(store.load()).toBeNull();
    const save = { ...newSave(), ammoPoints: 12, stars: { l1: 2 } };
    store.save(save);
    expect(store.load()).toEqual(save);
  });

  it('migrates old versions and refuses ones it cannot read', () => {
    const old: Record<string, unknown> = {
      ...newSave(),
      version: 0,
      points: 9,
    };
    delete old.ammoPoints;
    const migrated = migrateSave(old, {
      0: ({ points, ...data }) => ({ ...data, ammoPoints: points }),
    });
    expect(migrated).toEqual({ ...newSave(), ammoPoints: 9 });
    expect(migrateSave(old)).toBeNull(); // no migration registered
    expect(migrateSave({ ...newSave(), version: 99 })).toBeNull();
    expect(migrateSave('nonsense')).toBeNull();
  });

  it('keeps a copy of a save it cannot read', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const storage = memoryStorage();
    storage.setItem('siege-by-trebuchet.save', '{broken');
    expect(new LocalStorageSaveStore(storage).load()).toBeNull();
    expect(storage.getItem('siege-by-trebuchet.save.unreadable')).toBe(
      '{broken',
    );
    warn.mockRestore();
  });

  it('survives a storage the browser blocks', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const blocked: Storage = {
      get length() {
        return 0;
      },
      clear: () => undefined,
      getItem: () => {
        throw new Error('blocked');
      },
      key: () => null,
      removeItem: () => undefined,
      setItem: () => {
        throw new Error('blocked');
      },
    };
    const store = new LocalStorageSaveStore(blocked);
    expect(store.load()).toBeNull(); // blocked reads look like "no save"
    expect(() => store.save(newSave())).not.toThrow();
    expect(warn).toHaveBeenCalledOnce(); // only the failed write warns
    warn.mockRestore();
  });
});
