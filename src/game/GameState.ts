/**
 * Level lifecycle (stage 4, T4.5):
 *
 *   loading → aiming → flight → evaluating → aiming | result
 *
 * `paused` is an overlay, not a state, so resuming needs no memory of where the
 * level was. Illegal transitions throw: they are always a sequencing bug.
 */
import type { EventBus } from '../core/EventBus';

export type GamePhase =
  'loading' | 'aiming' | 'flight' | 'evaluating' | 'result';

const TRANSITIONS: Record<GamePhase, readonly GamePhase[]> = {
  loading: ['aiming'],
  aiming: ['flight', 'result'], // straight to result when time runs out
  flight: ['evaluating'],
  evaluating: ['aiming', 'result'],
  result: [],
};

export class GameState {
  private current: GamePhase = 'loading';
  private isPaused = false;
  private readonly eventBus: EventBus;

  constructor(eventBus: EventBus) {
    this.eventBus = eventBus;
  }

  get phase(): GamePhase {
    return this.current;
  }

  get paused(): boolean {
    return this.isPaused;
  }

  transition(to: GamePhase): void {
    const from = this.current;
    if (!TRANSITIONS[from].includes(to)) {
      throw new Error(`Illegal game state transition ${from} → ${to}`);
    }
    this.current = to;
    this.eventBus.emit('game:phase', { from, to });
  }

  /** Pause or resume; ignored before the level starts and after it ends. */
  setPaused(paused: boolean): void {
    if (this.current === 'loading' || this.current === 'result') return;
    this.isPaused = paused;
  }
}
