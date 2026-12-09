import { ACTIONS, isActive, type Action, type GamepadMapping, type PadState } from './mapping';

export interface ActionEvent {
  action: Action;
  down: boolean;
  source: 'key' | 'pad' | 'touch';
}

const KEYS: Record<string, Action> = {
  KeyA: 'green',
  KeyS: 'red',
  KeyD: 'yellow',
  KeyF: 'blue',
  KeyG: 'orange',
  ArrowUp: 'strumUp',
  ArrowDown: 'strumDown',
  Enter: 'strumDown',
  NumpadEnter: 'strumDown',
  Escape: 'pause',
  Space: 'power',
  ShiftRight: 'power',
};

export function connectedPads(): Gamepad[] {
  return [...(navigator.getGamepads?.() ?? [])].filter((pad): pad is Gamepad => pad !== null && pad.connected);
}

/** Turns keyboard events and gamepad polling into one stream of action presses and releases. */
export class Input {
  /** While false, keys keep their normal browser behaviour (menus). */
  capture = false;
  private listeners = new Set<(event: ActionEvent) => void>();
  private padHeld = new Set<Action>();
  private keysHeld = new Map<string, Action>();

  constructor(private mapping: () => GamepadMapping) {
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('blur', () => this.releaseKeys());
  }

  subscribe(listener: (event: ActionEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Call once per frame: the Gamepad API has no events for buttons. */
  poll(): void {
    const pads: PadState[] = connectedPads();
    const mapping = this.mapping();
    // Frets come first in ACTIONS, so a fret and strum seen in the same frame apply in that order.
    for (const action of ACTIONS) {
      const down = pads.some((pad) => isActive(mapping[action], pad));
      if (down === this.padHeld.has(action)) continue;
      if (down) this.padHeld.add(action);
      else this.padHeld.delete(action);
      this.emit({ action, down, source: 'pad' });
    }
  }

  /** On-screen buttons come in here. */
  press(action: Action, down: boolean, source: ActionEvent['source']): void {
    this.emit({ action, down, source });
  }

  private onKey(event: KeyboardEvent, down: boolean): void {
    const action = KEYS[event.code];
    if (!action) return;
    if (this.capture) event.preventDefault();
    if (down) {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      this.keysHeld.set(event.code, action);
    } else if (!this.keysHeld.delete(event.code)) return;
    this.emit({ action, down, source: 'key' });
  }

  private releaseKeys(): void {
    for (const action of this.keysHeld.values()) this.emit({ action, down: false, source: 'key' });
    this.keysHeld.clear();
  }

  private emit(event: ActionEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }
}
