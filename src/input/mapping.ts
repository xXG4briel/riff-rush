export const ACTIONS = ['green', 'red', 'yellow', 'blue', 'orange', 'strumUp', 'strumDown', 'pause', 'power'] as const;
export type Action = (typeof ACTIONS)[number];

export const FRET_ACTIONS: readonly Action[] = ACTIONS.slice(0, 5);

export const ACTION_LABELS: Record<Action, string> = {
  green: 'Green fret',
  red: 'Red fret',
  yellow: 'Yellow fret',
  blue: 'Blue fret',
  orange: 'Orange fret',
  strumUp: 'Strum up',
  strumDown: 'Strum down',
  pause: 'Pause',
  power: 'Star Power',
};

export type Binding = { type: 'button'; index: number } | { type: 'axis'; index: number; value: number };
export type GamepadMapping = Record<Action, Binding>;

const button = (index: number): Binding => ({ type: 'button', index });

/** "Standard" gamepad layout. Guitars usually need to be remapped. */
export const DEFAULT_GAMEPAD_MAPPING: GamepadMapping = {
  green: button(0),
  red: button(1),
  yellow: button(3),
  blue: button(2),
  orange: button(4),
  strumUp: button(12),
  strumDown: button(13),
  pause: button(9),
  power: button(5),
};

/** The parts of a `Gamepad` that input handling needs. */
export interface PadState {
  buttons: readonly { pressed: boolean }[];
  axes: readonly number[];
}

export function isActive(binding: Binding, pad: PadState): boolean {
  if (binding.type === 'button') return pad.buttons[binding.index]?.pressed ?? false;
  const value = pad.axes[binding.index];
  if (value === undefined) return false;
  // Full deflections accept a range; intermediate values (hat switches) must match closely.
  if (Math.abs(binding.value) >= 0.9) return value * Math.sign(binding.value) > 0.6;
  return Math.abs(value - binding.value) < 0.1;
}

/** Finds a control that is active now but was not in the baseline snapshot. */
export function detectBinding(baseline: PadState, pad: PadState): Binding | null {
  for (let i = 0; i < pad.buttons.length; i++) {
    if (pad.buttons[i]!.pressed && !baseline.buttons[i]?.pressed) return button(i);
  }
  for (let i = 0; i < pad.axes.length; i++) {
    const value = pad.axes[i]!;
    if (Math.abs(value - (baseline.axes[i] ?? 0)) > 0.5) return { type: 'axis', index: i, value };
  }
  return null;
}

export function sameBinding(a: Binding, b: Binding): boolean {
  if (a.type !== b.type || a.index !== b.index) return false;
  return a.type === 'button' || (b.type === 'axis' && Math.abs(a.value - b.value) < 0.1);
}

export function describeBinding(binding: Binding): string {
  if (binding.type === 'button') return `Button ${binding.index}`;
  return `Axis ${binding.index} (${binding.value > 0 ? '+' : ''}${binding.value.toFixed(2)})`;
}

export function isGamepadMapping(value: unknown): value is GamepadMapping {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, Partial<{ type: string; index: number; value: number }> | undefined>;
  return ACTIONS.every((action) => {
    const b = record[action];
    if (!b || !Number.isInteger(b.index)) return false;
    return b.type === 'button' || (b.type === 'axis' && Number.isFinite(b.value));
  });
}
