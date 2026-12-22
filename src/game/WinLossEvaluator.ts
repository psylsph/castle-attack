/**
 * Win/loss evaluation and scoring (stage 4, T4.13–T4.15; spec §13, §17).
 * Pure functions: the session gathers the inputs, these decide.
 *
 * A component counts as *ruined* when it is destroyed or has been knocked more
 * than {@link RUIN_DISTANCE} from where it stood. Shots break only a few blocks
 * outright and gravity does the rest, so counting destroyed blocks alone would
 * score a flattened tower as nearly intact.
 */
import type { LoseCondition, WinCondition } from './LevelLoader';

/** Metres; more than one block course, so a small slump does not count. */
export const RUIN_DISTANCE = 1.5;
export const DEFAULT_PAR_SCORE = 7000;
export const SCORE_WEIGHTS = {
  damage: 6000,
  ammoLeft: 2000,
  accuracy: 1500,
  time: 500,
} as const;
/** Seconds after which the time bonus reaches zero (levels with no limit). */
const TIME_BONUS_WINDOW = 180;
/** Fraction of par needed for two stars; par itself gives three. */
const TWO_STAR_FRACTION = 0.75;

export interface CastleStatus {
  totalMass: number;
  ruinedMass: number;
  ruinedIds: ReadonlySet<string>;
  /** Components flagged `isTarget`. */
  targetIds: readonly string[];
}

export function ruinedFraction(status: CastleStatus): number {
  return status.totalMass > 0 ? status.ruinedMass / status.totalMass : 0;
}

export function isWinConditionMet(
  condition: WinCondition,
  status: CastleStatus,
): boolean {
  if (condition.type === 'destroyPercentage') {
    return ruinedFraction(status) * 100 >= condition.threshold;
  }
  const ids =
    condition.type === 'destroySpecific'
      ? (condition.targetIds ?? [])
      : status.targetIds;
  if (ids.length === 0) return false;
  const ruined = ids.filter((id) => status.ruinedIds.has(id)).length;
  return (ruined / ids.length) * 100 >= condition.threshold;
}

export interface OutcomeInput {
  winConditions: readonly WinCondition[];
  loseConditions: readonly LoseCondition[];
  status: CastleStatus;
  shotsUsed: number;
  ammoLeft: number;
  elapsed: number;
  timeLimit: number | undefined;
}

/** Every win condition must hold; any lose condition is enough to lose. */
export function evaluateOutcome(input: OutcomeInput): 'won' | 'lost' | null {
  if (input.winConditions.every((c) => isWinConditionMet(c, input.status))) {
    return 'won';
  }
  const lost = input.loseConditions.some((condition) => {
    switch (condition.type) {
      case 'ammoDepleted':
        return input.ammoLeft <= 0;
      case 'timeExpired':
        return (
          input.timeLimit !== undefined && input.elapsed >= input.timeLimit
        );
      case 'castleStable':
        // The castle outlasted a shot: a one-shot-per-attempt level.
        return input.shotsUsed > 0;
    }
  });
  return lost ? 'lost' : null;
}

export interface ScoreInput {
  damageFraction: number;
  shotsUsed: number;
  shotsHit: number;
  maxAmmo: number;
  elapsed: number;
  timeLimit?: number | undefined;
}

export function computeScore(input: ScoreInput): number {
  const clamp = (v: number): number => Math.min(Math.max(v, 0), 1);
  const accuracy =
    input.shotsUsed > 0 ? clamp(input.shotsHit / input.shotsUsed) : 0;
  const ammoLeft = clamp((input.maxAmmo - input.shotsUsed) / input.maxAmmo);
  const time = clamp(
    1 - input.elapsed / (input.timeLimit ?? TIME_BONUS_WINDOW),
  );
  return Math.round(
    SCORE_WEIGHTS.damage * clamp(input.damageFraction) +
      SCORE_WEIGHTS.ammoLeft * ammoLeft +
      SCORE_WEIGHTS.accuracy * accuracy +
      SCORE_WEIGHTS.time * time,
  );
}

/** Stars for a finished level: a loss earns none, any win at least one. */
export function starsFor(
  won: boolean,
  score: number,
  parScore = DEFAULT_PAR_SCORE,
): 0 | 1 | 2 | 3 {
  if (!won) return 0;
  if (score >= parScore) return 3;
  if (score >= parScore * TWO_STAR_FRACTION) return 2;
  return 1;
}
