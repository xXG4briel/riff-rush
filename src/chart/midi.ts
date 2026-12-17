// Reads `notes.mid` charts, the format most community charts use: a Standard MIDI File
// where each instrument is a named track and each difficulty is a range of note numbers.
import { tr } from '../i18n';
import { buildChart, sectionName, type RawChart, type RawNote } from './parser';
import type { Chart, Difficulty } from './types';

/** First note number of each difficulty's five frets in `PART GUITAR`. */
const FIRST_NOTE: Record<Difficulty, number> = { Expert: 96, Hard: 84, Medium: 72, Easy: 60 };
const STAR_POWER_NOTE = 116;

interface MidiEvent {
  tick: number;
  /** Note on (with velocity > 0) or note off. */
  note?: { number: number; on: boolean };
  /** Meta event type and body. */
  meta?: { type: number; body: Uint8Array };
}

interface MidiTrack {
  name: string;
  events: MidiEvent[];
}

class Reader {
  pos = 0;
  constructor(readonly bytes: Uint8Array) {}

  byte(): number {
    if (this.pos >= this.bytes.length) throw new Error(tr('notes.mid is cut short.', 'o notes.mid está incompleto.'));
    return this.bytes[this.pos++]!;
  }

  uint(size: number): number {
    let value = 0;
    for (let i = 0; i < size; i++) value = value * 256 + this.byte();
    return value;
  }

  /** Variable-length quantity: 7 bits per byte, high bit set on every byte but the last. */
  varint(): number {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const b = this.byte();
      value = value * 128 + (b & 0x7f);
      if (!(b & 0x80)) return value;
    }
    throw new Error(tr('notes.mid is damaged.', 'o notes.mid está danificado.'));
  }

  text(size: number): string {
    return String.fromCharCode(...this.take(size));
  }

  take(size: number): Uint8Array {
    if (this.pos + size > this.bytes.length) throw new Error(tr('notes.mid is cut short.', 'o notes.mid está incompleto.'));
    const out = this.bytes.subarray(this.pos, this.pos + size);
    this.pos += size;
    return out;
  }
}

function readTrack(reader: Reader, end: number): MidiTrack {
  const events: MidiEvent[] = [];
  let name = '';
  let tick = 0;
  let status = 0;
  while (reader.pos < end) {
    tick += reader.varint();
    const first = reader.byte();
    // Running status: a data byte repeats the previous status.
    if (first & 0x80) status = first;
    else reader.pos--;
    if (status === 0xff) {
      const type = reader.byte();
      const body = reader.take(reader.varint());
      if (type === 0x03 && !name) name = String.fromCharCode(...body);
      if (type === 0x2f) break;
      events.push({ tick, meta: { type, body } });
    } else if (status === 0xf0 || status === 0xf7) {
      // System exclusive: open notes and tap markers, which this game does not use.
      reader.take(reader.varint());
    } else {
      const kind = status & 0xf0;
      if (kind < 0x80) throw new Error(tr('notes.mid is damaged.', 'o notes.mid está danificado.'));
      const number = reader.byte();
      const velocity = kind === 0xc0 || kind === 0xd0 ? 0 : reader.byte();
      // A note on with velocity 0 is a note off.
      if (kind === 0x90) events.push({ tick, note: { number, on: velocity > 0 } });
      else if (kind === 0x80) events.push({ tick, note: { number, on: false } });
    }
  }
  reader.pos = end;
  return { name, events };
}

