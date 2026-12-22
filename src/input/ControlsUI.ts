/**
 * Minimal aim/fire controls overlay (stage 2, T2.11–T2.12; spec §16).
 *
 * Touch-first: every target is ≥ 44 px and the layout works in landscape
 * phone. Sliders bind live to the trebuchet's aim config — `onAimChange`
 * fires on every `input` event so the trajectory preview updates instantly.
 * The counterweight slider is shown but locked until Stage 4 (plan T2.11).
 * The FIRE button triggers `onFire`; the Space key is handled globally in
 * main.ts and calls the same callback.
 */
import type { TrebuchetConfig } from '../game/Trebuchet';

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
  locked?: boolean;
}

const SLIDER_SPECS: readonly SliderSpec[] = [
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
    locked: true,
  },
];

const STYLE_ID = 'controls-ui-style';

const CSS = `
#controls-ui {
  position: fixed;
  left: 50%;
  bottom: max(10px, env(safe-area-inset-bottom));
  transform: translateX(-50%);
  z-index: 20;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 16px;
  padding: 10px 16px;
  background: rgba(20, 22, 26, 0.78);
  border-radius: 10px;
  font-family: system-ui, sans-serif;
  color: #e8eaed;
  user-select: none;
  -webkit-user-select: none;
  max-width: calc(100vw - 20px);
}
#controls-ui .cue-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 140px;
}
#controls-ui .cue-label {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 12px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: #aab2bd;
}
#controls-ui .cue-val {
  color: #e8eaed;
  font-variant-numeric: tabular-nums;
}
#controls-ui input[type='range'] {
  -webkit-appearance: none;
  appearance: none;
  width: 150px;
  height: 44px; /* 44 px touch target (T2.12) */
  background: transparent;
  cursor: pointer;
  touch-action: none;
}
#controls-ui input[type='range']::-webkit-slider-runnable-track {
  height: 6px;
  border-radius: 3px;
  background: #4a5160;
}
#controls-ui input[type='range']::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 26px;
  height: 26px;
  margin-top: -10px;
  border-radius: 50%;
  background: #f0a030;
  border: none;
}
#controls-ui input[type='range']::-moz-range-track {
  height: 6px;
  border-radius: 3px;
  background: #4a5160;
}
#controls-ui input[type='range']::-moz-range-thumb {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: #f0a030;
  border: none;
}
#controls-ui input[type='range']:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}
#controls-ui .cue-locked {
  font-size: 10px;
  color: #7d8590;
}
#controls-ui .cue-fire {
  min-width: 112px;
  min-height: 48px; /* 44 px+ touch target (T2.12) */
  border: none;
  border-radius: 8px;
  background: #d64545;
  color: #fff;
  font-size: 16px;
  font-weight: 700;
  letter-spacing: 0.08em;
  cursor: pointer;
  touch-action: manipulation;
}
#controls-ui .cue-fire:active {
  background: #b83636;
}
#controls-ui .cue-fire:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
`;

interface SliderRef {
  input: HTMLInputElement;
  valueEl: HTMLSpanElement;
  spec: SliderSpec;
}

export class ControlsUI {
  private readonly root: HTMLDivElement;
  private readonly options: ControlsUIOptions;
  private readonly sliders = new Map<keyof TrebuchetConfig, SliderRef>();
  private readonly fireButton: HTMLButtonElement;

  constructor(options: ControlsUIOptions, initial: TrebuchetConfig) {
    this.options = options;
    this.root = document.createElement('div');
    this.root.id = 'controls-ui';
    injectStyle();

    for (const spec of SLIDER_SPECS) {
      const group = document.createElement('div');
      group.className = 'cue-group';

      const label = document.createElement('div');
      label.className = 'cue-label';
      const name = document.createElement('span');
      name.textContent = spec.label;
      const valueEl = document.createElement('span');
      valueEl.className = 'cue-val';
      valueEl.textContent = formatValue(initial[spec.key], spec);
      label.append(name, valueEl);

      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(spec.min);
      input.max = String(spec.max);
      input.step = String(spec.step);
      input.value = String(initial[spec.key]);
      input.setAttribute('aria-label', spec.label);
      if (spec.locked === true) {
        input.disabled = true;
        input.title = 'Unlocks in Stage 4';
      }
      input.addEventListener('input', () => {
        valueEl.textContent = formatValue(input.valueAsNumber, spec);
        this.options.onAimChange({ [spec.key]: input.valueAsNumber });
      });

      group.append(label, input);
      if (spec.locked === true) {
        const lock = document.createElement('div');
        lock.className = 'cue-locked';
        lock.textContent = 'locked — Stage 4';
        group.append(lock);
      }

      this.root.append(group);
      this.sliders.set(spec.key, { input, valueEl, spec });
    }

    this.fireButton = document.createElement('button');
    this.fireButton.className = 'cue-fire';
    this.fireButton.textContent = 'FIRE';
    this.fireButton.addEventListener('click', () => this.options.onFire());
    this.root.append(this.fireButton);

    document.body.appendChild(this.root);
  }

  /** Push a config into the sliders (e.g. after a keyboard nudge). No events fire. */
  syncFromConfig(config: TrebuchetConfig): void {
    for (const [key, ref] of this.sliders) {
      ref.input.value = String(config[key]);
      ref.valueEl.textContent = formatValue(config[key], ref.spec);
    }
  }

  /** Enable/disable aim sliders + FIRE (disabled during flight). */
  setAimEnabled(enabled: boolean): void {
    for (const ref of this.sliders.values()) {
      ref.input.disabled = ref.spec.locked === true || !enabled;
    }
    this.fireButton.disabled = !enabled;
  }

  dispose(): void {
    this.root.remove();
  }
}

function formatValue(value: number, spec: SliderSpec): string {
  return `${Math.round(value)}${spec.unit}`;
}

function injectStyle(): void {
  if (document.getElementById(STYLE_ID) !== null) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  document.head.appendChild(style);
}