import { describe, expect, it } from 'vitest';
import { BOO_STREAK, Crowd } from '../src/game/crowd';
import type { JudgeEvent } from '../src/game/judge';

const miss: JudgeEvent = { type: 'miss', index: 0 };
const hit: JudgeEvent = { type: 'hit', index: 0, rating: 'good', delta: 0 };
const misses = (count: number) => Array<JudgeEvent>(count).fill(miss);

describe('Crowd', () => {
  it('boos only after a run of mistakes', () => {
    const crowd = new Crowd();
    expect(crowd.react(misses(BOO_STREAK - 1), 0)).toBe(false);
    expect(crowd.react([{ type: 'overstrum' }], 1)).toBe(true);
  });

  it('starts counting again after a hit', () => {
    const crowd = new Crowd();
    expect(crowd.react([...misses(BOO_STREAK - 1), hit, miss], 0)).toBe(false);
  });

  it('waits before booing again, except on failure', () => {
    const crowd = new Crowd();
    expect(crowd.react(misses(BOO_STREAK), 0)).toBe(true);
    expect(crowd.react(misses(BOO_STREAK), 1)).toBe(false);
    expect(crowd.react([{ type: 'fail' }], 2)).toBe(true);
    expect(crowd.react(misses(BOO_STREAK), 20)).toBe(true);
  });
});
