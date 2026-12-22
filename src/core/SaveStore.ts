/**
 * Versioned save data behind a storage interface (stage 4, T4.17–T4.18;
 * decision D9). A backend can replace {@link LocalStorageSaveStore} later.
 */
import { z } from 'zod';
import { ammoIdSchema } from '../data/ammunition';

export const SAVE_VERSION = 1;
const SAVE_KEY = 'siege-by-trebuchet.save';

export const settingsSchema = z.object({
  sound: z.boolean(),
  cameraTracking: z.boolean(),
  trajectoryGuide: z.boolean(),
});
export type Settings = z.infer<typeof settingsSchema>;

export const saveDataSchema = z.object({
  version: z.literal(SAVE_VERSION),
  /** Best star result per level id; a level is complete once it is here. */
  stars: z.record(z.string(), z.number().int().min(1).max(3)),
  ammoPoints: z.number().int().nonnegative(),
  unlockedAmmo: z.array(ammoIdSchema),
  /** Local calendar day (YYYY-MM-DD) of the last daily bonus. */
  lastDailyBonus: z.string().nullable(),
  settings: settingsSchema,
});
export type SaveData = z.infer<typeof saveDataSchema>;

export function newSave(): SaveData {
  return {
    version: SAVE_VERSION,
    stars: {},
    ammoPoints: 0,
    unlockedAmmo: ['stone'],
    lastDailyBonus: null,
    settings: { sound: true, cameraTracking: true, trajectoryGuide: true },
  };
}

/** Upgrades data saved as version `key` to version `key + 1`. */
export type Migrations = Record<
  number,
  (old: Record<string, unknown>) => Record<string, unknown>
>;
const MIGRATIONS: Migrations = {};

/** Bring raw saved data up to the current version; null if unusable. */
export function migrateSave(
  raw: unknown,
  migrations: Migrations = MIGRATIONS,
): SaveData | null {
  if (typeof raw !== 'object' || raw === null) return null;
  let data = raw as Record<string, unknown>;
  while (typeof data.version === 'number' && data.version < SAVE_VERSION) {
    const from = data.version;
    const migrate = migrations[from];
    if (migrate === undefined) return null;
    data = { ...migrate(data), version: from + 1 };
  }
  const result = saveDataSchema.safeParse(data);
  return result.success ? result.data : null;
}

export interface SaveStore {
  load(): SaveData | null;
  save(data: SaveData): void;
}

export class LocalStorageSaveStore implements SaveStore {
  private readonly storage: Storage;

  constructor(storage: Storage = window.localStorage) {
    this.storage = storage;
  }

  load(): SaveData | null {
    const text = this.read();
    if (text === null) return null;
    let data: SaveData | null = null;
    try {
      data = migrateSave(JSON.parse(text));
    } catch {
      // Not JSON: handled as unusable below.
    }
    if (data === null) {
      // Keep the unreadable copy: the next save would overwrite it.
      console.warn('Saved progress could not be read; starting fresh.');
      this.write(`${SAVE_KEY}.unreadable`, text);
    }
    return data;
  }

  save(data: SaveData): void {
    this.write(SAVE_KEY, JSON.stringify(data));
  }

  private read(): string | null {
    try {
      return this.storage.getItem(SAVE_KEY);
    } catch {
      return null; // storage blocked by the browser
    }
  }

  private write(key: string, value: string): void {
    try {
      this.storage.setItem(key, value);
    } catch (error) {
      console.warn('Progress could not be saved.', error);
    }
  }
}
