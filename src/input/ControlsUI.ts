/**
 * Aim sliders and fire button (stage 2, T2.11–T2.12; stage 4 unlocks).
 *
 * Sliders update the trebuchet live, so the aiming arc follows. Counterweight
 * and sling sliders stay hidden until progression or the level unlocks them.
 * Styling lives in `ui/ui.css`.
 */
import type { TrebuchetFeature } from '../game/LevelLoader';
import type { TrebuchetConfig } from '../game/Trebuchet';
import { button, el } from '../ui/dom';

export interface ControlsUIOptions {
  onAimChange: (change: Partial<TrebuchetConfig>) => void;
  onFire: () => void;
}

interface SliderSpec {
  key: keyof TrebuchetConfig;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  /** Show − and + buttons for exact changes. */
  stepper?: boolean;
  feature?: TrebuchetFeature;
}

const SLIDERS: readonly SliderSpec[] = [
  {
    key: 'pullbackDeg',
    label: 'Power',
    min: 0,
    max: 180,
    step: 1,
    unit: '°',
    stepper: true,
  },
  {
    key: 'releaseAngleDeg',
    label: 'Release',
    min: -30,
    max: 30,
    step: 1,
    unit: '°',
    stepper: true,
  },
  {
    key: 'counterweightMass',
    label: 'Counterweight',
    min: 100,
    max: 500,
    step: 10,
    unit: ' kg',
    feature: 'counterweight',
  },
  {
    key: 'slingLengthUnits',
    label: 'Sling',
    min: 50,
    max: 150,
    step: 5,
    unit: ' cm',
    feature: 'sling',
  },
];

/** A held − or + button starts repeating after a pause (ms). */
const HOLD_DELAY_MS = 400;
const HOLD_INTERVAL_MS = 60;

export class ControlsUI {
  private readonly sliders: {
    spec: SliderSpec;
    group: HTMLElement;
    input: HTMLInputElement;
    output: HTMLOutputElement;
    steppers: HTMLButtonElement[];
  }[];
  private readonly fireButton: HTMLButtonElement;
  private readonly suggestion = el('span', {
    className: 'suggestion',
    attrs: { role: 'status' },
  });

  constructor(parent: HTMLElement, options: ControlsUIOptions) {
    this.sliders = SLIDERS.map((spec) => {
      const output = el('output');
      const input = el('input', {
        attrs: {
          type: 'range',
          min: String(spec.min),
          max: String(spec.max),
          step: String(spec.step),
          'aria-label': spec.label,
        },
      });
      const changed = (): void => {
        output.textContent = format(input.valueAsNumber, spec);
        options.onAimChange({ [spec.key]: input.valueAsNumber });
      };
      input.addEventListener('input', changed);
      const stepBy = (direction: 1 | -1): void => {
        const before = input.value;
        input.valueAsNumber += direction * spec.step; // the input clamps it
        if (input.value !== before) changed();
      };
      const steppers =
        spec.stepper === true
          ? [
              stepButton('−', `Less ${spec.label.toLowerCase()}`, () =>
                stepBy(-1),
              ),
              stepButton('+', `More ${spec.label.toLowerCase()}`, () =>
                stepBy(1),
              ),
            ]
          : [];
      const className =
        steppers.length > 0 ? 'aim-slider stepped' : 'aim-slider';
      const group = el('div', { className }, [
        el('div', { className: 'aim-label' }, [
          el('span', { text: spec.label }),
          spec.key === 'pullbackDeg' ? this.suggestion : null,
          output,
        ]),
        el('div', { className: 'aim-row' }, [
          steppers[0] ?? null,
          input,
          steppers[1] ?? null,
        ]),
      ]);
      return { spec, group, input, output, steppers };
    });
    this.fireButton = button('Fire', options.onFire, { className: 'fire' });
    parent.append(
      el('div', { className: 'aim' }, [
        ...this.sliders.map((s) => s.group),
        this.fireButton,
      ]),
    );
  }

  /** Show sliders for unlocked features only. */
  setFeatures(features: readonly TrebuchetFeature[]): void {
    for (const { spec, group } of this.sliders) {
      group.hidden =
        spec.feature !== undefined && !features.includes(spec.feature);
    }
  }

  /** Copy a config into the sliders (after a key press). Fires no events. */
  syncFromConfig(config: TrebuchetConfig): void {
    for (const { spec, input, output } of this.sliders) {
      input.value = String(config[spec.key]);
      output.textContent = format(config[spec.key], spec);
    }
  }

  /** Suggested power from the assist setting, or null for none. */
  setSuggestion(power: number | null): void {
    this.suggestion.textContent = power === null ? '' : `try ${power}°`;
  }

  setAimEnabled(enabled: boolean): void {
    for (const { input, steppers } of this.sliders) {
      for (const control of [input, ...steppers]) control.disabled = !enabled;
    }
    this.fireButton.disabled = !enabled;
  }
}

/** Steps once per press, then repeatedly while held. */
function stepButton(
  text: string,
  label: string,
  step: () => void,
): HTMLButtonElement {
  let timer = 0;
  const stop = (): void => window.clearTimeout(timer);
  const node = button(text, () => undefined, {
    className: 'step',
    attrs: { 'aria-label': label },
  });
  const repeat = (): void => {
    // Firing disables the button, which can swallow the release event.
    if (node.disabled) return;
    step();
    timer = window.setTimeout(repeat, HOLD_INTERVAL_MS);
  };
  node.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    stop();
    step();
    timer = window.setTimeout(repeat, HOLD_DELAY_MS);
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
    node.addEventListener(type, stop);
  }
  node.addEventListener('contextmenu', (event) => event.preventDefault());
  // Keyboards and screen readers click without a pointer press.
  node.addEventListener('click', (event) => {
    if (event.detail === 0) step();
  });
  return node;
}

function format(value: number, spec: SliderSpec): string {
  return `${Math.round(value)}${spec.unit}`;
}
