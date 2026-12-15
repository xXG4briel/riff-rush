import { tr } from '../i18n';

export const ACTIONS = ['green', 'red', 'yellow', 'blue', 'orange', 'strumUp', 'strumDown', 'pause', 'power'] as const;
export type Action = (typeof ACTIONS)[number];

export const FRET_ACTIONS: readonly Action[] = ACTIONS.slice(0, 5);

/** Read in the current language each time. */
export const ACTION_LABELS: Record<Action, string> = {
  get green() { return tr('Green fret', 'Traste verde'); },
  get red() { return tr('Red fret', 'Traste vermelho'); },
  get yellow() { return tr('Yellow fret', 'Traste amarelo'); },
  get blue() { return tr('Blue fret', 'Traste azul'); },
  get orange() { return tr('Orange fret', 'Traste laranja'); },
  get strumUp() { return tr('Strum up', 'Palhetada ↑'); },
  get strumDown() { return tr('Strum down', 'Palhetada ↓'); },
  get pause() { return tr('Pause', 'Pausa'); },
  get power() { return 'Star Power'; },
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
  /** When the pad's state last changed (performance.now() ms), as the Gamepad API reports it. */
  timestamp?: number;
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

/** Button names on the browser's "standard" gamepad layout (Xbox-style labels). */
const STANDARD_BUTTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Select', 'Start', 'L3', 'R3', 'D-pad ↑', 'D-pad ↓', 'D-pad ←', 'D-pad →', 'Home'];

/** `standard`: the pad reports the standard layout, so buttons can be named. */
export function describeBinding(binding: Binding, standard = false): string {
  if (binding.type === 'button') {
    const name = standard ? STANDARD_BUTTONS[binding.index] : undefined;
    return name ? `${name} (${binding.index})` : `Button ${binding.index}`;
  }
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

/** Keyboard codes (`KeyboardEvent.code`) per action. Escape always pauses as well, so menus stay escapable. */
export type KeyboardMapping = Record<Action, string[]>;

export const DEFAULT_KEYBOARD_MAPPING: KeyboardMapping = {
  green: ['KeyA'],
  red: ['KeyS'],
  yellow: ['KeyD'],
  blue: ['KeyF'],
  orange: ['KeyG'],
  strumUp: ['ArrowUp'],
  strumDown: ['ArrowDown', 'Enter', 'NumpadEnter'],
  pause: ['Escape'],
  power: ['Space', 'ShiftRight'],
};

export function copyKeyboardMapping(mapping: KeyboardMapping): KeyboardMapping {
  return Object.fromEntries(ACTIONS.map((action) => [action, [...mapping[action]]])) as KeyboardMapping;
}

export function actionForKey(mapping: KeyboardMapping, code: string): Action | undefined {
  if (code === 'Escape') return 'pause';
  return ACTIONS.find((action) => mapping[action].includes(code));
}

/** Gives `code` to `action` alone; an action left without keys takes the ones `action` had. */
export function rebindKey(mapping: KeyboardMapping, action: Action, code: string): KeyboardMapping {
  const next = copyKeyboardMapping(mapping);
  const previous = next[action];
  for (const other of ACTIONS) {
    if (other === action || !next[other].includes(code)) continue;
    next[other] = next[other].filter((c) => c !== code);
    if (next[other].length === 0) next[other] = previous.filter((c) => c !== code);
  }
  next[action] = [code];
  return next;
}

/** Gives `binding` to `action`; whoever had it takes the binding `action` had. */
export function rebindPad(mapping: GamepadMapping, action: Action, binding: Binding): GamepadMapping {
  const next = { ...mapping };
  for (const other of ACTIONS) if (other !== action && sameBinding(next[other], binding)) next[other] = next[action];
  next[action] = binding;
  return next;
}

const KEY_NAMES: Record<string, string> = {
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Space: 'Space',
  Enter: 'Enter',
  NumpadEnter: 'Num Enter',
  ShiftLeft: 'L Shift',
  ShiftRight: 'R Shift',
  ControlLeft: 'L Ctrl',
  ControlRight: 'R Ctrl',
  AltLeft: 'L Alt',
  AltRight: 'R Alt',
  Escape: 'Esc',
  Backspace: 'Backspace',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  BracketLeft: '[',
  BracketRight: ']',
  Minus: '-',
  Equal: '=',
  Backquote: '`',
};

export function describeKey(code: string): string {
  if (KEY_NAMES[code]) return KEY_NAMES[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
}

export function describeKeys(codes: readonly string[]): string {
  return codes.map(describeKey).join(' / ');
}

export function isKeyboardMapping(value: unknown): value is KeyboardMapping {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return ACTIONS.every((action) => {
    const keys = record[action];
    return Array.isArray(keys) && keys.length > 0 && keys.every((k) => typeof k === 'string' && k.length > 0);
  });
}
