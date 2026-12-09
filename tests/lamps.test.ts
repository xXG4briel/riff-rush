import { describe, expect, it } from 'vitest';
import { LampCharge, lampsLit, levelsFor, starLevels } from '../src/ui/lamps';

describe('lampsLit', () => {
  it('starts dark and lights the rail one bulb at a time up to 2x (10 hits)', () => {
    expect(lampsLit(0)).toMatchObject({ rail: 0, row: 0 });
    expect(lampsLit(3)).toMatchObject({ rail: 1, row: 0 });
    expect(lampsLit(7)).toMatchObject({ rail: 2, row: 0 });
    expect(lampsLit(10)).toMatchObject({ rail: 4, row: 0 });
  });

  it('lights the row after 2x, last bulb first, until every bulb is on at 4x', () => {
    expect(lampsLit(14)).toMatchObject({ rail: 4, row: 0 });
    expect(lampsLit(15)).toMatchObject({ rail: 4, row: 1 });
    expect(lampsLit(25)).toMatchObject({ rail: 4, row: 3 });
    expect(lampsLit(30)).toMatchObject({ rail: 4, row: 4 });
  });

  it('is not purple before 4x, then brightens the rail and then the row', () => {
    expect(lampsLit(30).railViolet).toEqual([0, 0, 0, 0]);
    expect(lampsLit(31.25).railViolet[0]).toBeCloseTo(0.5);
    expect(lampsLit(32.5).railViolet).toEqual([1, 0, 0, 0]);
    expect(lampsLit(40).railViolet).toEqual([1, 1, 1, 1]);
    expect(lampsLit(40).rowViolet).toEqual([0, 0, 0, 0]);
    // The row's last bulb goes first.
    expect(lampsLit(42.5).rowViolet).toEqual([0, 0, 0, 1]);
    expect(lampsLit(99).rowViolet).toEqual([1, 1, 1, 1]);
  });
});

describe('LampCharge', () => {
  it('grows with hits and a mistake only takes a few off', () => {
    const charge = new LampCharge();
    for (let i = 0; i < 12; i++) charge.hit();
    charge.mistake();
    expect(charge.value).toBe(7);
    expect(lampsLit(charge.value).rail).toBe(2);
  });

  it('stops at the point where every bulb is purple, so a mistake still shows', () => {
    const charge = new LampCharge();
    for (let i = 0; i < 200; i++) charge.hit();
    charge.mistake();
    expect(lampsLit(charge.value).rowViolet).not.toEqual([1, 1, 1, 1]);
  });

  it('never goes below zero', () => {
    const charge = new LampCharge();
    charge.hit();
    charge.mistake();
    expect(charge.value).toBe(0);
  });
});

describe('starLevels', () => {
  it('lights all eight bulbs at full energy', () => {
    expect(starLevels(1)).toEqual({ rail: [1, 1, 1, 1], row: [1, 1, 1, 1] });
  });

  it('puts out the row first, left to right, then the rail from the far bulb', () => {
    expect(starLevels(7 / 8).row).toEqual([0, 1, 1, 1]);
    expect(starLevels(0.5)).toEqual({ rail: [1, 1, 1, 1], row: [0, 0, 0, 0] });
    expect(starLevels(3 / 8).rail).toEqual([1, 1, 1, 0]);
    expect(starLevels(0)).toEqual({ rail: [0, 0, 0, 0], row: [0, 0, 0, 0] });
  });

  it('dims a bulb gradually while it is the one going out', () => {
    expect(starLevels(0.5 - 1 / 16).rail[3]).toBeCloseTo(0.5);
  });
});

describe('levelsFor', () => {
  it('fills the rail from the nearest bulb and the row from its last', () => {
    expect(levelsFor('rail', 2)).toEqual([1, 1, 0, 0]);
    expect(levelsFor('row', 2)).toEqual([0, 0, 1, 1]);
  });
});
