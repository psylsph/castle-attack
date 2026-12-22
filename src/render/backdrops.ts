/** Sky and ground colours per level background id. Scenery is stage 5. */
export interface Backdrop {
  sky: number;
  ground: number;
}

const COUNTRYSIDE: Backdrop = { sky: 0x87ceeb, ground: 0x74a654 };
const BACKDROPS: Record<string, Backdrop> = {
  countryside_day: COUNTRYSIDE,
  desert_day: { sky: 0xf2d9a8, ground: 0xc9a062 },
  snow_day: { sky: 0xcfe3ee, ground: 0xe6edf0 },
  sunset: { sky: 0xf0a070, ground: 0x6f7a45 },
};

export function backdropFor(id: string): Backdrop {
  return BACKDROPS[id] ?? COUNTRYSIDE;
}
