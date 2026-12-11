export const LANE_COUNT = 5;

export const DIFFICULTIES = ['Expert', 'Hard', 'Medium', 'Easy'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

/** One strum: a single note or a chord. */
export interface Note {
  /** Seconds from the start of the audio. */
  time: number;
  /** Bit i set = lane i is part of this note. */
  mask: number;
  /** Sustain length in seconds (0 = no sustain). */
  duration: number;
  /** Sustain length in beats, used for sustain scoring. */
  beats: number;
}

export interface TempoEvent {
  tick: number;
  bpm: number;
}

export interface TimeSignatureEvent {
  tick: number;
  numerator: number;
  denominator: number;
}

/** A run of notes that, played without a miss, charges Star Power. */
export interface StarPhrase {
  id: string;
  /** Musical interval, in beats from the start of the chart. */
  startBeat: number;
  endBeat: number;
  /** The same interval in seconds of audio. */
  start: number;
  end: number;
  /** Indices into the track the phrase belongs to. */
  noteIds: number[];
}

/** A named part of the song (intro, verse, solo…), from the chart's [Events]. */
export interface Section {
  name: string;
  /** Seconds of audio where the section starts. */
  time: number;
}

export interface Chart {
  resolution: number;
  offset: number;
  tempos: TempoEvent[];
  timeSignatures: TimeSignatureEvent[];
  tracks: Partial<Record<Difficulty, Note[]>>;
  /** Star Power phrases of each track; absent when the chart has none. */
  phrases?: Partial<Record<Difficulty, StarPhrase[]>>;
  /** Named sections, in order; absent when the chart has none. */
  sections?: Section[];
}

export function lanesOf(mask: number): number[] {
  const lanes: number[] = [];
  for (let lane = 0; lane < LANE_COUNT; lane++) if (mask & (1 << lane)) lanes.push(lane);
  return lanes;
}
