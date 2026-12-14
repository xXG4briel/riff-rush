// Picks the camera take behind the highway, like a live-show director cutting between
// cameras. Pure logic, no three.js: the stage only asks which take is on air.
import type { Note, Section } from '../chart/types';
import { noise } from './types';

export const TAKES = ['wide', 'top', 'front', 'guitarist', 'guitaristHard', 'vocalist', 'drummer'] as const;
export type Take = (typeof TAKES)[number];

/** What is on air: the take, and the song time it was cut to (for the camera's own drift). */
export interface Shot {
  take: Take;
  since: number;
}

/** A shot lasts this many beats (two bars of 4/4) before the next cut. */
export const SHOT_BEATS = 8;
/** Notes per second are counted over this window, looking ahead from the cut. */
export const DENSITY_WINDOW = 3;
/** Never call a part hard below this many notes per second, however calm the rest of the song. */
export const MIN_HARD_DENSITY = 4;
/** The busiest share of the song counts as hard: everything above this percentile. */
const HARD_PERCENTILE = 0.8;

/** Ordinary takes and how often the director picks each; the guitarist is the star of the show. */
const WEIGHTS: [Take, number][] = [
  ['wide', 3],
  ['guitarist', 3],
  ['front', 2],
  ['vocalist', 2],
  ['drummer', 2],
  ['top', 1],
];
/** With Star Power on, the director shows the lights and the crowd. */
const POWER_TAKES: Take[] = ['wide', 'front', 'top'];

/** Notes (strums) per second in `[time, time + window)`. `notes` must be sorted by time. */
export function noteDensity(notes: readonly Note[], time: number, window = DENSITY_WINDOW): number {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (notes[mid]!.time < time) lo = mid + 1;
    else hi = mid;
  }
  let count = 0;
  for (let i = lo; i < notes.length && notes[i]!.time < time + window; i++) count++;
  return count / window;
}

/**
 * The density from which a part counts as hard in this chart: the busiest fifth of the song,
 * and never below MIN_HARD_DENSITY, so a calm Easy chart has no hard parts at all.
 */
export function hardThreshold(notes: readonly Note[]): number {
  if (notes.length === 0) return Infinity;
  const end = notes[notes.length - 1]!.time;
  const samples: number[] = [];
  for (let t = notes[0]!.time; t <= end; t += 1) samples.push(noteDensity(notes, t));
  samples.sort((a, b) => a - b);
  const percentile = samples[Math.min(samples.length - 1, Math.floor(samples.length * HARD_PERCENTILE))] ?? 0;
  return Math.max(MIN_HARD_DENSITY, percentile);
}

/** Song-time ranges of the sections the chart names as solos. */
export function soloRanges(sections: readonly Section[] | undefined): [number, number][] {
  if (!sections) return [];
  return sections.flatMap((section, i) => (/solo/i.test(section.name) ? [[section.time, sections[i + 1]?.time ?? Infinity] as [number, number]] : []));
}

/**
 * The take for shot number `index`. Deterministic: the same song cuts the same way every time.
 * Hard parts go to the guitarist (low angle first, then a closer shot), Star Power to the
 * lights, and otherwise a weighted pick that never repeats the previous take.
 */
export function pickTake(index: number, hard: boolean, power: boolean, previous: Take | null): Take {
  if (hard) return previous === 'guitaristHard' ? 'guitarist' : 'guitaristHard';
  const roll = noise(index * 3.7 + 1.3);
  if (power) {
    const options = POWER_TAKES.filter((take) => take !== previous);
    return options[Math.floor(roll * options.length)]!;
  }
  const options = WEIGHTS.filter(([take]) => take !== previous);
  const total = options.reduce((sum, [, weight]) => sum + weight, 0);
  let pick = roll * total;
  for (const [take, weight] of options) {
    pick -= weight;
    if (pick < 0) return take;
  }
  return options[options.length - 1]![0];
}

/** Follows a song and decides, at each cut, which take goes on air. Make one per play. */
export class Director {
  private readonly threshold: number;
  private readonly solos: [number, number][];
  private readonly firstNote: number;
  private index = Number.NaN;
  private shot: Shot = { take: 'wide', since: -Infinity };
  private powered = false;

  constructor(
    private readonly notes: readonly Note[],
    sections?: readonly Section[],
  ) {
    this.threshold = hardThreshold(notes);
    this.solos = soloRanges(sections);
    this.firstNote = notes[0]?.time ?? Infinity;
  }

  /** A hard part: a solo section, or a dense run of notes just ahead. */
  isHard(time: number): boolean {
    if (this.solos.some(([start, end]) => time >= start && time < end)) return true;
    return noteDensity(this.notes, time) >= this.threshold;
  }

  /** The take on air at `time` (song seconds), `beat` beats into the song, with Star Power on or off. */
  shotAt(time: number, beat: number, power: boolean): Shot {
    // Until the first note, the opening wide shot of the whole stage.
    if (time < this.firstNote - 0.5) {
      if (this.shot.take !== 'wide' || this.index !== -1) this.shot = { take: 'wide', since: time };
      this.index = -1;
      return this.shot;
    }
    const index = Math.floor(beat / SHOT_BEATS);
    // Star Power switching on is worth a cut of its own, straight away.
    const surge = power && !this.powered;
    this.powered = power;
    if (index !== this.index || surge) {
      // A skip backwards (restart) or forwards: start the sequence from here.
      const previous = index === this.index || index === this.index + 1 ? this.shot.take : null;
      this.index = index;
      const take = pickTake(index, this.isHard(time), power, previous);
      if (take !== this.shot.take) this.shot = { take, since: time };
    }
    return this.shot;
  }
}
