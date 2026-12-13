import { describe, expect, it } from 'vitest';
import { averageOffsetMs, tapError } from '../src/game/calibration';
import {
  actionForKey,
  DEFAULT_GAMEPAD_MAPPING,
  DEFAULT_KEYBOARD_MAPPING,
  describeBinding,
  describeKey,
  detectBinding,
  isActive,
  isGamepadMapping,
  isKeyboardMapping,
  rebindKey,
  rebindPad,
  type PadState,
} from '../src/input/mapping';

const pad = (pressed: number[] = [], axes: number[] = [0, 0]): PadState => ({
  buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: pressed.includes(i) })),
  axes,
});

describe('calibration', () => {
  it('measures the signed distance to the nearest beat', () => {
    expect(tapError(10.65, 10, 0.6)).toBeCloseTo(0.05);
    expect(tapError(11.15, 10, 0.6)).toBeCloseTo(-0.05);
  });

  it('averages taps and drops outliers', () => {
    expect(averageOffsetMs([0.1, 0.1])).toBeNull();
    expect(averageOffsetMs([0.09, 0.1, 0.11, 0.1, 0.09, 0.11, 0.1, -0.25])).toBe(100);
  });
});

describe('gamepad mapping', () => {
  it('detects a newly pressed button, ignoring ones already held', () => {
    expect(detectBinding(pad([2]), pad([2, 7]))).toEqual({ type: 'button', index: 7 });
    expect(detectBinding(pad([2]), pad([2]))).toBeNull();
  });

  it('handles hat switches reported as an axis', () => {
    const binding = detectBinding(pad([], [0, 1.29]), pad([], [0, -0.43]))!;
    expect(binding).toEqual({ type: 'axis', index: 1, value: -0.43 });
    expect(isActive(binding, pad([], [0, -0.43]))).toBe(true);
    expect(isActive(binding, pad([], [0, -1]))).toBe(false);
  });

  it('validates stored mappings', () => {
    expect(isGamepadMapping(DEFAULT_GAMEPAD_MAPPING)).toBe(true);
    expect(isGamepadMapping({ green: { type: 'button', index: 0 } })).toBe(false);
    expect(isGamepadMapping(null)).toBe(false);
  });
});

describe('rebinding', () => {
  it('swaps a gamepad button with the action that had it', () => {
    const next = rebindPad(DEFAULT_GAMEPAD_MAPPING, 'green', { type: 'button', index: 1 });
    expect(next.green).toEqual({ type: 'button', index: 1 });
    expect(next.red).toEqual(DEFAULT_GAMEPAD_MAPPING.green);
    expect(DEFAULT_GAMEPAD_MAPPING.green).toEqual({ type: 'button', index: 0 });
  });

  it('moves a key to its new action, keeping every action bound', () => {
    const next = rebindKey(DEFAULT_KEYBOARD_MAPPING, 'green', 'KeyS');
    expect(next.green).toEqual(['KeyS']);
    expect(next.red).toEqual(['KeyA']);
    const strum = rebindKey(DEFAULT_KEYBOARD_MAPPING, 'strumUp', 'Enter');
    expect(strum.strumDown).toEqual(['ArrowDown', 'NumpadEnter']);
    expect(DEFAULT_KEYBOARD_MAPPING.strumDown).toContain('Enter');
  });

  it('looks keys up, with Escape always pausing', () => {
    const next = rebindKey(DEFAULT_KEYBOARD_MAPPING, 'pause', 'KeyP');
    expect(actionForKey(next, 'KeyP')).toBe('pause');
    expect(actionForKey(next, 'Escape')).toBe('pause');
    expect(actionForKey(next, 'KeyZ')).toBeUndefined();
  });

  it('names keys and validates stored keyboard mappings', () => {
    expect(describeKey('KeyJ')).toBe('J');
    expect(describeKey('ArrowUp')).toBe('↑');
    expect(describeBinding({ type: 'button', index: 4 }, true)).toBe('LB (4)');
    expect(isKeyboardMapping(DEFAULT_KEYBOARD_MAPPING)).toBe(true);
    expect(isKeyboardMapping({ ...DEFAULT_KEYBOARD_MAPPING, green: [] })).toBe(false);
  });
});
