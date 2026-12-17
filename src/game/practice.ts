// Practice mode: play part of a song, optionally slowed down. The audio is cut and
// stretched ahead of time, and the notes are moved onto that new timeline, so the
// judge, the hit windows and the highway all keep working in real seconds.
import { createTickConverter } from '../chart/tempo';
import { tr } from '../i18n';
import type { Chart, Note } from '../chart/types';

export const SPEEDS = [1, 0.75, 0.5, 0.25] as const;
export type Speed = (typeof SPEEDS)[number];
export const SPEED_NAMES: Record<Speed, string> = {
  1: 'Normal',
  get 0.75() { return tr('Slow', 'Lento'); },
  get 0.5() { return tr('Slower', 'Mais lento'); },
  get 0.25() { return tr('Ultra slow', 'Ultra lento'); },
};

/** Audio played before the first note of the chosen part, in seconds of song, so the player can find the beat. */
export const PRACTICE_PREROLL = 2;
/** Audio kept after the chosen part, so its last notes and sustains are not cut short. */
export const PRACTICE_TAIL = 1;
/** Bars in each part, for charts without named sections. */
const BARS_PER_PART = 8;

export interface PracticeSection {
  name: string;
  /** Seconds of audio. */
  start: number;
  end: number;
  /** Notes of the chosen track inside it. */
  notes: number;
}

export interface PracticeOptions {
  speed: Speed;
  /** The part played, in seconds of audio: from the start of one section to the end of another. */
  start: number;
  end: number;
  /** Shown during the game, e.g. "Verse 1 → Chorus". */
  label: string;
}

const BAR_LIMIT = 20_000;

/** Start of every bar, in seconds of audio, up to `until`. Follows tempo and time-signature changes. */
function barTimes(chart: Chart, until: number): number[] {
  const toSeconds = createTickConverter(chart.tempos, chart.resolution);
  const signatures = [...chart.timeSignatures].sort((a, b) => a.tick - b.tick);
  const times: number[] = [];
  let tick = 0;
  let signature = 0;
  while (times.length < BAR_LIMIT) {
    const time = toSeconds(tick) + chart.offset;
    if (time > until) break;
    times.push(time);
    while (signature + 1 < signatures.length && signatures[signature + 1]!.tick <= tick) signature++;
    const ts = signatures[signature];
    const beats = ts && signatures[0]!.tick <= tick ? (ts.numerator * 4) / ts.denominator : 4;
    let next = tick + Math.max(1, beats * chart.resolution);
    // A time-signature change starts a new bar, even in the middle of one.
    const change = signatures[signature + 1];
    if (change && change.tick > tick && change.tick < next) next = change.tick;
    tick = next;
  }
  return times;
}

/**
 * The parts a player can pick: the chart's named sections, or groups of eight bars
 * when it has none. Parts without notes are dropped; the list covers every note.
 */
export function practiceSections(chart: Chart, notes: readonly Note[]): PracticeSection[] {
  if (notes.length === 0) return [];
  const first = notes[0]!.time;
  const last = notes[notes.length - 1]!;
  const songEnd = last.time + last.duration + PRACTICE_TAIL;

  let marks: { name: string; time: number }[] = chart.sections?.filter((s) => s.time < songEnd) ?? [];
  if (marks.length === 0) {
    const bars = barTimes(chart, last.time);
    marks = [];
    for (let i = 0; i < bars.length; i += BARS_PER_PART) {
      marks.push({ name: `${tr('Bars', 'Compassos')} ${i + 1}-${Math.min(i + BARS_PER_PART, bars.length)}`, time: bars[i]! });
    }
  }
  if (marks.length === 0) marks = [{ name: tr('Whole song', 'Música inteira'), time: first }];

  const parts: PracticeSection[] = [];
  marks.forEach((mark, i) => {
    // Notes before the first section belong to it.
    const start = i === 0 ? Math.min(mark.time, first) : mark.time;
    const end = marks[i + 1]?.time ?? songEnd;
    const count = notes.filter((n) => n.time >= start && n.time < end).length;
    if (count > 0) parts.push({ name: mark.name, start, end, notes: count });
    // An empty part gives its time to the one before, so no stretch of song is lost.
    else if (parts.length > 0) parts[parts.length - 1]!.end = end;
  });
  return parts;
}

export interface PracticeRange {
  /** Seconds of audio cut out for this practice. */
  audioStart: number;
  audioEnd: number;
  /** Notes moved onto the practice timeline: 0 is `audioStart`, and time runs `1 / speed` times longer. */
  notes: Note[];
}

/** Picks the notes of the chosen part and moves them onto the slowed-down practice timeline. */
export function practiceRange(notes: readonly Note[], { start, end, speed }: Pick<PracticeOptions, 'start' | 'end' | 'speed'>): PracticeRange {
  const picked = notes.filter((n) => n.time >= start && n.time < end);
  const firstNote = picked[0]?.time ?? start;
  const audioStart = Math.max(0, Math.min(start, firstNote - PRACTICE_PREROLL));
  // Sustains may ring past the part, but no further than the tail.
  const audioEnd = end + PRACTICE_TAIL;
  return {
    audioStart,
    audioEnd,
    notes: picked.map((n) => {
      const duration = Math.max(0, Math.min(n.duration, audioEnd - n.time));
      return {
        time: (n.time - audioStart) / speed,
        mask: n.mask,
        duration: duration / speed,
        // Sustain points stay those of the real song.
        beats: n.duration > 0 ? (n.beats * duration) / n.duration : 0,
      };
    }),
  };
}
