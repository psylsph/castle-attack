/** Main menu, settings and pause overlay (stage 4, T4.20–T4.21, T4.24). */
import type { Settings } from '../core/SaveStore';
import { button, count, el } from './dom';

export interface MenuInfo {
  stars: number;
  maxStars: number;
  ammoPoints: number;
  notice: string | null;
}

export function menuScreen(
  info: MenuInfo,
  actions: { play: () => void; settings: () => void },
): HTMLElement {
  return el('section', { className: 'screen menu' }, [
    el('h1', { text: 'Siege by Trebuchet' }),
    el('p', {
      className: 'tally',
      text: `${info.stars} of ${info.maxStars} stars · ${count(info.ammoPoints, 'ammo point')}`,
    }),
    info.notice === null
      ? null
      : el('p', { className: 'notice', text: info.notice }),
    button('Play', actions.play, { className: 'primary' }),
    button('Settings', actions.settings),
  ]);
}

type Toggle = Exclude<keyof Settings, 'volume'>;
const SETTING_LABELS: Record<Toggle, string> = {
  sound: 'Sound',
  cameraTracking: 'Camera follows the shot',
  trajectoryGuide: 'Show the aiming arc',
  assist: 'Suggest how hard to pull',
};

export function settingsScreen(
  settings: Settings,
  actions: { change: (settings: Settings) => void; back: () => void },
): HTMLElement {
  let current = settings;
  const rows = (Object.keys(SETTING_LABELS) as Toggle[]).map((key) => {
    const input = el('input', { attrs: { type: 'checkbox' } });
    input.checked = current[key];
    input.addEventListener('change', () => {
      current = { ...current, [key]: input.checked };
      actions.change(current);
    });
    return el('label', { className: 'setting' }, [
      el('span', { text: SETTING_LABELS[key] }),
      input,
    ]);
  });
  const volume = el('input', {
    attrs: { type: 'range', min: '0', max: '100', step: '5' },
  });
  volume.value = String(Math.round(current.volume * 100));
  volume.addEventListener('input', () => {
    current = { ...current, volume: volume.valueAsNumber / 100 };
    actions.change(current);
  });
  rows.splice(
    1,
    0,
    el('label', { className: 'setting' }, [
      el('span', { text: 'Volume' }),
      volume,
    ]),
  );
  return el('section', { className: 'screen settings' }, [
    el('h2', { text: 'Settings' }),
    ...rows,
    button('Back', actions.back),
  ]);
}

export function pauseScreen(actions: {
  resume: () => void;
  retry: () => void;
  settings: () => void;
  menu: () => void;
}): HTMLElement {
  return el('section', { className: 'screen' }, [
    el('h2', { text: 'Paused' }),
    button('Resume', actions.resume, { className: 'primary' }),
    button('Retry level', actions.retry),
    button('Settings', actions.settings),
    button('Quit to menu', actions.menu),
  ]);
}

export function errorScreen(message: string, back: () => void): HTMLElement {
  return el('section', { className: 'screen' }, [
    el('h2', { text: 'This level could not be loaded' }),
    el('pre', { className: 'error', text: message }),
    button('Back to levels', back),
  ]);
}
