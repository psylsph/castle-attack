/** In-level display and ammo picker (stage 4, T4.11, T4.23; spec §15.3). */
import type { AmmoId } from '../data/ammunition';
import { button, count, el, formatTime } from './dom';

export interface HudStatus {
  score: number;
  damagePercent: number;
  goal: string;
  shotsLeft: number;
  shotsUsed: number;
  /** Seconds left, or null for levels without a limit. */
  timeLeft: number | null;
}

export interface AmmoOption {
  id: AmmoId;
  name: string;
  cost: number;
  color: string;
  usable: boolean;
}

export class HUD {
  readonly root: HTMLElement;
  /** Bottom area; the aim controls mount below the ammo strip. */
  readonly controls: HTMLElement;
  private readonly bar: HTMLElement;
  private readonly name = el('strong');
  private readonly damage = el('span');
  private readonly shots = el('span');
  private readonly score = el('span');
  private readonly time = el('span');
  private readonly wind = el('span');
  private readonly hint = el('p', { className: 'hud-hint' });
  private readonly points = el('span', { className: 'ammo-points' });
  private readonly strip = el('div', {
    className: 'ammo-strip',
    attrs: { role: 'group', 'aria-label': 'Ammunition' },
  });

  constructor(actions: { pause: () => void }) {
    this.controls = el('div', { className: 'hud-bottom' }, [this.strip]);
    this.bar = el('header', { className: 'hud-top' }, [
      el('div', { className: 'hud-status' }, [
        this.name,
        this.damage,
        this.shots,
        this.score,
        this.time,
        this.wind,
      ]),
      button('Pause', actions.pause, { className: 'pause' }),
    ]);
    this.root = el('div', { className: 'hud' }, [
      this.bar,
      this.hint,
      this.controls,
    ]);
    this.root.hidden = true;
  }

  setVisible(visible: boolean): void {
    this.root.hidden = !visible;
  }

  /** Pixels covered at the top and bottom of the window. */
  insets(): { top: number; bottom: number } {
    if (this.root.hidden) return { top: 0, bottom: 0 };
    return {
      top: this.bar.getBoundingClientRect().bottom,
      bottom: window.innerHeight - this.controls.getBoundingClientRect().top,
    };
  }

  /** `windX` is the wind along the range; negative blows at the player. */
  setLevel(name: string, hint: string, windX: number): void {
    this.hint.textContent = hint;
    this.name.textContent = name;
    this.wind.textContent =
      windX === 0 ? '' : windX < 0 ? '← Headwind' : 'Tailwind →';
  }

  update(status: HudStatus): void {
    setText(
      this.damage,
      `${Math.floor(status.damagePercent)}% ruined (${status.goal})`,
    );
    // Advice for the opening shot; after that it only covers the view.
    this.hint.hidden = status.shotsUsed > 0;
    setText(this.shots, `${count(status.shotsLeft, 'shot')} left`);
    setText(this.score, `Score ${status.score.toLocaleString()}`);
    setText(
      this.time,
      status.timeLeft === null ? '' : formatTime(Math.max(0, status.timeLeft)),
    );
  }

  setAmmo(
    options: readonly AmmoOption[],
    selected: AmmoId,
    points: number,
    enabled: boolean,
    pick: (id: AmmoId) => void,
  ): void {
    this.points.textContent = count(points, 'point');
    this.strip.replaceChildren(
      ...options.map((option) => {
        const node = button(
          option.cost === 0 ? option.name : `${option.name} · ${option.cost}`,
          () => pick(option.id),
          {
            className: 'ammo',
            disabled: !enabled || !option.usable,
            attrs: { 'aria-pressed': String(option.id === selected) },
          },
        );
        node.style.setProperty('--ammo', option.color);
        return node;
      }),
      this.points,
    );
    // Nothing to choose until a second ammo type is unlocked.
    this.strip.hidden = options.length < 2;
  }
}

/** Avoid needless DOM work: this runs several times a second. */
function setText(node: HTMLElement, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}
