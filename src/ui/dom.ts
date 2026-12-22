/** Tiny DOM builder (decision D1: no UI framework). Text is never HTML. */
export interface ElementOptions {
  className?: string;
  text?: string;
  onClick?: () => void;
  disabled?: boolean;
  attrs?: Record<string, string>;
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: ElementOptions = {},
  children: readonly (Node | null)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (options.className !== undefined) node.className = options.className;
  if (options.text !== undefined) node.textContent = options.text;
  for (const [name, value] of Object.entries(options.attrs ?? {})) {
    node.setAttribute(name, value);
  }
  if (options.onClick !== undefined) {
    node.addEventListener('click', options.onClick);
  }
  if (options.disabled === true) node.setAttribute('disabled', '');
  node.append(...children.filter((child) => child !== null));
  return node;
}

export function button(
  text: string,
  onClick: () => void,
  options: Omit<ElementOptions, 'text' | 'onClick'> = {},
): HTMLButtonElement {
  return el('button', { ...options, text, onClick });
}

/** Star rating with a text equivalent for screen readers. */
export function stars(earned: number, animated = false): HTMLElement {
  const row = el('span', {
    className: animated ? 'stars stars-animated' : 'stars',
    attrs: { role: 'img', 'aria-label': `${earned} of 3 stars` },
  });
  for (let i = 0; i < 3; i += 1) {
    row.append(el('span', { className: i < earned ? 'on' : '', text: '★' }));
  }
  return row;
}

export function formatTime(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** "1 shot", "2 shots". */
export function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? '' : 's'}`;
}
