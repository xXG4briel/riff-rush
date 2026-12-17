import { phrasesFromRanges } from './phrases';
import { createBeatConverter, createTickConverter } from './tempo';
import { DIFFICULTIES, LANE_COUNT, type Chart, type Difficulty, type Note, type TempoEvent, type TimeSignatureEvent } from './types';

type Entry = [key: string, value: string];

/** Splits `[Name] { key = value }` blocks. Anything outside a block is ignored. */
function readSections(text: string): Map<string, Entry[]> {
  const sections = new Map<string, Entry[]>();
  let name: string | null = null;
  let entries: Entry[] | null = null;
  for (const raw of text.replace(/^﻿/, '').split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    const header = /^\[(.+)\]$/.exec(line);
    if (header) {
      name = header[1]!;
      entries = null;
    } else if (line === '{' && name !== null) {
      entries = [];
      sections.set(name, entries);
    } else if (line === '}') {
      name = null;
      entries = null;
    } else if (entries) {
      const eq = line.indexOf('=');
      if (eq > 0) entries.push([line.slice(0, eq).trim(), line.slice(eq + 1).trim()]);
    }
  }
  return sections;
}

/** One fret of one note, as written in the file: lanes 0-4, length in ticks. */
export interface RawNote {
  tick: number;
  lane: number;
  length: number;
}

/** A chart in ticks, before timing: what both `.chart` and `notes.mid` files describe. */
export interface RawChart {
  resolution: number;
  /** Seconds added to every note. */
  offset: number;
  tempos: TempoEvent[];
  timeSignatures: TimeSignatureEvent[];
  tracks: Partial<Record<Difficulty, RawNote[]>>;
  /** Star Power ranges in ticks, per difficulty. */
  stars: Partial<Record<Difficulty, { tick: number; length: number }[]>>;
  sections: { tick: number; name: string }[];
}

/** `section Verse 1`, `[section verse_1]` or `[prc_verse_1]`. */
const SECTION_TEXT = /^\[?(?:section|prc)[ _](.+?)\]?$/i;

/** The section name in a text event, or null when the text is something else. */
export function sectionName(text: string): string | null {
  const match = SECTION_TEXT.exec(text.trim());
  if (!match) return null;
  const name = match[1]!.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : 'Section';
}

function buildTrack(raw: readonly RawNote[], resolution: number, offset: number, toSeconds: (tick: number) => number): Note[] {
  const byTick = new Map<number, { mask: number; length: number }>();
  for (const { tick, lane, length } of raw) {
    // Lanes 5+ are modifiers (forced, tap) or open notes, which this game does not use.
    if (!Number.isInteger(tick) || tick < 0 || !Number.isInteger(lane) || lane < 0 || lane >= LANE_COUNT) continue;
    const note = byTick.get(tick) ?? { mask: 0, length: 0 };
    note.mask |= 1 << lane;
    // Chords share one sustain: the longest of their lanes.
    if (Number.isFinite(length) && length > 0) note.length = Math.max(note.length, length);
    byTick.set(tick, note);
  }
  return [...byTick]
    .sort(([a], [b]) => a - b)
    .map(([tick, { mask, length }]) => {
      const start = toSeconds(tick);
      return {
        time: start + offset,
        mask,
        duration: toSeconds(tick + length) - start,
        beats: length / resolution,
      };
    });
}

/** Turns ticks into seconds and builds the tracks, Star Power phrases and sections. */
export function buildChart(raw: RawChart): Chart {
  const { resolution, offset, tempos, timeSignatures } = raw;
  const toSeconds = createTickConverter(tempos, resolution);
  const toBeats = createBeatConverter(tempos, resolution, offset);
  const chart: Chart = { resolution, offset, tempos, timeSignatures, tracks: {} };
  for (const difficulty of DIFFICULTIES) {
    const notes = buildTrack(raw.tracks[difficulty] ?? [], resolution, offset, toSeconds);
    if (notes.length === 0) continue;
    chart.tracks[difficulty] = notes;
    const ranges = (raw.stars[difficulty] ?? [])
      .filter(({ tick, length }) => Number.isInteger(tick) && tick >= 0 && length > 0)
      .map(({ tick, length }) => ({ start: toSeconds(tick) + offset, end: toSeconds(tick + length) + offset }))
      .sort((a, b) => a.start - b.start);
    const phrases = phrasesFromRanges(difficulty, notes, ranges, toBeats);
    if (phrases.length > 0) (chart.phrases ??= {})[difficulty] = phrases;
  }
  const sections = raw.sections
    .filter(({ tick }) => Number.isFinite(tick) && tick >= 0)
    .sort((a, b) => a.tick - b.tick)
    .map(({ tick, name }) => ({ name, time: toSeconds(tick) + offset }));
  if (sections.length > 0) chart.sections = sections;
  return chart;
}

/**
 * Parses the text of a `.chart` file.
 * @param extraOffset seconds added to every note (from `song.ini` delay).
 */
export function parseChart(text: string, extraOffset = 0): Chart {
  const sections = readSections(text);

  const song = new Map(sections.get('Song') ?? []);
  const resolution = Number(song.get('Resolution')) || 192;
  const offset = (Number(song.get('Offset')) || 0) + extraOffset;

  const raw: RawChart = { resolution, offset, tempos: [], timeSignatures: [], tracks: {}, stars: {}, sections: [] };
  for (const [key, value] of sections.get('SyncTrack') ?? []) {
    const tick = Number(key);
    const [type, first, second] = value.split(/\s+/);
    const number = Number(first);
    if (!Number.isFinite(tick) || !(number > 0)) continue;
    // BPM is stored ×1000; the time-signature denominator is stored as a power of two.
    if (type === 'B') raw.tempos.push({ tick, bpm: number / 1000 });
    else if (type === 'TS') {
      raw.timeSignatures.push({ tick, numerator: number, denominator: 2 ** (second === undefined ? 2 : Number(second)) });
    }
  }

  for (const difficulty of DIFFICULTIES) {
    const notes: RawNote[] = [];
    const stars: { tick: number; length: number }[] = [];
    for (const [key, value] of sections.get(`${difficulty}Single`) ?? []) {
      const [type, first, lengthText] = value.split(/\s+/);
      const tick = Number(key);
      if (type === 'N') notes.push({ tick, lane: Number(first), length: Number(lengthText) });
      else if (type === 'S' && first === '2') stars.push({ tick, length: Number(lengthText) });
    }
    raw.tracks[difficulty] = notes;
    raw.stars[difficulty] = stars;
  }

  for (const [key, value] of sections.get('Events') ?? []) {
    const event = /^E\s+"(.*)"$/.exec(value);
    const name = event ? sectionName(event[1]!) : null;
    if (name) raw.sections.push({ tick: Number(key), name });
  }
  return buildChart(raw);
}
