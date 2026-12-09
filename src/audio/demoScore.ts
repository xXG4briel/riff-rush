// "Chrome Horizon": an original tune written as data, shared by the synth and the chart.
import { createTickConverter } from '../chart/tempo';
import { withGeneratedPhrases } from '../chart/phrases';
import type { Chart, Difficulty, Note } from '../chart/types';

export const BPM = 120;
export const RESOLUTION = 192;
export const BARS = 30;
export const SECONDS_PER_STEP = 60 / BPM / 4; // sixteenth note
export const STEPS_PER_BAR = 16;
export const DEMO_DURATION = BARS * STEPS_PER_BAR * SECONDS_PER_STEP + 1.5;

export interface LeadNote {
  /** Position in sixteenth notes from the start. */
  step: number;
  length: number;
  midi: number;
  /** Highway lanes for this note on Expert. */
  lanes: number[];
}

/** Am – F – C – G: bass root (MIDI) and pad triad. */
export const PROGRESSION = [
  { root: 33, triad: [57, 60, 64] },
  { root: 29, triad: [53, 57, 60] },
  { root: 36, triad: [55, 60, 64] },
  { root: 31, triad: [55, 59, 62] },
] as const;

// One bar per string: "step:midi:lanes:length" (step 0-15, lanes as digits 0-4).
type Phrase = readonly string[];

const THEME: Phrase = [
  '0:69:0:2 4:72:1:2 8:76:2:6',
  '0:77:3:2 4:76:2:2 8:72:1:6',
  '0:67:0:2 4:72:1:2 8:76:2:4 12:79:3:4',
  '0:74:2:2 4:71:1:2 8:67:0:8',
];

const RUN: Phrase = [
  '0:69:0:2 2:72:1:2 4:76:2:2 6:81:3:2 8:84:4:4 12:81:3:4',
  '0:77:2:2 2:81:3:2 4:84:4:2 6:81:3:2 8:77:2:8',
  '0:76:1:2 2:79:2:2 4:84:3:2 6:88:4:2 8:84:3:4 12:79:2:4',
  '0:79:2:2 4:74:1:2 6:71:0:2 8:74:1:8',
];

const CHORUS: Phrase = [
  '0:76:02:4 6:76:02:2 8:72:13:6',
  '0:77:13:4 6:77:13:2 8:72:02:6',
  '0:79:24:4 6:76:13:2 8:72:02:4 12:74:1:2 14:76:2:2',
  '0:74:13:6 8:71:02:8',
];

const ENDING: Phrase = ['0:81:3:4 4:76:2:4 8:72:1:4 12:69:0:4', '0:69:02:12'];

/** First bar of each phrase. Bars 0-1 are the drum and bass intro. */
const ARRANGEMENT: readonly [bar: number, phrase: Phrase][] = [
  [2, THEME],
  [6, THEME],
  [10, RUN],
  [14, CHORUS],
  [18, CHORUS],
  [22, RUN],
  [26, THEME.slice(0, 2)],
  [28, ENDING],
];

export const LEAD: readonly LeadNote[] = ARRANGEMENT.flatMap(([firstBar, phrase]) =>
  phrase.flatMap((bar, i) =>
    bar.split(' ').map((token) => {
      const [step, midi, lanes, length] = token.split(':') as [string, string, string, string];
      return {
        step: (firstBar + i) * STEPS_PER_BAR + Number(step),
        midi: Number(midi),
        lanes: [...lanes].map(Number),
        length: Number(length),
      };
    }),
  ),
);

const RULES: Record<Difficulty, { grid: number; maxLane: number; chords: boolean }> = {
  Expert: { grid: 2, maxLane: 4, chords: true },
  Hard: { grid: 2, maxLane: 3, chords: true },
  Medium: { grid: 4, maxLane: 3, chords: false },
  Easy: { grid: 8, maxLane: 2, chords: false },
};

function trackFor(difficulty: Difficulty, toSeconds: (tick: number) => number): Note[] {
  const { grid, maxLane, chords } = RULES[difficulty];
  const ticksPerStep = RESOLUTION / 4;
  return LEAD.filter((n) => n.step % grid === 0).map((n) => {
    const lanes = (chords ? n.lanes : n.lanes.slice(0, 1)).map((lane) => Math.min(lane, maxLane));
    const tick = n.step * ticksPerStep;
    // Only notes of a dotted quarter or longer become sustains; leave a gap before the next note.
    const length = n.length >= 6 ? (n.length - 1) * ticksPerStep : 0;
    return {
      time: toSeconds(tick),
      mask: lanes.reduce((mask, lane) => mask | (1 << lane), 0),
      duration: toSeconds(tick + length) - toSeconds(tick),
      beats: length / RESOLUTION,
    };
  });
}

export function demoChart(): Chart {
  const tempos = [{ tick: 0, bpm: BPM }];
  const toSeconds = createTickConverter(tempos, RESOLUTION);
  const tracks = {
    Expert: trackFor('Expert', toSeconds),
    Hard: trackFor('Hard', toSeconds),
    Medium: trackFor('Medium', toSeconds),
    Easy: trackFor('Easy', toSeconds),
  };
  return withGeneratedPhrases({ resolution: RESOLUTION, offset: 0, tempos, timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }], tracks });
}
