import { ACTIONS, actionForKey, isActive, type Action, type GamepadMapping, type KeyboardMapping, type PadState } from './mapping';

export interface ActionEvent {
  action: Action;
  down: boolean;
  source: 'key' | 'pad' | 'touch';
  /** When the button actually went down or up (performance.now() ms), if known: the game may handle it a frame later. */
  at?: number;
}

/** A device timestamp older than this is not trusted (stale or on another clock). */
const MAX_INPUT_AGE = 100;
/** A timestamp from the event, or undefined when it is missing or not believable. */
function stamp(time: number | undefined): number | undefined {
  if (!time) return undefined;
  const age = performance.now() - time;
  return age >= 0 && age <= MAX_INPUT_AGE ? time : undefined;
}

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

  constructor(
    private mapping: () => GamepadMapping,
    private keys: () => KeyboardMapping,
  ) {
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
      const active = pads.filter((pad) => isActive(mapping[action], pad));
      const down = active.length > 0;
      if (down === this.padHeld.has(action)) continue;
      if (down) this.padHeld.add(action);
      else this.padHeld.delete(action);
      // Polled once a frame: the pad's own timestamp says when the button really changed.
      const changed = (down ? active : pads).reduce((latest, pad) => Math.max(latest, pad.timestamp ?? 0), 0);
      this.emit({ action, down, source: 'pad', at: stamp(changed) });
    }
  }

  /** On-screen buttons come in here. */
  press(action: Action, down: boolean, source: ActionEvent['source']): void {
    this.emit({ action, down, source });
  }

  private onKey(event: KeyboardEvent, down: boolean): void {
    // A release goes to the action its press went to, even if the mapping changed in between.
    const action = down ? actionForKey(this.keys(), event.code) : this.keysHeld.get(event.code);
    if (!action) return;
    if (this.capture) event.preventDefault();
    if (down) {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      this.keysHeld.set(event.code, action);
    } else this.keysHeld.delete(event.code);
    this.emit({ action, down, source: 'key', at: stamp(event.timeStamp) });
  }

  private releaseKeys(): void {
    for (const action of this.keysHeld.values()) this.emit({ action, down: false, source: 'key' });
    this.keysHeld.clear();
  }

  private emit(event: ActionEvent): void {
    for (const listener of [...this.listeners]) listener(event);
  }
}
