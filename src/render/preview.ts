// A sample highway for the settings screen: a short pattern on a loop, played perfectly,
// so every part of the chosen styles shows up (notes, a chord, sustains, star notes, hits).
// It is decoration, not a game, so its clock is the page's and not the audio's.
import type { Note } from '../chart/types';
import type { NoteState, Sustain } from '../game/judge';
import type { Highway } from './highway';

const BEAT = 0.5;
const LOOP_BEATS = 16;
const LOOP = LOOP_BEATS * BEAT;

/** [beat, lane mask, length in beats, star note]. */
const PATTERN: readonly [number, number, number, boolean][] = [
  [0, 0b00001, 0, false],
  [1, 0b00010, 0, false],
  [2, 0b00100, 0, false],
  [3, 0b01000, 0, false],
  [4, 0b10000, 2, false],
  [7, 0b00011, 0, false],
  [8, 0b00101, 0, true],
  [9, 0b01010, 0, true],
  [10, 0b10100, 0, true],
  [11, 0b00001, 3, false],
  [14, 0b01100, 0, false],
  [15, 0b00110, 0, false],
];

export class HighwayPreview {
  private lastTime = 0;
  private powered = false;

  /** Draws one frame of the sample on `highway`. */
  draw(highway: Highway, travelTime: number): void {
    const time = performance.now() / 1000;
    // The loops around now, enough to fill the neck ahead and the notes just played.
    const first = Math.floor(time / LOOP) - 1;
    const notes: Note[] = [];
    const stars = new Set<number>();
    for (let loop = first; loop <= first + 2 + Math.ceil(travelTime / LOOP); loop++) {
      for (const [beat, mask, length, star] of PATTERN) {
        if (star) stars.add(notes.length);
        notes.push({ time: loop * LOOP + beat * BEAT, mask, duration: length * BEAT, beats: length });
      }
    }
    const states: NoteState[] = notes.map((note) => (note.time <= time ? 'hit' : 'pending'));
    const sustains: Sustain[] = [];
    notes.forEach((note, index) => {
      if (note.time > this.lastTime && note.time <= time) highway.flash(note.mask, note.time);
      if (note.duration > 0 && note.time <= time && time < note.time + note.duration) sustains.push({ index, end: note.time + note.duration, mask: note.mask });
    });
    this.lastTime = time;
    // Star Power for the second half of every loop, so the chosen effect shows too.
    const powered = time % LOOP >= LOOP / 2;
    if (powered && !this.powered) highway.surge(time);
    this.powered = powered;
    highway.draw({
      power: powered,
      judge: { notes, states, sustains, combo: 20 },
      time,
      travelTime,
      held: sustains.reduce((mask, s) => mask | s.mask, 0),
      isStar: (index) => stars.has(index),
    });
  }
}
