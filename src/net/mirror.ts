// The opponent's highway, rebuilt locally from what they report. No video is sent.
import type { Note } from '../chart/types';
import type { NoteState, Sustain } from '../game/judge';
import { StarPowerManager } from '../game/starpower';

/** The opponent is drawn this far in the past, so that news of a hit arrives in time. */
export const MIRROR_DELAY = 0.25;

export interface Frame {
  /** Frets held, as a lane bit mask. */
  held: number;
  hit: number[];
  missed: number[];
  /** A note was just played too early or too late. */
  wrong: boolean;
  /** The opponent switched Star Power on. Absent in frames from older clients. */
  power?: boolean;
}

export class Mirror {
  readonly states: NoteState[];
  sustains: Sustain[] = [];
  combo = 0;
  held = 0;
  private wrong = false;
  /** Activation asked for by the opponent; it waits for the hits it depends on to be shown. */
  private powerSince: number | null = null;
  private reported: { index: number; state: NoteState }[] = [];

  /** `starPower` is rebuilt here from the opponent's hits and misses; only the activation is reported. */
  constructor(
    readonly notes: readonly Note[],
    readonly starPower = new StarPowerManager(),
  ) {
    this.states = notes.map(() => 'pending');
  }

  apply({ held, hit, missed, wrong, power }: Frame): void {
    this.held = held;
    if (power) this.powerSince = -Infinity;
    this.wrong ||= wrong;
    for (const index of missed) if (index < this.notes.length) this.reported.push({ index, state: 'missed' });
    for (const index of hit) if (index < this.notes.length) this.reported.push({ index, state: 'hit' });
  }

  /** True once after each reported mistake. */
  takeMistake(): boolean {
    const wrong = this.wrong;
    this.wrong = false;
    return wrong;
  }

  /** Moves to `time` and returns the notes that were just hit, to light their frets. */
  advance(time: number): Note[] {
    const flashes: Note[] = [];
    this.reported = this.reported.filter(({ index, state }) => {
      const note = this.notes[index]!;
      // An early hit shows when the note gets to the strike line.
      if (state === 'hit' && note.time > time) return true;
      this.states[index] = state;
      if (state === 'missed') this.starPower.noteMissed(index);
      if (state === 'hit') {
        this.starPower.noteHit(index);
        flashes.push(note);
        if (note.duration > 0) this.sustains.push({ index, end: note.time + note.duration, mask: note.mask });
      }
      return false;
    });
    this.starPower.update(time);
    if (this.powerSince !== null) {
      // Refused (not enough energy yet) means a hit is still on its way: try again for a moment.
      if (this.powerSince === -Infinity) this.powerSince = time;
      if (this.starPower.activate(time) || time - this.powerSince > 2) this.powerSince = null;
    }
    this.sustains = this.sustains.filter((s) => time < s.end && (this.held & s.mask) === s.mask);
    return flashes;
  }
}
