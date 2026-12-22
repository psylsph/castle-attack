/**
 * Fixed-size ring buffer of performance samples (stage 3, T3.14). The dev
 * overlay shows the live values; this keeps the recent history so gates can
 * check the worst case over a whole collapse (ROADMAP §4).
 */
export interface PerfSample {
  /** Milliseconds, `performance.now()` clock. */
  timeMs: number;
  fps: number;
  /** Longest single frame since the previous sample (ms). */
  worstFrameMs: number;
  bodies: number;
  awake: number;
  debris: number;
  drawCalls: number;
}

export class PerfLog {
  private readonly samples: PerfSample[] = [];
  private readonly capacity: number;
  private next = 0;

  constructor(capacity = 600) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError('PerfLog capacity must be a positive integer');
    }
    this.capacity = capacity;
  }

  push(sample: PerfSample): void {
    this.samples[this.next] = sample;
    this.next = (this.next + 1) % this.capacity;
  }

  /** Copy of the retained samples, oldest first. */
  toArray(): PerfSample[] {
    if (this.samples.length < this.capacity) return [...this.samples];
    return [
      ...this.samples.slice(this.next),
      ...this.samples.slice(0, this.next),
    ];
  }

  clear(): void {
    this.samples.length = 0;
    this.next = 0;
  }
}
