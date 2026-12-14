import { lanesOf, type Note } from '../chart/types';
import { StarPowerManager } from './starpower';

export const PERFECT_WINDOW = 0.04;
export const GOOD_WINDOW = 0.08;
export const NOTE_POINTS = 50;
export const SUSTAIN_POINTS_PER_BEAT = 25;
export const METER_START = 0.5;
const METER_HIT = 0.02;
const METER_MISS = 0.05;
const METER_OVERSTRUM = 0.025;
/** How far to look for the note a failed strum was probably aimed at. */
const FEEDBACK_WINDOW = 0.35;
/** Absorbs floating-point error so that exactly ±40 / ±80 ms stay inside their window. */
const EPSILON = 1e-9;

export type Rating = 'perfect' | 'good';
export type NoteState = 'pending' | 'hit' | 'missed';

export type JudgeEvent =
  | { type: 'hit'; index: number; rating: Rating; delta: number }
  | { type: 'miss'; index: number }
  /** `delta`: strum time minus the closest pending note, if one was nearby. */
  | { type: 'overstrum'; delta?: number }
  /** A note was played too early or too late. Only informs: any penalty comes from other events. */
  | { type: 'offbeat'; delta: number }
  /** Star Power switched on or off. */
  | { type: 'powerOn' }
  | { type: 'powerOff' }
  /** A Star Power phrase was completed (energy given) or failed. */
  | { type: 'phrase'; id: string; complete: boolean }
  | { type: 'fail' };

export interface Sustain {
  index: number;
  end: number;
  mask: number;
}

export function rate(delta: number): Rating | null {
  const distance = Math.abs(delta);
  if (distance <= PERFECT_WINDOW + EPSILON) return 'perfect';
  if (distance <= GOOD_WINDOW + EPSILON) return 'good';
  return null;
}

export function multiplierFor(combo: number): number {
  return Math.min(4, 1 + Math.floor(combo / 10));
}

/**
 * No-strum mode: the fret just pressed plays the note, whatever else is still held, because
 * on a keyboard the next key often goes down before the last one is up. A chord still needs
 * all of its frets held.
 */
export function tapMatches(noteMask: number, held: number, pressed: number): boolean {
  return (noteMask & pressed) !== 0 && (held & noteMask) === noteMask;
}

/** Single notes allow lower frets to stay held ("anchoring"); chords need exactly their frets. */
export function fretsMatch(noteMask: number, held: number): boolean {
  const isChord = (noteMask & (noteMask - 1)) !== 0;
  if (isChord) return held === noteMask;
  return (held & noteMask) !== 0 && held < noteMask << 1;
}

/** Pure game rules. All times are song seconds, already corrected for calibration. */
export class Judge {
  readonly states: NoteState[];
  score = 0;
  combo = 0;
  maxCombo = 0;
  perfect = 0;
  good = 0;
  missed = 0;
  overstrums = 0;
  meter = METER_START;
  failed = false;
  /** Practice: the meter still moves, but emptying it does not end the song. */
  noFail = false;
  sustains: Sustain[] = [];

  private held = 0;
  private next = 0;
  private lastTime = -Infinity;
  private sustainScore = 0;
  private events: JudgeEvent[] = [];

  constructor(
    readonly notes: readonly Note[],
    readonly noStrum = false,
    /** Star Power is a separate system; the judge only reports notes to it and asks for the multiplier. */
    readonly starPower: StarPowerManager = new StarPowerManager(),
  ) {
    this.states = notes.map(() => 'pending');
  }

  get multiplier(): number {
    return this.starPower.scoreMultiplier(multiplierFor(this.combo));
  }

  get totalScore(): number {
    return this.score + Math.floor(this.sustainScore);
  }

  /** Percentage of judged notes that were hit. */
  get accuracy(): number {
    const judged = this.perfect + this.good + this.missed;
    return judged === 0 ? 100 : ((this.perfect + this.good) / judged) * 100;
  }

  drainEvents(): JudgeEvent[] {
    for (const event of this.starPower.drainEvents()) {
      if (event.type === 'activated') this.events.push({ type: 'powerOn' });
      else if (event.type === 'deactivated') this.events.push({ type: 'powerOff' });
      else this.events.push({ type: 'phrase', id: event.phrase.id, complete: event.type === 'phraseComplete' });
    }
    return this.events.splice(0);
  }

  /** Advances time: expires missed notes and accrues sustain points. */
  update(time: number): void {
    if (this.failed || time <= this.lastTime) return;
    this.sustains = this.sustains.filter((sustain) => {
      const note = this.notes[sustain.index]!;
      const from = Math.max(this.lastTime, note.time);
      const covered = Math.max(0, Math.min(time, sustain.end) - from);
      this.sustainScore += (covered / note.duration) * note.beats * SUSTAIN_POINTS_PER_BEAT * this.multiplier;
      return time < sustain.end;
    });
    this.starPower.update(time);
    this.lastTime = time;

    while (this.next < this.notes.length) {
      if (this.states[this.next] === 'pending') {
        if (time - this.notes[this.next]!.time <= GOOD_WINDOW + EPSILON) break;
        this.miss(this.next);
        if (this.failed) return;
      }
      this.next++;
    }
  }

