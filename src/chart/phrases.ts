import { createBeatConverter } from './tempo';
import { DIFFICULTIES, type Chart, type Note, type StarPhrase } from './types';

const EPSILON = 1e-6;

function phraseOf(id: string, notes: readonly Note[], start: number, end: number, toBeats: (seconds: number) => number): StarPhrase | null {
  const noteIds: number[] = [];
  notes.forEach((note, index) => {
    if (note.time >= start - EPSILON && note.time < end - EPSILON) noteIds.push(index);
  });
  if (noteIds.length === 0) return null;
  return { id, start, end, startBeat: toBeats(start), endBeat: toBeats(end), noteIds };
}

/** Phrases from time ranges, as written in a `.chart` (`S 2` events). Ranges with no notes are dropped. */
export function phrasesFromRanges(
  prefix: string,
  notes: readonly Note[],
  ranges: readonly { start: number; end: number }[],
  toBeats: (seconds: number) => number,
): StarPhrase[] {
  const phrases: StarPhrase[] = [];
  for (const { start, end } of ranges) {
    const phrase = phraseOf(`${prefix}-${phrases.length + 1}`, notes, start, end, toBeats);
    if (phrase) phrases.push(phrase);
  }
  return phrases;
}

export interface GeneratedPhraseOptions {
  /** Notes in each phrase. */
  size: number;
  /** Notes between two phrases. */
  gap: number;
}

/** For charts that have no phrases of their own (the demo and automatic charts): one every few notes. */
export function generatePhrases(
  prefix: string,
  notes: readonly Note[],
  toBeats: (seconds: number) => number,
  { size, gap }: GeneratedPhraseOptions = { size: 4, gap: 8 },
): StarPhrase[] {
  const phrases: StarPhrase[] = [];
  for (let first = gap; first + size <= notes.length; first += size + gap) {
    const last = notes[first + size - 1]!;
    const end = last.time + Math.max(last.duration, 0.05);
    const phrase = phraseOf(`${prefix}-${phrases.length + 1}`, notes, notes[first]!.time, end, toBeats);
    if (phrase) phrases.push(phrase);
  }
  return phrases;
}

/** Gives a chart without phrases some, on every track. */
export function withGeneratedPhrases(chart: Chart): Chart {
  const toBeats = createBeatConverter(chart.tempos, chart.resolution, chart.offset);
  const phrases: NonNullable<Chart['phrases']> = {};
  for (const difficulty of DIFFICULTIES) {
    const notes = chart.tracks[difficulty];
    if (notes) phrases[difficulty] = generatePhrases(difficulty, notes, toBeats);
  }
  return { ...chart, phrases };
}
