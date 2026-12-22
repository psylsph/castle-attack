/** End-of-level summary (stage 4, T4.16; spec §15.4). */
import type { LevelResult } from '../game/LevelSession';
import { button, count, el, formatTime, stars } from './dom';

export interface ResultInfo {
  result: LevelResult;
  levelName: string;
  pointsEarned: number;
  /** Names of ammo and trebuchet upgrades gained by this win. */
  unlocks: readonly string[];
  /** Null when this is the last level. */
  next: { unlocked: boolean; requiredStars: number } | null;
}

export function resultScreen(
  info: ResultInfo,
  actions: { retry: () => void; next: () => void; menu: () => void },
): HTMLElement {
  const { result, next } = info;
  const facts: [string, string][] = [
    ['Score', result.score.toLocaleString()],
    ['Castle ruined', `${Math.floor(result.damagePercent)}%`],
    ['Shots', `${result.shotsUsed} (${result.shotsHit} on target)`],
    ['Time', formatTime(result.elapsed)],
  ];
  if (info.pointsEarned > 0) {
    facts.push(['Ammo points', `+${info.pointsEarned}`]);
  }
  return el(
    'section',
    { className: 'screen result', attrs: { 'aria-live': 'polite' } },
    [
      el('h2', { text: result.won ? 'Victory' : 'The castle stands' }),
      el('p', { className: 'tally', text: info.levelName }),
      stars(result.stars, true),
      el(
        'dl',
        { className: 'facts' },
        facts.flatMap(([name, value]) => [
          el('dt', { text: name }),
          el('dd', { text: value }),
        ]),
      ),
      info.unlocks.length === 0
        ? null
        : el('p', {
            className: 'notice',
            text: `Unlocked: ${info.unlocks.join(', ')}`,
          }),
      next === null || !result.won
        ? null
        : button(
            next.unlocked
              ? 'Next level'
              : `Next level needs ${count(next.requiredStars, 'star')}`,
            actions.next,
            { className: 'primary', disabled: !next.unlocked },
          ),
      button('Retry', actions.retry, {
        className: result.won ? '' : 'primary',
      }),
      button('Menu', actions.menu),
    ],
  );
}
