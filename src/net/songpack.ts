// A song on the wire: [4-byte header length][JSON header: name, artist, chart, parts][audio files].
// `parts` lists the byte size of each audio file when the song is split by instrument;
// without it the rest is one audio file, as older versions send.
// The receiver is not trusted, so the chart is rebuilt field by field and anything odd is refused.
import { DIFFICULTIES, type Chart, type Difficulty, type Note, type StarPhrase } from '../chart/types';

export const MAX_SONG_BYTES = 60 * 1024 ** 2;
const MAX_HEADER_BYTES = 8 * 1024 ** 2;
const MAX_NOTES = 50_000;
const MAX_PARTS = 16;

export interface PackedSong {
  name: string;
  artist: string;
  chart: Chart;
  /** One audio file, or one per instrument. */
  audio: Blob[];
}

export function packSong(meta: { name: string; artist: string; chart: Chart }, audio: readonly Blob[]): Blob {
  const header = new TextEncoder().encode(JSON.stringify(audio.length > 1 ? { ...meta, parts: audio.map((file) => file.size) } : meta));
  const length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, header.length);
  return new Blob([length, header, ...audio]);
}

const number = (value: unknown, min = 0): value is number => typeof value === 'number' && Number.isFinite(value) && value >= min;
const list = (value: unknown, max: number): value is unknown[] => Array.isArray(value) && value.length <= max;
const object = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

function parseNotes(value: unknown): Note[] | null {
  if (!list(value, MAX_NOTES)) return null;
  const notes: Note[] = [];
  let last = 0;
  for (const n of value) {
    if (!object(n) || !number(n.time) || !number(n.mask) || !Number.isInteger(n.mask) || n.mask > 31 || !number(n.duration) || !number(n.beats)) return null;
    if (n.time < last) return null;
    last = n.time;
    notes.push({ time: n.time, mask: n.mask, duration: n.duration, beats: n.beats });
  }
  return notes;
}

function parsePhrases(value: unknown, notes: number): StarPhrase[] | null {
  if (!list(value, 5000)) return null;
  const phrases: StarPhrase[] = [];
  for (const p of value) {
    if (!object(p) || typeof p.id !== 'string' || p.id.length > 64) return null;
    if (!number(p.startBeat) || !number(p.endBeat) || !number(p.start) || !number(p.end)) return null;
    if (!list(p.noteIds, MAX_NOTES) || !p.noteIds.every((i) => Number.isInteger(i) && (i as number) >= 0 && (i as number) < notes)) return null;
    phrases.push({ id: p.id, startBeat: p.startBeat, endBeat: p.endBeat, start: p.start, end: p.end, noteIds: p.noteIds as number[] });
  }
  return phrases;
}

export function parseChartData(value: unknown): Chart | null {
  if (!object(value) || !number(value.resolution, 1) || !number(value.offset, -3600)) return null;
  if (!list(value.tempos, 10_000) || !list(value.timeSignatures, 10_000) || !object(value.tracks)) return null;
  const tempos = [];
  for (const t of value.tempos) {
    if (!object(t) || !number(t.tick) || !number(t.bpm, 1e-3)) return null;
    tempos.push({ tick: t.tick, bpm: t.bpm });
  }
  const timeSignatures = [];
  for (const t of value.timeSignatures) {
    if (!object(t) || !number(t.tick) || !number(t.numerator, 1) || !number(t.denominator, 1)) return null;
    timeSignatures.push({ tick: t.tick, numerator: t.numerator, denominator: t.denominator });
  }
  const chart: Chart = { resolution: value.resolution, offset: value.offset, tempos, timeSignatures, tracks: {} };
  const phrases: Partial<Record<Difficulty, StarPhrase[]>> = {};
  for (const difficulty of DIFFICULTIES) {
    if (value.tracks[difficulty] === undefined) continue;
    const notes = parseNotes(value.tracks[difficulty]);
    if (!notes) return null;
    chart.tracks[difficulty] = notes;
    const raw = object(value.phrases) ? value.phrases[difficulty] : undefined;
    if (raw !== undefined) {
      const parsed = parsePhrases(raw, notes.length);
      if (!parsed) return null;
      phrases[difficulty] = parsed;
    }
  }
  if (Object.keys(phrases).length > 0) chart.phrases = phrases;
  // Sections only label the song: odd ones are dropped rather than refusing it.
  if (list(value.sections, 2000)) {
    const sections = value.sections.flatMap((s) => (object(s) && typeof s.name === 'string' && s.name.length <= 100 && number(s.time, -3600) ? [{ name: s.name, time: s.time }] : []));
    if (sections.length > 0) chart.sections = sections;
  }
  return chart;
}

export function unpackSong(bytes: ArrayBuffer): PackedSong | null {
  if (bytes.byteLength < 4 || bytes.byteLength > MAX_SONG_BYTES) return null;
  const length = new DataView(bytes).getUint32(0);
  if (length > MAX_HEADER_BYTES || 4 + length >= bytes.byteLength) return null;
  try {
    const header: unknown = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 4, length)));
    if (!object(header) || typeof header.name !== 'string' || typeof header.artist !== 'string') return null;
    if (header.name.length > 200 || header.artist.length > 200) return null;
    const chart = parseChartData(header.chart);
    if (!chart) return null;
    const start = 4 + length;
    if (header.parts === undefined) return { name: header.name, artist: header.artist, chart, audio: [new Blob([bytes.slice(start)])] };
    const parts = header.parts;
    if (!list(parts, MAX_PARTS) || parts.length === 0 || !parts.every((size) => Number.isInteger(size) && (size as number) > 0)) return null;
    if ((parts as number[]).reduce((a, b) => a + b, 0) !== bytes.byteLength - start) return null;
    const audio: Blob[] = [];
    let at = start;
    for (const size of parts as number[]) {
      audio.push(new Blob([bytes.slice(at, at + size)]));
      at += size;
    }
    return { name: header.name, artist: header.artist, chart, audio };
  } catch {
    return null;
  }
}
