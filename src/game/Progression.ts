/**
 * Progression and ammo economy (stage 4, T4.12, T4.19; spec §11.7, §17).
 * Pure functions from one {@link SaveData} to the next; saving is the caller's
 * job.
 */
import type { SaveData } from '../core/SaveStore';
import { AMMO_IDS, type AmmoId, type AmmoTable } from '../data/ammunition';
import type { TrebuchetFeature } from './LevelLoader';

export const DAILY_BONUS = 5;
const STAR_REWARD = { 1: 5, 2: 7, 3: 10 } as const;
const FEATURE_UNLOCK_LEVEL: Record<TrebuchetFeature, number> = {
  counterweight: 5,
  sling: 8,
};

export function totalStars(save: SaveData): number {
  return Object.values(save.stars).reduce((sum, n) => sum + n, 0);
}

export function isLevelUnlocked(
  save: SaveData,
  requiredStars: number,
): boolean {
  return totalStars(save) >= requiredStars;
}

/** Level number the player has reached: one past the furthest completed. */
export function reachedLevel(
  save: SaveData,
  levelIds: readonly string[],
): number {
  let furthest = 0;
  levelIds.forEach((id, i) => {
    if (save.stars[id] !== undefined) furthest = i + 1;
  });
  return furthest + 1;
}

export function unlockedFeatures(level: number): TrebuchetFeature[] {
  return (Object.keys(FEATURE_UNLOCK_LEVEL) as TrebuchetFeature[]).filter(
    (feature) => level >= FEATURE_UNLOCK_LEVEL[feature],
  );
}

export function canUseAmmo(
  save: SaveData,
  ammo: AmmoTable,
  id: AmmoId,
): boolean {
  return save.unlockedAmmo.includes(id) && save.ammoPoints >= ammo[id].cost;
}

/** Pay for one shot. Throws if it is locked or unaffordable. */
export function spendAmmo(
  save: SaveData,
  ammo: AmmoTable,
  id: AmmoId,
): SaveData {
  if (!canUseAmmo(save, ammo, id)) throw new Error(`Cannot use ammo "${id}"`);
  return { ...save, ammoPoints: save.ammoPoints - ammo[id].cost };
}

export interface CompletionResult {
  save: SaveData;
  pointsEarned: number;
  newAmmo: AmmoId[];
  newFeatures: TrebuchetFeature[];
}

/** Record a finished level: best stars, reward points and new unlocks. */
export function completeLevel(
  save: SaveData,
  levelId: string,
  stars: 0 | 1 | 2 | 3,
  levelIds: readonly string[],
  ammo: AmmoTable,
): CompletionResult {
  if (stars === 0) {
    return { save, pointsEarned: 0, newAmmo: [], newFeatures: [] };
  }
  const pointsEarned = STAR_REWARD[stars];
  const next: SaveData = {
    ...save,
    stars: {
      ...save.stars,
      [levelId]: Math.max(stars, save.stars[levelId] ?? 0),
    },
    ammoPoints: save.ammoPoints + pointsEarned,
  };
  const reached = reachedLevel(next, levelIds);
  const granted = grantEarnedAmmo(next, levelIds, ammo);
  const newAmmo = granted.unlockedAmmo.filter(
    (id) => !save.unlockedAmmo.includes(id),
  );
  const before = unlockedFeatures(reachedLevel(save, levelIds));
  return {
    save: granted,
    pointsEarned,
    newAmmo,
    newFeatures: unlockedFeatures(reached).filter((f) => !before.includes(f)),
  };
}

/** Add ammo a save has already earned, e.g. after unlock levels changed. */
export function grantEarnedAmmo(
  save: SaveData,
  levelIds: readonly string[],
  ammo: AmmoTable,
): SaveData {
  const reached = reachedLevel(save, levelIds);
  const missing = AMMO_IDS.filter(
    (id) => !save.unlockedAmmo.includes(id) && ammo[id].unlockLevel <= reached,
  );
  if (missing.length === 0) return save;
  return { ...save, unlockedAmmo: [...save.unlockedAmmo, ...missing] };
}

/** Local calendar day as YYYY-MM-DD. */
export function localDay(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Award the daily bonus once per local calendar day. */
export function claimDailyBonus(save: SaveData, today: string): SaveData {
  if (save.lastDailyBonus === today) return save;
  return {
    ...save,
    lastDailyBonus: today,
    ammoPoints: save.ammoPoints + DAILY_BONUS,
  };
}
