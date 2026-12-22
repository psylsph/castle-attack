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
  feature?: TrebuchetFeature;
}

const SLIDERS: readonly SliderSpec[] = [
  { key: 'pullbackDeg', label: 'Power', min: 0, max: 180, step: 1, unit: '°' },
  {
    key: 'releaseAngleDeg',
    label: 'Release',
    min: -30,
    max: 30,
    step: 1,
    unit: '°',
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

export class ControlsUI {
  private readonly sliders: {
    spec: SliderSpec;
    group: HTMLElement;
    input: HTMLInputElement;
    output: HTMLOutputElement;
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
      input.addEventListener('input', () => {
        output.textContent = format(input.valueAsNumber, spec);
        options.onAimChange({ [spec.key]: input.valueAsNumber });
      });
      const group = el('div', { className: 'aim-slider' }, [
        el('div', { className: 'aim-label' }, [
          el('span', { text: spec.label }),
          spec.key === 'pullbackDeg' ? this.suggestion : null,
          output,
        ]),
        input,
      ]);
      return { spec, group, input, output };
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
    for (const { input } of this.sliders) input.disabled = !enabled;
    this.fireButton.disabled = !enabled;
  }
}

function format(value: number, spec: SliderSpec): string {
  return `${Math.round(value)}${spec.unit}`;
}
