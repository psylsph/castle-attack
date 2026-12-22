/**
 * Level grid (stage 4, T4.22; spec §15.2). Thumbnails come from
 * `scripts/make-thumbnails.mjs`.
 */
import { button, count, el, stars } from './dom';

export interface LevelCard {
  id: string;
  number: number;
  /** Null when the level file is broken; opening it shows why. */
  info: { name: string; difficulty: number; requiredStars: number } | null;
  earned: number;
  unlocked: boolean;
}

const DIFFICULTY = ['', 'Easy', 'Fair', 'Tricky', 'Hard', 'Brutal'];

export function levelSelectScreen(
  cards: readonly LevelCard[],
  totalStars: number,
  actions: { open: (id: string) => void; back: () => void },
): HTMLElement {
  const grid = el(
    'div',
    { className: 'level-grid' },
    cards.map((card) => {
      const node = el(
        'button',
        {
          className: 'level-card',
          disabled: !card.unlocked,
          onClick: () => actions.open(card.id),
        },
        [
          el('img', {
            className: 'level-thumb',
            attrs: {
              src: `${import.meta.env.BASE_URL}assets/ui/thumbnails/${card.id}.jpg`,
              alt: '',
              width: '480',
              height: '270',
              loading: 'lazy',
            },
          }),
          el('span', { className: 'level-number', text: String(card.number) }),
          el('span', {
            className: 'level-name',
            text: card.info?.name ?? 'Unreadable level',
          }),
          el('span', {
            className: 'level-meta',
            text: DIFFICULTY[card.info?.difficulty ?? 0] ?? '',
          }),
          card.unlocked
            ? stars(card.earned)
            : el('span', {
                className: 'level-meta',
                text: `Needs ${count(card.info?.requiredStars ?? 0, 'star')}`,
              }),
        ],
      );
      return node;
    }),
  );
  return el('section', { className: 'screen wide' }, [
    el('h2', { text: 'Choose a level' }),
    el('p', {
      className: 'tally',
      text: `${count(totalStars, 'star')} earned`,
    }),
    grid,
    button('Back', actions.back),
  ]);
}
