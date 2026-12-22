/** Stage 4 unit tests — outcome, scoring and state machine (T4.25). */
import { describe, expect, it } from 'vitest';
import { EventBus } from '../../src/core/EventBus';
import { GameState } from '../../src/game/GameState';
import {
  computeScore,
  evaluateOutcome,
  isWinConditionMet,
  starsFor,
  type CastleStatus,
  type OutcomeInput,
} from '../../src/game/WinLossEvaluator';

function status(
  ruinedMass: number,
  ruined: string[] = [],
  targets: string[] = [],
): CastleStatus {
  return {
    totalMass: 100,
    ruinedMass,
    ruinedIds: new Set(ruined),
    targetIds: targets,
  };
}

describe('win conditions', () => {
  it('destroyPercentage compares ruined mass, inclusive', () => {
    const c = { type: 'destroyPercentage', threshold: 50 } as const;
    expect(isWinConditionMet(c, status(49.9))).toBe(false);
    expect(isWinConditionMet(c, status(50))).toBe(true);
  });

  it('destroySpecific and destroyTarget count the right components', () => {
    const specific = {
      type: 'destroySpecific',
      threshold: 50,
      targetIds: ['a', 'b'],
    } as const;
    expect(
      isWinConditionMet({ ...specific, targetIds: ['a', 'b'] }, status(0)),
    ).toBe(false);
    expect(
      isWinConditionMet(
        { ...specific, targetIds: ['a', 'b'] },
        status(0, ['b']),
      ),
    ).toBe(true);
    const target = { type: 'destroyTarget', threshold: 100 } as const;
    expect(isWinConditionMet(target, status(0, ['a'], ['a', 'b']))).toBe(false);
    expect(isWinConditionMet(target, status(0, ['a', 'b'], ['a', 'b']))).toBe(
      true,
    );
    // No targets at all must not be an instant win.
    expect(isWinConditionMet(target, status(100))).toBe(false);
  });
});

describe('outcome', () => {
  const base: OutcomeInput = {
    winConditions: [{ type: 'destroyPercentage', threshold: 50 }],
    loseConditions: [{ type: 'ammoDepleted' }],
    status: status(10),
    shotsUsed: 1,
    ammoLeft: 2,
    elapsed: 10,
    timeLimit: undefined,
  };

  it('continues, loses on empty ammo, and lets the last shot win', () => {
    expect(evaluateOutcome(base)).toBeNull();
    expect(evaluateOutcome({ ...base, ammoLeft: 0 })).toBe('lost');
    expect(evaluateOutcome({ ...base, ammoLeft: 0, status: status(60) })).toBe(
      'won',
    );
  });

  it('needs every win condition', () => {
    const winConditions = [
      ...base.winConditions,
      { type: 'destroyTarget', threshold: 100 } as const,
    ];
    expect(
      evaluateOutcome({
        ...base,
        winConditions,
        status: status(60, [], ['t']),
      }),
    ).toBeNull();
  });

  it('handles the time limit and castleStable', () => {
    const timed = {
      ...base,
      loseConditions: [{ type: 'timeExpired' } as const],
      timeLimit: 30,
    };
    expect(evaluateOutcome({ ...timed, elapsed: 29 })).toBeNull();
    expect(evaluateOutcome({ ...timed, elapsed: 30 })).toBe('lost');
    const stable = {
      ...base,
      loseConditions: [{ type: 'castleStable' } as const],
    };
    expect(evaluateOutcome({ ...stable, shotsUsed: 0 })).toBeNull();
    expect(evaluateOutcome(stable)).toBe('lost');
  });
});

describe('score and stars', () => {
  it('adds the weighted parts', () => {
    expect(
      computeScore({
        damageFraction: 1,
        shotsUsed: 1,
        shotsHit: 1,
        maxAmmo: 4,
        elapsed: 0,
      }),
    ).toBe(6000 + 1500 + 1500 + 500);
    expect(
      computeScore({
        damageFraction: 0,
        shotsUsed: 0,
        shotsHit: 0,
        maxAmmo: 4,
        elapsed: 9999,
      }),
    ).toBe(2000);
  });

  it('awards stars at the par boundaries', () => {
    expect(starsFor(false, 99999, 1000)).toBe(0);
    expect(starsFor(true, 0, 1000)).toBe(1);
    expect(starsFor(true, 749, 1000)).toBe(1);
    expect(starsFor(true, 750, 1000)).toBe(2);
    expect(starsFor(true, 999, 1000)).toBe(2);
    expect(starsFor(true, 1000, 1000)).toBe(3);
  });
});

describe('GameState', () => {
  it('follows the lifecycle and rejects shortcuts', () => {
    const bus = new EventBus();
    const seen: string[] = [];
    bus.on('game:phase', ({ from, to }) => seen.push(`${from}>${to}`));
    const state = new GameState(bus);
    state.setPaused(true);
    expect(state.paused).toBe(false); // nothing to pause while loading
    expect(() => state.transition('flight')).toThrow(/Illegal/);
    state.transition('aiming');
    state.setPaused(true);
    expect(state.paused).toBe(true);
    state.transition('flight');
    state.transition('evaluating');
    state.transition('result');
    expect(() => state.transition('aiming')).toThrow(/Illegal/);
    expect(seen).toEqual([
      'loading>aiming',
      'aiming>flight',
      'flight>evaluating',
      'evaluating>result',
    ]);
  });
});
