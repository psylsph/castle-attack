/**
 * Every sound in the game, synthesised as samples (stage 5, T5.10; spec §18.2).
 * Pure functions: nothing to download, license or load, and testable without a
 * browser.
 */
export type SoundName =
  | 'load'
  | 'creak'
  | 'release'
  | 'flight'
  | 'stone_impact'
  | 'ground_impact'
  | 'wood_break'
  | 'glass_break'
  | 'collapse'
  | 'explosion'
  | 'fire'
  | 'victory'
  | 'defeat'
  | 'click';

/** Sounds that repeat without a seam. */
export const LOOPS: ReadonlySet<SoundName> = new Set(['flight', 'fire']);

const TAU = Math.PI * 2;

class Voice {
  readonly samples: Float32Array;
  readonly rate: number;
  private seed: number;

  constructor(rate: number, seconds: number, seed: number) {
    this.rate = rate;
    this.samples = new Float32Array(Math.round(rate * seconds));
    this.seed = seed;
  }

  random(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  /** Noise through a sweeping low-pass and a fixed high-pass. */
  noise(o: {
    at?: number;
    length: number;
    gain: number;
    low: [from: number, to: number];
    high?: number;
    attack?: number;
    /** Larger fades faster; 0 holds steady. */
    decay: number;
  }): void {
    let smooth = 0;
    let smoother = 0;
    let base = 0;
    this.each(o.at ?? 0, o.length, (t) => {
      const cutoff = o.low[0] + (o.low[1] - o.low[0]) * (t / o.length);
      const k = 1 - Math.exp((-TAU * cutoff) / this.rate);
      smooth += k * (this.random() * 2 - 1 - smooth);
      smoother += k * (smooth - smoother);
      base +=
        (1 - Math.exp((-TAU * (o.high ?? 20)) / this.rate)) * (smoother - base);
      return (
        (smoother - base) *
        o.gain *
        Math.min(1, t / (o.attack ?? 0.002)) *
        Math.exp(-o.decay * t)
      );
    });
  }

  /** Decaying tone that glides between two pitches. */
  tone(o: {
    at?: number;
    length: number;
    gain: number;
    pitch: [from: number, to: number];
    attack?: number;
    decay: number;
    /** Relative strength of each harmonic, fundamental first. */
    harmonics?: number[];
  }): void {
    let phase = 0;
    const harmonics = o.harmonics ?? [1];
    this.each(o.at ?? 0, o.length, (t) => {
      const pitch = o.pitch[0] * (o.pitch[1] / o.pitch[0]) ** (t / o.length);
      phase += (TAU * pitch) / this.rate;
      let value = 0;
      harmonics.forEach((strength, i) => {
        value += strength * Math.sin(phase * (i + 1));
      });
      return (
        value *
        o.gain *
        Math.min(1, t / (o.attack ?? 0.003)) *
        Math.exp(-o.decay * t)
      );
    });
  }

  /** Blend the last `seconds` into the start so the clip can repeat. */
  seamless(seconds: number): Float32Array {
    const n = Math.round(seconds * this.rate);
    const length = this.samples.length - n;
    const out = this.samples.slice(0, length);
    for (let i = 0; i < n; i += 1) {
      const t = i / n;
      out[i] =
        (out[i] ?? 0) * Math.sqrt(t) +
        (this.samples[length + i] ?? 0) * Math.sqrt(1 - t);
    }
    return out;
  }

  private each(at: number, length: number, f: (t: number) => number): void {
    const start = Math.round(at * this.rate);
    const n = Math.min(
      Math.round(length * this.rate),
      this.samples.length - start,
    );
    const tail = 0.01 * this.rate; // short fade: no click at the end
    for (let i = 0; i < n; i += 1) {
      const value = f(i / this.rate) * Math.min(1, (n - i) / tail);
      this.samples[start + i] = (this.samples[start + i] ?? 0) + value;
    }
  }
}

const HORN = [1, 0.55, 0.35, 0.18, 0.08];

const RECIPES: Record<SoundName, (rate: number) => Float32Array> = {
  click: (rate) => {
    const v = new Voice(rate, 0.08, 1);
    v.tone({ length: 0.07, gain: 0.5, pitch: [900, 420], decay: 70 });
    return v.samples;
  },
  // Winch pawl dropping over its teeth.
  load: (rate) => {
    const v = new Voice(rate, 1, 2);
    for (let i = 0; i < 6; i += 1) {
      const at = i * 0.15;
      v.noise({ at, length: 0.08, gain: 2.4, low: [2600, 900], decay: 60 });
      v.tone({ at, length: 0.09, gain: 0.3, pitch: [240, 150], decay: 45 });
    }
    return v.samples;
  },
  // Timber under strain: grains that quicken as the arm lets go.
  creak: (rate) => {
    const v = new Voice(rate, 0.9, 3);
    for (let t = 0; t < 0.75; t += 0.05 - 0.035 * (t / 0.75)) {
      const pitch = 170 + 160 * t + v.random() * 40;
      v.tone({
        at: t,
        length: 0.06,
        gain: 0.28,
        pitch: [pitch, pitch * 0.8],
        decay: 50,
        harmonics: [1, 0.7, 0.5, 0.35],
      });
    }
    return v.samples;
  },
  release: (rate) => {
    const v = new Voice(rate, 0.7, 4);
    v.noise({
      length: 0.6,
      gain: 3,
      low: [500, 2400],
      high: 250,
      attack: 0.18,
      decay: 5,
    });
    v.tone({ at: 0.1, length: 0.3, gain: 0.7, pitch: [120, 60], decay: 14 });
    return v.samples;
  },
  flight: (rate) => {
    const v = new Voice(rate, 2.4, 5);
    v.noise({ length: 2.4, gain: 1.6, low: [900, 900], high: 300, decay: 0 });
    return v.seamless(0.4);
  },
  stone_impact: (rate) => {
    const v = new Voice(rate, 0.8, 6);
    v.tone({ length: 0.5, gain: 0.9, pitch: [130, 42], decay: 9 });
    v.noise({ length: 0.35, gain: 3.4, low: [3200, 500], decay: 16 });
    for (let i = 0; i < 5; i += 1) {
      const at = 0.12 + v.random() * 0.45;
      v.noise({ at, length: 0.06, gain: 1.1, low: [2200, 900], decay: 60 });
    }
    return v.samples;
  },
  ground_impact: (rate) => {
    const v = new Voice(rate, 0.5, 7);
    v.tone({ length: 0.4, gain: 0.8, pitch: [90, 38], decay: 13 });
    v.noise({ length: 0.3, gain: 1.8, low: [900, 250], decay: 14 });
    return v.samples;
  },
  wood_break: (rate) => {
    const v = new Voice(rate, 0.7, 8);
    for (let i = 0; i < 7; i += 1) {
      const at = i === 0 ? 0 : v.random() * 0.4;
      const gain = i === 0 ? 3.4 : 1.6;
      v.noise({
        at,
        length: 0.09,
        gain,
        low: [5200, 1600],
        high: 500,
        decay: 45,
      });
      v.tone({ at, length: 0.1, gain: 0.35, pitch: [420, 210], decay: 40 });
    }
    return v.samples;
  },
  glass_break: (rate) => {
    const v = new Voice(rate, 0.8, 9);
    v.noise({
      length: 0.15,
      gain: 2,
      low: [9000, 5000],
      high: 2500,
      decay: 25,
    });
    for (let i = 0; i < 12; i += 1) {
      const pitch = 2200 + v.random() * 3600;
      v.tone({
        at: v.random() * 0.4,
        length: 0.3,
        gain: 0.12,
        pitch: [pitch, pitch],
        decay: 18,
      });
    }
    return v.samples;
  },
  collapse: (rate) => {
    const v = new Voice(rate, 1.9, 10);
    v.noise({
      length: 1.8,
      gain: 4.5,
      low: [420, 130],
      attack: 0.12,
      decay: 2.2,
    });
    for (let i = 0; i < 16; i += 1) {
      const at = v.random() * 1.3;
      v.noise({ at, length: 0.12, gain: 1.4, low: [1500, 400], decay: 30 });
      v.tone({ at, length: 0.12, gain: 0.25, pitch: [110, 55], decay: 25 });
    }
    return v.samples;
  },
  explosion: (rate) => {
    const v = new Voice(rate, 1.8, 11);
    v.tone({ length: 1, gain: 1, pitch: [95, 28], decay: 4 });
    v.noise({ length: 1.7, gain: 5, low: [3800, 140], decay: 3 });
    return v.samples;
  },
  fire: (rate) => {
    const v = new Voice(rate, 2.9, 12);
    v.noise({ length: 2.9, gain: 1.5, low: [420, 420], high: 90, decay: 0 });
    for (let i = 0; i < 26; i += 1) {
      const at = 0.4 + v.random() * 2;
      v.noise({
        at,
        length: 0.03,
        gain: 1.6 * v.random(),
        low: [6000, 3000],
        high: 900,
        decay: 120,
      });
    }
    return v.seamless(0.4);
  },
  victory: (rate) => {
    const v = new Voice(rate, 2.4, 13);
    const notes = [
      [0, 392, 0.2],
      [0.18, 392, 0.2],
      [0.36, 523.25, 0.4],
      [0.72, 659.25, 0.35],
      [1.05, 783.99, 1.3],
      [1.05, 523.25, 1.3],
    ] as const;
    for (const [at, pitch, length] of notes) {
      v.tone({
        at,
        length,
        gain: 0.2,
        pitch: [pitch, pitch],
        attack: 0.03,
        decay: 1.4,
        harmonics: HORN,
      });
    }
    return v.samples;
  },
  defeat: (rate) => {
    const v = new Voice(rate, 2, 14);
    const notes = [
      [0, 293.66, 0.5],
      [0.45, 261.63, 0.5],
      [0.9, 220, 1.1],
      [0.9, 146.83, 1.1],
    ] as const;
    for (const [at, pitch, length] of notes) {
      v.tone({
        at,
        length,
        gain: 0.2,
        pitch: [pitch, pitch * 0.985],
        attack: 0.05,
        decay: 1.6,
        harmonics: HORN,
      });
    }
    return v.samples;
  },
};

export const SOUND_NAMES = Object.keys(RECIPES) as SoundName[];

/** Samples for `name` in [-1, 1]; loud peaks are rounded off, not clipped. */
export function synthesise(name: SoundName, rate: number): Float32Array {
  return RECIPES[name](rate).map((x) => Math.tanh(x));
}
