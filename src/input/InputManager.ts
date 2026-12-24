/**
 * Unified pointer/keyboard input (stage 1, T1.16–T1.17).
 *
 * Emits high-level gestures from the Pointer Events API (one code path for
 * mouse + touch + pen):
 * - `drag(dx, dy)`   — single-pointer movement delta in CSS pixels
 * - `pinch(scale)`   — ratio of two-pointer distance change, per move event
 * - `wheel(delta)`   — normalised wheel delta in pixels (down = positive)
 * - `tap(x, y)`      — quick, near-stationary pointer release
 * - `key`            — mapped keyboard codes (Space, arrows, Escape, R, 1–6)
 *
 * Page scroll/zoom gestures are blocked on the canvas (touch-action: none,
 * wheel/contextmenu preventDefault, iOS legacy gesture events).
 */

export type InputKeyCode =
  | 'Space'
  | 'ArrowLeft'
  | 'ArrowRight'
  | 'ArrowUp'
  | 'ArrowDown'
  | 'Escape'
  | 'KeyR'
  | `Digit${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`;

export interface InputHandlers {
  onDrag?: (dx: number, dy: number) => void;
  onPinch?: (scale: number) => void;
  onWheel?: (delta: number) => void;
  onTap?: (x: number, y: number) => void;
  /** Return true if the key was used, to stop the page acting on it too. */
  onKeyDown?: (key: InputKeyCode) => boolean;
}

const TAP_MOVE_THRESHOLD_PX = 10;
const TAP_MAX_DURATION_MS = 300;

const INPUT_KEYS: ReadonlySet<string> = new Set([
  'Space',
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Escape',
  'KeyR',
  'Digit1',
  'Digit2',
  'Digit3',
  'Digit4',
  'Digit5',
  'Digit6',
  'Digit7',
  'Digit8',
  'Digit9',
  'Digit0',
]);

interface TrackedPointer {
  x: number;
  y: number;
}

interface PressStart {
  x: number;
  y: number;
  timeMs: number;
  movedPx: number;
}

export class InputManager {
  private readonly pointers = new Map<number, TrackedPointer>();
  private pinchPreviousDistance = 0;
  private pressStart: PressStart | null = null;

  private readonly element: HTMLElement;
  private readonly handlers: InputHandlers;

  constructor(element: HTMLElement, handlers: InputHandlers) {
    this.element = element;
    this.handlers = handlers;

    // Block page scroll/zoom gestures on the canvas (T1.17).
    element.style.touchAction = 'none';
    element.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerCancel);
    element.addEventListener('wheel', this.onWheel, { passive: false });
    element.addEventListener('contextmenu', this.onContextMenu);
    // iOS Safari fires legacy gesture events for multi-touch; blocking them
    // stops the page zooming while the player pinches the canvas.
    element.addEventListener('gesturestart', this.preventDefault);
    element.addEventListener('gesturechange', this.preventDefault);
    window.addEventListener('keydown', this.onKeyDown);
  }

  dispose(): void {
    this.element.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerCancel);
    this.element.removeEventListener('wheel', this.onWheel);
    this.element.removeEventListener('contextmenu', this.onContextMenu);
    this.element.removeEventListener('gesturestart', this.preventDefault);
    this.element.removeEventListener('gesturechange', this.preventDefault);
    window.removeEventListener('keydown', this.onKeyDown);
    this.pointers.clear();
    this.pressStart = null;
  }

  private onPointerDown = (event: PointerEvent): void => {
    this.pointers.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
    });
    if (this.pointers.size === 1) {
      this.pressStart = {
        x: event.clientX,
        y: event.clientY,
        timeMs: performance.now(),
        movedPx: 0,
      };
    } else if (this.pointers.size === 2) {
      this.pinchPreviousDistance = this.pointerDistance();
      this.pressStart = null; // a pinch is never a tap
    }
  };

  private onPointerMove = (event: PointerEvent): void => {
    const pointer = this.pointers.get(event.pointerId);
    if (pointer === undefined) return;

    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    pointer.x = event.clientX;
    pointer.y = event.clientY;

    if (this.pointers.size === 1) {
      if (this.pressStart !== null) {
        this.pressStart.movedPx += Math.abs(dx) + Math.abs(dy);
      }
      this.handlers.onDrag?.(dx, dy);
    } else if (this.pointers.size === 2) {
      const distance = this.pointerDistance();
      if (this.pinchPreviousDistance > 0 && distance > 0) {
        this.handlers.onPinch?.(distance / this.pinchPreviousDistance);
      }
      this.pinchPreviousDistance = distance;
    }
  };

  private onPointerUp = (event: PointerEvent): void => {
    const wasTracked = this.pointers.delete(event.pointerId);
    if (!wasTracked) return;

    if (
      this.pressStart !== null &&
      this.pointers.size === 0 &&
      this.pressStart.movedPx <= TAP_MOVE_THRESHOLD_PX &&
      performance.now() - this.pressStart.timeMs <= TAP_MAX_DURATION_MS
    ) {
      this.handlers.onTap?.(event.clientX, event.clientY);
    }
    if (this.pointers.size < 2) this.pinchPreviousDistance = 0;
    if (this.pointers.size === 0) this.pressStart = null;
  };

  private onPointerCancel = (event: PointerEvent): void => {
    this.pointers.delete(event.pointerId);
    if (this.pointers.size < 2) this.pinchPreviousDistance = 0;
    if (this.pointers.size === 0) this.pressStart = null;
  };

  private onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    // Normalise deltaMode: 0 = pixels, 1 = lines (~16 px), 2 = pages.
    const perUnit =
      event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 400 : 1;
    this.handlers.onWheel?.(event.deltaY * perUnit);
  };

  private onKeyDown = (event: KeyboardEvent): void => {
    if (!INPUT_KEYS.has(event.code)) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return; // shortcuts
    const used = this.handlers.onKeyDown?.(event.code as InputKeyCode);
    if (used === true) event.preventDefault();
  };

  private onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  private preventDefault = (event: Event): void => {
    event.preventDefault();
  };

  private pointerDistance(): number {
    const points = [...this.pointers.values()];
    if (points.length < 2) return 0;
    const first = points[0];
    const second = points[1];
    if (first === undefined || second === undefined) return 0;
    return Math.hypot(first.x - second.x, first.y - second.y);
  }
}
