import { phrasesFromRanges } from './phrases';
import { createBeatConverter, createTickConverter } from './tempo';
import { DIFFICULTIES, LANE_COUNT, type Chart, type Note, type Section, type TempoEvent, type TimeSignatureEvent } from './types';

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

/** Star Power ranges: `tick = S 2 length` events, in seconds of audio. */
function parseStarRanges(entries: Entry[], offset: number, toSeconds: (tick: number) => number): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  for (const [key, value] of entries) {
    const [type, kind, lengthText] = value.split(/\s+/);
    const tick = Number(key);
    const length = Number(lengthText);
    if (type !== 'S' || kind !== '2' || !Number.isInteger(tick) || tick < 0 || !(length > 0)) continue;
    ranges.push({ start: toSeconds(tick) + offset, end: toSeconds(tick + length) + offset });
  }
  return ranges.sort((a, b) => a.start - b.start);
}

/** `E "section Verse 1"`, or `E "[section verse_1]"` in charts converted from MIDI. */
const SECTION_EVENT = /^E\s+"\[?(?:section|prc)[ _](.+?)\]?"$/i;

function sectionName(raw: string): string {
  const name = raw.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function parseSections(entries: Entry[], offset: number, toSeconds: (tick: number) => number): Section[] {
  const found: { tick: number; name: string }[] = [];
  for (const [key, value] of entries) {
    const tick = Number(key);
    const match = SECTION_EVENT.exec(value);
    if (!match || !Number.isFinite(tick) || tick < 0) continue;
    found.push({ tick, name: sectionName(match[1]!) || 'Section' });
  }
  return found.sort((a, b) => a.tick - b.tick).map(({ tick, name }) => ({ name, time: toSeconds(tick) + offset }));
}

function parseTrack(entries: Entry[], resolution: number, offset: number, toSeconds: (tick: number) => number): Note[] {
  const byTick = new Map<number, { mask: number; length: number }>();
  for (const [key, value] of entries) {
    const [type, laneText, lengthText] = value.split(/\s+/);
    if (type !== 'N') continue;
    const tick = Number(key);
    const lane = Number(laneText);
    const length = Number(lengthText);
    // Lanes 5+ are modifiers (forced, tap) or open notes, which this game does not use.
    if (!Number.isInteger(tick) || tick < 0 || !Number.isInteger(lane) || lane < 0 || lane >= LANE_COUNT) continue;
    const note = byTick.get(tick) ?? { mask: 0, length: 0 };
    note.mask |= 1 << lane;
    // Chords share one sustain: the longest of their lanes.
    if (Number.isFinite(length)) note.length = Math.max(note.length, length);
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

/**
 * Parses the text of a `.chart` file.
 * @param extraOffset seconds added to every note (from `song.ini` delay).
 */
export function parseChart(text: string, extraOffset = 0): Chart {
  const sections = readSections(text);

  const song = new Map(sections.get('Song') ?? []);
  const resolution = Number(song.get('Resolution')) || 192;
  const offset = (Number(song.get('Offset')) || 0) + extraOffset;

  const tempos: TempoEvent[] = [];
  const timeSignatures: TimeSignatureEvent[] = [];
  for (const [key, value] of sections.get('SyncTrack') ?? []) {
    const tick = Number(key);
    const [type, first, second] = value.split(/\s+/);
    const number = Number(first);
    if (!Number.isFinite(tick) || !(number > 0)) continue;
    // BPM is stored ×1000; the time-signature denominator is stored as a power of two.
    if (type === 'B') tempos.push({ tick, bpm: number / 1000 });
    else if (type === 'TS') {
      timeSignatures.push({ tick, numerator: number, denominator: 2 ** (second === undefined ? 2 : Number(second)) });
    }
  }

  const toSeconds = createTickConverter(tempos, resolution);
  const toBeats = createBeatConverter(tempos, resolution, offset);
  const chart: Chart = { resolution, offset, tempos, timeSignatures, tracks: {} };
  for (const difficulty of DIFFICULTIES) {
    const entries = sections.get(`${difficulty}Single`);
    if (!entries) continue;
    const notes = parseTrack(entries, resolution, offset, toSeconds);
    if (notes.length === 0) continue;
    chart.tracks[difficulty] = notes;
    const phrases = phrasesFromRanges(difficulty, notes, parseStarRanges(entries, offset, toSeconds), toBeats);
    if (phrases.length > 0) (chart.phrases ??= {})[difficulty] = phrases;
  }
  const named = parseSections(sections.get('Events') ?? [], offset, toSeconds);
  if (named.length > 0) chart.sections = named;
  return chart;
}