  fretDown(lane: number, time: number): void {
    this.update(time);
    this.held |= 1 << lane;
    if (this.noStrum && !this.failed && !this.tryHit(time, 1 << lane)) this.checkTiming(time, 1 << lane);
  }

  fretUp(lane: number, time: number): void {
    this.update(time);
    this.held &= ~(1 << lane);
    this.sustains = this.sustains.filter((s) => (s.mask & (1 << lane)) === 0);
  }

  strum(time: number): void {
    this.update(time);
    if (this.noStrum || this.failed) return;
    if (this.tryHit(time)) return;
    this.overstrum(this.closestDelta(time));
    if (!this.failed) this.checkTiming(time, this.held);
  }

  /** Switches Star Power on, if there is enough energy and it is not already on. */
  activatePower(time: number): boolean {
    this.update(time);
    return !this.failed && this.canActivatePower && this.starPower.activate(time);
  }

  /** Star Power only needs enough energy (half a bar): the combo does not matter, so a miss never locks it. */
  get canActivatePower(): boolean {
    return this.starPower.canActivate;
  }

  /** Resyncs held frets and drops sustains, e.g. when resuming from pause. */
  resync(held: number): void {
    this.held = held;
    this.sustains = [];
  }

  private tryHit(time: number, pressed?: number): boolean {
    for (let i = this.next; i < this.notes.length; i++) {
      const note = this.notes[i]!;
      if (note.time - time > GOOD_WINDOW + EPSILON) break;
      const rating = rate(time - note.time);
      if (this.states[i] !== 'pending' || !rating) continue;
      if (pressed !== undefined && (note.mask & pressed) === 0) continue;
      // Frets busy holding an earlier sustain do not spoil the new note.
      const sustaining = this.sustains.reduce((mask, s) => mask | s.mask, 0);
      const held = this.held & ~(sustaining & ~note.mask);
      if (pressed !== undefined ? !tapMatches(note.mask, held, pressed) : !fretsMatch(note.mask, held)) continue;

      // Skipping ahead gives up the older notes.
      for (let j = this.next; j < i; j++) if (this.states[j] === 'pending') this.miss(j);
      if (!this.failed) this.hit(i, rating, time - note.time);
      return true;
    }
    return false;
  }

  /**
   * Reports a press that was aimed at a note but off time. Late notes are
   * already marked as missed, so every note not hit counts.
   */
  private checkTiming(time: number, lanes: number): void {
    let best: number | undefined;
    for (let i = 0; i < this.notes.length; i++) {
      const note = this.notes[i]!;
      const delta = time - note.time;
      if (delta < -FEEDBACK_WINDOW) break;
      if (delta > FEEDBACK_WINDOW || this.states[i] === 'hit' || (note.mask & lanes) === 0) continue;
      if (best === undefined || Math.abs(delta) < Math.abs(best)) best = delta;
    }
    if (best !== undefined && !rate(best)) this.events.push({ type: 'offbeat', delta: best });
  }

  private closestDelta(time: number): number | undefined {
    let best: number | undefined;
    for (let i = this.next; i < this.notes.length; i++) {
      const delta = time - this.notes[i]!.time;
      if (delta < -FEEDBACK_WINDOW) break;
      if (this.states[i] !== 'pending' || delta > FEEDBACK_WINDOW) continue;
      if (best === undefined || Math.abs(delta) < Math.abs(best)) best = delta;
    }
    return best;
  }

  private hit(index: number, rating: Rating, delta: number): void {
    const note = this.notes[index]!;
    this.states[index] = 'hit';
    this.combo++;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    if (rating === 'perfect') this.perfect++;
    else this.good++;
    this.score += NOTE_POINTS * lanesOf(note.mask).length * this.multiplier;
    this.meter = Math.min(1, this.meter + METER_HIT);
    if (note.duration > 0) this.sustains.push({ index, end: note.time + note.duration, mask: note.mask });
    this.events.push({ type: 'hit', index, rating, delta });
    this.starPower.noteHit(index);
  }

  private miss(index: number): void {
    this.states[index] = 'missed';
    this.missed++;
    this.events.push({ type: 'miss', index });
    this.starPower.noteMissed(index);
    this.penalize(METER_MISS);
  }

  private overstrum(delta?: number): void {
    this.overstrums++;
    this.sustains = [];
    this.events.push({ type: 'overstrum', delta });
    this.penalize(METER_OVERSTRUM);
  }

  private penalize(amount: number): void {
    this.combo = 0;
    if (this.failed) return;
    this.meter = Math.max(0, this.meter - amount);
    if (this.meter <= EPSILON && !this.noFail) {
      this.meter = 0;
      this.failed = true;
      this.events.push({ type: 'fail' });
    }
  }
}