function readMidi(bytes: Uint8Array): { division: number; tracks: MidiTrack[] } {
  const reader = new Reader(bytes);
  if (bytes.length < 14 || reader.text(4) !== 'MThd') throw new Error(tr('notes.mid is not a MIDI file.', 'o notes.mid não é um arquivo MIDI.'));
  const headerEnd = reader.uint(4) + reader.pos;
  reader.uint(2); // format: 0 and 1 are read the same way
  const count = reader.uint(2);
  const division = reader.uint(2);
  if (division & 0x8000 || division === 0) throw new Error(tr('notes.mid uses a timing this game does not read.', 'o notes.mid usa uma marcação de tempo que o jogo não lê.'));
  reader.pos = headerEnd;
  const tracks: MidiTrack[] = [];
  for (let i = 0; i < count && reader.pos < bytes.length; i++) {
    const id = reader.text(4);
    const end = reader.uint(4) + reader.pos;
    if (end > bytes.length) throw new Error(tr('notes.mid is cut short.', 'o notes.mid está incompleto.'));
    if (id === 'MTrk') tracks.push(readTrack(reader, end));
    else reader.pos = end;
  }
  return { division, tracks };
}

/** Pairs every note on with its note off, as [note number, start tick, end tick]. */
function noteSpans(events: readonly MidiEvent[]): [number, number, number][] {
  const open = new Map<number, number[]>();
  const spans: [number, number, number][] = [];
  for (const { tick, note } of events) {
    if (!note) continue;
    const starts = open.get(note.number) ?? [];
    if (note.on) {
      starts.push(tick);
      open.set(note.number, starts);
    } else if (starts.length > 0) {
      spans.push([note.number, starts.shift()!, tick]);
    }
  }
  return spans;
}

export interface MidiOptions {
  /** Seconds added to every note (from `song.ini` delay). */
  extraOffset?: number;
  /** Notes shorter than this many ticks are not sustains (`song.ini` sustain_cutoff_threshold). */
  sustainCutoff?: number;
}

/** Parses a `notes.mid` file into a chart of its lead guitar part. */
export function parseMidiChart(bytes: Uint8Array, { extraOffset = 0, sustainCutoff }: MidiOptions = {}): Chart {
  const { division, tracks } = readMidi(bytes);
  const raw: RawChart = { resolution: division, offset: extraOffset, tempos: [], timeSignatures: [], tracks: {}, stars: {}, sections: [] };

  // The tempo map lives in the first track.
  for (const { tick, meta } of tracks[0]?.events ?? []) {
    if (meta?.type === 0x51 && meta.body.length >= 3) {
      const microseconds = (meta.body[0]! << 16) | (meta.body[1]! << 8) | meta.body[2]!;
      if (microseconds > 0) raw.tempos.push({ tick, bpm: 60_000_000 / microseconds });
    } else if (meta?.type === 0x58 && meta.body.length >= 2) {
      raw.timeSignatures.push({ tick, numerator: meta.body[0]!, denominator: 2 ** meta.body[1]! });
    }
  }

  for (const { tick, meta } of tracks.find((t) => t.name === 'EVENTS')?.events ?? []) {
    if (meta?.type !== 0x01) continue;
    const name = sectionName(String.fromCharCode(...meta.body));
    if (name) raw.sections.push({ tick, name });
  }

  const guitar = tracks.find((t) => t.name === 'PART GUITAR' || t.name === 'T1 GEMS');
  if (guitar) {
    // Charts made for these games mark short notes with a tiny length; a third of a beat is the usual cutoff.
    const cutoff = sustainCutoff && sustainCutoff > 0 ? sustainCutoff : Math.round(division / 3);
    const spans = noteSpans(guitar.events);
    const stars = spans.filter(([number]) => number === STAR_POWER_NOTE).map(([, start, end]) => ({ tick: start, length: end - start }));
    for (const [difficulty, first] of Object.entries(FIRST_NOTE) as [Difficulty, number][]) {
      const notes: RawNote[] = [];
      for (const [number, start, end] of spans) {
        if (number < first || number > first + 4) continue;
        notes.push({ tick: start, lane: number - first, length: end - start >= cutoff ? end - start : 0 });
      }
      raw.tracks[difficulty] = notes;
      raw.stars[difficulty] = stars;
    }
  }
  return buildChart(raw);
}
