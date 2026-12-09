// Game Boy style touch controls: the phone lies on its side, the highway sits in the
// middle and the thumbs rest on the colored frets (three on the left, two on the right).
import type { Input } from '../input/input';
import type { Action } from '../input/mapping';
import { h } from './dom';

export const isTouchDevice = (): boolean => window.matchMedia('(pointer: coarse)').matches;

const FRETS: { action: Action; label: string; color: string }[] = [
  { action: 'green', label: 'A', color: '#2cff7a' },
  { action: 'red', label: 'S', color: '#ff2d55' },
  { action: 'yellow', label: 'D', color: '#ffe53b' },
  { action: 'blue', label: 'F', color: '#2ec5ff' },
  { action: 'orange', label: 'G', color: '#ff8a1f' },
];

export interface Touchpad {
  element: HTMLElement;
  /** Lifts every finger, e.g. when the game pauses. */
  release(): void;
}

/** Each button follows its own finger, so chords (several buttons at once) work. */
export function createTouchpad(input: Input, { strum }: { strum: boolean }): Touchpad {
  const down = new Set<HTMLElement>();
  const buzz = () => navigator.vibrate?.(8);

  function control(action: Action, className: string, label: string, color?: string): HTMLElement {
    const element = h('button', { type: 'button', className: `pad ${className}`, textContent: label });
    if (color) element.style.setProperty('--c', color);
    element.setAttribute('aria-label', action);
    const press = (pressed: boolean) => {
      if (pressed === down.has(element)) return;
      if (pressed) {
        down.add(element);
        buzz();
      } else down.delete(element);
      element.classList.toggle('held', pressed);
      input.press(action, pressed, 'touch');
    };
    element.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      element.setPointerCapture(event.pointerId);
      press(true);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) element.addEventListener(type, () => press(false));
    element.addEventListener('contextmenu', (event) => event.preventDefault());
    return element;
  }

  const fret = (index: number) => control(FRETS[index]!.action, `fret f${index}`, FRETS[index]!.label, FRETS[index]!.color);

  const element = h(
    'div',
    { className: 'touchpad' },
    h('div', { className: 'side left' }, fret(0), fret(1), fret(2)),
    h(
      'div',
      { className: 'side right' },
      fret(3),
      fret(4),
      ...(strum ? [control('strumDown', 'strum', 'STRUM')] : []),
      control('power', 'power-btn', '★'),
    ),
    control('pause', 'pause-btn', '❚❚'),
  );

  return {
    element,
    release() {
      for (const pad of [...down]) pad.dispatchEvent(new PointerEvent('pointercancel'));
    },
  };
}
