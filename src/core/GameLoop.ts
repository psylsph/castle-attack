/**
 * Fixed-step game loop (stage 1, T1.1–T1.3).
 *
 * Implements ROADMAP decision D2:
 * - `requestAnimationFrame` drives rendering.
 * - Physics advances in fixed `PHYSICS_STEP` (1/60 s) increments via an
 *   accumulator, so simulation speed is independent of frame rate.
 * - Render callbacks receive `alpha ∈ [0, 1)` and can interpolate between
 *   the previous and current physics transforms.
 *
 * The loop knows nothing about physics or rendering: the game layer
 * registers callbacks (`onPhysicsStep` / `onRenderFrame`), keeping the
 * core layer free of engine imports (ROADMAP decision D3).
 */

/** Fixed physics timestep in seconds (spec §9.1: 1/60 s). */
export const PHYSICS_STEP = 1 / 60;

/**
 * Maximum frame time consumed per frame, in seconds.
 * Clamping dt avoids the spiral of death after tab switches or long GC
 * pauses: at most MAX_FRAME_TIME / PHYSICS_STEP (= 6) physics steps run
 * for any single frame.
 */
export const MAX_FRAME_TIME = 0.1;

/** Result of one accumulator update (T1.3). */
export interface AdvanceResult {
  /** Number of fixed steps to run this frame. */
  steps: number;
  /** Leftover accumulator normalised to [0, 1) — the render interpolation factor. */
  alpha: number;
}

/**
 * Pure accumulator time maths, extracted for unit tests (T1.3).
 *
 * `acc` is the leftover time in seconds not yet consumed by fixed steps;
 * `dt` is the frame delta. dt is clamped to [0, MAX_FRAME_TIME] before
 * being added to the accumulator.
 */
export function advance(acc: number, dt: number): AdvanceResult {
  const clampedDt = Math.min(Math.max(dt, 0), MAX_FRAME_TIME);
  let remaining = acc + clampedDt;
  let steps = 0;
  while (remaining >= PHYSICS_STEP) {
    remaining -= PHYSICS_STEP;
    steps += 1;
  }
  return { steps, alpha: remaining / PHYSICS_STEP };
}

/**
 * Callback invoked once per fixed physics step, in registration order.
 * Callbacks run *before* the step that follows them — register
 * transform-snapshot callbacks ahead of the actual `physics.step()` call
 * so interpolation has the previous state (plan §5 risk note).
 */
export type PhysicsStepCallback = () => void;

/** Callback invoked once per rendered frame with the interpolation alpha. */
export type RenderFrameCallback = (alpha: number) => void;

/**
 * rAF-driven loop with a fixed-step physics accumulator.
 * Pauses automatically while the tab is hidden (visibilitychange).
 */
export class GameLoop {
  private rafId: number | null = null;
  private lastTimeMs = 0;
  private accumulator = 0;
  private running = false;
  private paused = false;

  private readonly stepCallbacks: PhysicsStepCallback[] = [];
  private readonly renderCallbacks: RenderFrameCallback[] = [];

  private frameCount = 0;
  private fpsWindowStartMs = 0;
  private currentFps = 0;

  constructor() {
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  /** Register a callback run once per fixed physics step (registration order). */
  onPhysicsStep(callback: PhysicsStepCallback): void {
    this.stepCallbacks.push(callback);
  }

  /** Register a callback run once per rendered frame (registration order). */
  onRenderFrame(callback: RenderFrameCallback): void {
    this.renderCallbacks.push(callback);
  }

  /** Frames-per-second estimate over the last ~0.5 s window (dev overlay). */
  get fps(): number {
    return this.currentFps;
  }

  get isRunning(): boolean {
    return this.running && !this.paused;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.paused = false;
    this.resetClock();
    this.scheduleFrame();
  }

  stop(): void {
    this.running = false;
    this.cancelFrame();
  }

  pause(): void {
    if (!this.running || this.paused) return;
    this.paused = true;
    this.cancelFrame();
  }

  resume(): void {
    if (!this.running || !this.paused) return;
    this.paused = false;
    this.resetClock();
    this.scheduleFrame();
  }

  dispose(): void {
    this.stop();
    document.removeEventListener(
      'visibilitychange',
      this.handleVisibilityChange,
    );
    this.stepCallbacks.length = 0;
    this.renderCallbacks.length = 0;
  }

  private resetClock(): void {
    this.lastTimeMs = performance.now();
    this.fpsWindowStartMs = this.lastTimeMs;
    this.frameCount = 0;
    this.accumulator = 0;
  }

  private scheduleFrame(): void {
    this.rafId = requestAnimationFrame(this.tick);
  }

  private cancelFrame(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private handleVisibilityChange = (): void => {
    if (document.hidden) this.pause();
    else this.resume();
  };

  private tick = (nowMs: number): void => {
    if (!this.running || this.paused) return;

    const dt = (nowMs - this.lastTimeMs) / 1000;
    this.lastTimeMs = nowMs;

    const { steps, alpha } = advance(this.accumulator, dt);
    // Store the leftover via alpha * STEP; float round-trip error is ~1e-18.
    this.accumulator = alpha * PHYSICS_STEP;

    for (let i = 0; i < steps; i += 1) {
      for (const callback of this.stepCallbacks) callback();
    }
    for (const callback of this.renderCallbacks) callback(alpha);

    this.updateFps(nowMs);
    this.scheduleFrame();
  };

  private updateFps(nowMs: number): void {
    this.frameCount += 1;
    const elapsed = nowMs - this.fpsWindowStartMs;
    if (elapsed >= 500) {
      this.currentFps = (this.frameCount * 1000) / elapsed;
      this.frameCount = 0;
      this.fpsWindowStartMs = nowMs;
    }
  }
}
