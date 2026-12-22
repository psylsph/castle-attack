/** The four level settings (stage 5, T5.4; spec §12). */
import type { WaterLook } from './river';

export interface PropSpec {
  model: string;
  count: number;
  /** Depth range; the camera looks from +Z and the siege runs along z = 0. */
  near: number;
  far: number;
  scale: [number, number];
  tint?: number;
  /** Trees gather in woods, leaving clearings. */
  clustered?: boolean;
}

export interface EnvironmentPreset {
  sky: { top: number; horizon: number };
  fog: [near: number, far: number];
  sun: {
    color: number;
    intensity: number;
    /** Degrees above the horizon, and around from +X towards the camera. */
    elevation: number;
    azimuth: number;
  };
  hemisphere: { sky: number; ground: number; intensity: number };
  ground: { base: number; patch: number; path: number };
  water: WaterLook;
  /** Height of the hills behind the field (m). */
  hills: number;
  mountains: { models: string[]; tint: number; height: number };
  clouds: { count: number; tint: number };
  props: PropSpec[];
}

export const PRESETS = {
  countryside_day: {
    sky: { top: 0x2f86dc, horizon: 0xc4e2f3 },
    fog: [170, 900],
    sun: { color: 0xfff0d2, intensity: 3, elevation: 48, azimuth: 40 },
    hemisphere: { sky: 0xcfe6fa, ground: 0x8c8452, intensity: 1.15 },
    ground: { base: 0x86b04a, patch: 0x6a9a3c, path: 0xc2a06a },
    water: { deep: 0x2a6f8c, shallow: 0x7aa27c, flow: 1 },
    hills: 46,
    mountains: {
      models: ['mountain_0', 'mountain_1'],
      tint: 0xffffff,
      height: 95,
    },
    clouds: { count: 10, tint: 0xffffff },
    props: [
      {
        model: 'oak',
        count: 70,
        near: -20,
        far: -170,
        scale: [0.9, 1.7],
        clustered: true,
      },
      {
        model: 'pine',
        count: 90,
        near: -24,
        far: -190,
        scale: [1, 2],
        clustered: true,
      },
      { model: 'bush', count: 46, near: 20, far: -40, scale: [0.6, 1.3] },
      { model: 'rock_0', count: 16, near: 22, far: -40, scale: [0.4, 1.4] },
      { model: 'rock_1', count: 14, near: 22, far: -40, scale: [0.4, 1.6] },
      { model: 'fence', count: 9, near: -14, far: -19, scale: [1, 1.1] },
      { model: 'cottage', count: 4, near: -32, far: -62, scale: [1.1, 1.4] },
    ],
  },
  river_valley: {
    sky: { top: 0x4a93d8, horizon: 0xd4e6ec },
    fog: [190, 900],
    sun: { color: 0xfff2da, intensity: 2.9, elevation: 44, azimuth: 50 },
    hemisphere: { sky: 0xd2e6f6, ground: 0x7c8c4a, intensity: 1.25 },
    ground: { base: 0x78ad45, patch: 0x57933a, path: 0xa98d5c },
    water: { deep: 0x1f5a72, shallow: 0x5f8f6a, flow: 1.1 },
    hills: 78,
    mountains: { models: [], tint: 0xffffff, height: 0 },
    clouds: { count: 14, tint: 0xffffff },
    props: [
      {
        model: 'oak',
        count: 170,
        near: -15,
        far: -230,
        scale: [0.9, 1.9],
        tint: 0xd8f0b0,
        clustered: true,
      },
      {
        model: 'pine',
        count: 90,
        near: -50,
        far: -260,
        scale: [1.1, 2.2],
        clustered: true,
      },
      { model: 'bush', count: 80, near: 22, far: -60, scale: [0.6, 1.5] },
      { model: 'rock_0', count: 20, near: 22, far: -60, scale: [0.4, 1.5] },
      { model: 'fence', count: 8, near: -14, far: -19, scale: [1, 1.1] },
      { model: 'cottage', count: 6, near: -30, far: -80, scale: [1.1, 1.4] },
    ],
  },
  snow_day: {
    sky: { top: 0x5b93c4, horizon: 0xe3edf4 },
    fog: [120, 720],
    sun: { color: 0xf0f4ff, intensity: 2.3, elevation: 34, azimuth: 50 },
    hemisphere: { sky: 0xdbe9f7, ground: 0xaab9c8, intensity: 1.2 },
    ground: { base: 0xe6eef4, patch: 0xd3e0ea, path: 0xb9b3a8 },
    water: { deep: 0x5d8199, shallow: 0xbcd3e0, flow: 0.5 },
    hills: 48,
    mountains: {
      models: ['mountain_0', 'mountain_1'],
      tint: 0xdfeaf5,
      height: 125,
    },
    clouds: { count: 7, tint: 0xeef3f8 },
    props: [
      {
        model: 'pine',
        count: 150,
        near: -20,
        far: -190,
        scale: [0.9, 2.1],
        tint: 0xb8d8e8,
        clustered: true,
      },
      { model: 'rock_0', count: 18, near: 22, far: -50, scale: [0.4, 1.6] },
      { model: 'rock_1', count: 14, near: 22, far: -50, scale: [0.4, 1.6] },
      { model: 'fence', count: 7, near: -14, far: -19, scale: [1, 1.1] },
      { model: 'cottage', count: 3, near: -32, far: -60, scale: [1.1, 1.3] },
    ],
  },
  sunset: {
    sky: { top: 0x4a5a9c, horizon: 0xffb573 },
    fog: [140, 820],
    sun: { color: 0xffb070, intensity: 4.6, elevation: 24, azimuth: 40 },
    hemisphere: { sky: 0xf0c4c8, ground: 0x8f7a58, intensity: 1.9 },
    ground: { base: 0x7fa850, patch: 0x648c42, path: 0xb98d5a },
    water: { deep: 0x4b5a86, shallow: 0xb08a72, flow: 0.9 },
    hills: 46,
    mountains: {
      models: ['mountain_1', 'mountain_0'],
      tint: 0xb98aa0,
      height: 105,
    },
    clouds: { count: 9, tint: 0xffb793 },
    props: [
      {
        model: 'oak',
        count: 80,
        near: -20,
        far: -170,
        scale: [0.9, 1.7],
        tint: 0xffe0a0,
        clustered: true,
      },
      {
        model: 'pine',
        count: 60,
        near: -24,
        far: -190,
        scale: [1, 2],
        clustered: true,
      },
      { model: 'bush', count: 40, near: 20, far: -40, scale: [0.6, 1.3] },
      { model: 'rock_0', count: 22, near: 22, far: -40, scale: [0.4, 1.5] },
      { model: 'fence', count: 9, near: -14, far: -19, scale: [1, 1.1] },
      { model: 'cottage', count: 3, near: -32, far: -60, scale: [1.1, 1.4] },
    ],
  },
} satisfies Record<string, EnvironmentPreset>;

export type EnvironmentId = keyof typeof PRESETS;

export function isEnvironmentId(id: string): id is EnvironmentId {
  return Object.hasOwn(PRESETS, id);
}

/** Unknown backgrounds fall back to the countryside. */
export function presetFor(id: string): EnvironmentPreset {
  return isEnvironmentId(id) ? PRESETS[id] : PRESETS.countryside_day;
}
