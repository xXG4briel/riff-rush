import { describe, expect, it } from 'vitest';
import type { Note } from '../src/chart/types';
import { fretsMatch, Judge, multiplierFor, rate, tapMatches } from '../src/game/judge';

const note = (time: number, mask = 1, duration = 0, beats = 0): Note => ({ time, mask, duration, beats });
const series = (count: number) => Array.from({ length: count }, (_, i) => note(1 + i));

function play(judge: Judge, time: number, ...lanes: number[]) {
  for (const lane of lanes) judge.fretDown(lane, time);
  judge.strum(time);
  for (const lane of lanes) judge.fretUp(lane, time);
}

describe('hit windows', () => {
  it('rates by distance, inclusive at the edges', () => {
    expect(rate(0.04)).toBe('perfect');
    expect(rate(-0.04)).toBe('perfect');
    expect(rate(0.041)).toBe('good');
    expect(rate(-0.08)).toBe('good');
    expect(rate(0.081)).toBeNull();
  });

  it('misses a note once its window has passed', () => {
    const judge = new Judge([note(1)]);
    judge.update(1.08);
    expect(judge.states[0]).toBe('pending');
    judge.update(1.09);
    expect(judge.states[0]).toBe('missed');
    expect(judge.accuracy).toBe(0);
  });
});

describe('frets', () => {
  it('allows anchoring on single notes only', () => {
    expect(fretsMatch(0b00100, 0b00101)).toBe(true);
    expect(fretsMatch(0b00100, 0b01100)).toBe(false);
    expect(fretsMatch(0b00110, 0b00110)).toBe(true);
    expect(fretsMatch(0b00110, 0b00010)).toBe(false);
    expect(fretsMatch(0b00110, 0b00111)).toBe(false);
  });

  it('needs every fret of a chord', () => {
    const judge = new Judge([note(1, 0b11)]);
    play(judge, 1, 0);
    expect(judge.overstrums).toBe(1);
    play(judge, 1.01, 0, 1);
    expect(judge.states[0]).toBe('hit');
    expect(judge.score).toBe(100);
  });
});

describe('scoring', () => {
  it('steps the multiplier every 10 hits up to 4x', () => {
    expect([0, 9, 10, 20, 30, 99].map(multiplierFor)).toEqual([1, 1, 2, 3, 4, 4]);
    const judge = new Judge(series(11));
    judge.notes.forEach((n) => play(judge, n.time, 0));
    expect(judge.score).toBe(9 * 50 + 2 * 100);
    expect(judge.maxCombo).toBe(11);
  });

  it('breaks the combo on overstrum', () => {
    const judge = new Judge(series(2));
    play(judge, 1, 0);
    play(judge, 1.5, 0);
    expect(judge.combo).toBe(0);
    expect(judge.overstrums).toBe(1);
  });

  it('fails when the rock meter empties, only once', () => {
    const judge = new Judge(series(30));
    judge.update(100);
    expect(judge.failed).toBe(true);
    expect(judge.meter).toBe(0);
    expect(judge.drainEvents().filter((e) => e.type === 'fail')).toHaveLength(1);
  });

  it('gives up older notes when a later one is hit', () => {
    const judge = new Judge([note(1, 0b01), note(1.05, 0b10)]);
    play(judge, 1.05, 1);
    expect(judge.states).toEqual(['missed', 'hit']);
  });
});

describe('sustains', () => {
  it('pays per beat while held and stops on release', () => {
    const full = new Judge([note(1, 1, 1, 2)]);
    full.fretDown(0, 1);
    full.strum(1);
    full.update(3);
    expect(full.totalScore).toBe(50 + 50);

    const half = new Judge([note(1, 1, 1, 2)]);
    half.fretDown(0, 1);
    half.strum(1);
    half.fretUp(0, 1.5);
    half.update(3);
    expect(half.totalScore).toBe(50 + 25);
  });

  it('does not let a held sustain block a later note', () => {
    const judge = new Judge([note(1, 0b10, 2, 4), note(2, 0b01)]);
    judge.fretDown(1, 1);
    judge.strum(1);
    judge.fretDown(0, 2);
    judge.strum(2);
    expect(judge.states).toEqual(['hit', 'hit']);
  });
});

describe('no-strum mode', () => {
  it('hits on fret press and never overstrums', () => {
    const judge = new Judge([note(1, 0b01), note(2, 0b110)], true);
    judge.fretDown(3, 0.5);
    judge.fretUp(3, 0.5);
    judge.fretDown(0, 1);
    judge.fretUp(0, 1.1);
    judge.fretDown(1, 1.99);
    judge.fretDown(2, 2);
    judge.strum(2.5);
    expect(judge.states).toEqual(['hit', 'hit']);
    expect(judge.overstrums).toBe(0);
  });
});

describe('off-time notes', () => {
  const note = { time: 1, mask: 1, duration: 0, beats: 0 };
  const offbeats = (judge: Judge) => judge.drainEvents().filter((e) => e.type === 'offbeat');

  it.each([false, true])('reports early and late presses (no-strum: %s)', (noStrum) => {
    for (const time of [0.8, 1.2]) {
      const judge = new Judge([note], noStrum);
      judge.fretDown(0, time);
      if (!noStrum) judge.strum(time);
      expect(offbeats(judge)).toHaveLength(1);
    }
  });

  it('stays quiet for hits, wrong frets, stray strums and notes never played', () => {
    const hit = new Judge([note]);
    hit.fretDown(0, 1);
    hit.strum(1);
    const wrongFret = new Judge([note]);
    wrongFret.fretDown(2, 1.2);
    wrongFret.strum(1.2);
    const stray = new Judge([note]);
    stray.fretDown(0, 5);
    stray.strum(5);
    const untouched = new Judge([note]);
    untouched.update(2);
    for (const judge of [hit, wrongFret, stray, untouched]) expect(offbeats(judge)).toEqual([]);
  });
});

describe('no-strum mode with fast fingers', () => {
  it('plays the pressed fret even while a higher one is still down', () => {
    expect(tapMatches(0b00100, 0b01100, 0b00100)).toBe(true);
    expect(tapMatches(0b00100, 0b01100, 0b01000)).toBe(false);
    // Chords still need all their frets.
    expect(tapMatches(0b00110, 0b00100, 0b00100)).toBe(false);
    expect(tapMatches(0b00110, 0b10110, 0b00010)).toBe(true);
  });

  it('hits a descending run when each key goes down before the last one is up', () => {
    // Orange, blue, yellow, red, green, 80 ms apart.
    const notes = [4, 3, 2, 1, 0].map((lane, i) => note(1 + i * 0.08, 1 << lane));
    const judge = new Judge(notes, true);
    notes.forEach((n, i) => {
      judge.fretDown(Math.log2(n.mask), n.time + 0.01);
      if (i > 0) judge.fretUp(Math.log2(notes[i - 1]!.mask), n.time + 0.03);
    });
    expect(judge.states).toEqual(['hit', 'hit', 'hit', 'hit', 'hit']);
    expect(judge.combo).toBe(5);
  });

  it('still rejects a fret that is not part of the note', () => {
    const judge = new Judge([note(1, 0b00100)], true);
    judge.fretDown(3, 1);
    expect(judge.states[0]).toBe('pending');
  });
});
