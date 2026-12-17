import { describe, expect, it } from 'vitest';
import { parseMidiChart } from '../src/chart/midi';

// Builds Standard MIDI Files by hand so every feature of the reader is exercised.
const varint = (value: number): number[] => {
  const out = [value & 0x7f];
  for (let v = value >> 7; v > 0; v >>= 7) out.unshift((v & 0x7f) | 0x80);
  return out;
};
const text = (s: string) => [...s].map((c) => c.charCodeAt(0));
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

type Event = [tick: number, bytes: number[]];
const meta = (type: number, body: number[]): number[] => [0xff, type, ...varint(body.length), ...body];
const named = (name: string) => meta(0x03, text(name));
const on = (note: number) => [0x90, note, 100];
const off = (note: number) => [0x80, note, 0];

function track(events: Event[], runningStatus = false): number[] {
  const body: number[] = [];
  let last = 0;
  let status = -1;
  for (const [tick, bytes] of [...events].sort((a, b) => a[0] - b[0])) {
    body.push(...varint(tick - last));
    last = tick;
    // With running status, a repeated status byte is left out.
    if (runningStatus && bytes[0] === status && bytes[0]! < 0xf0) body.push(...bytes.slice(1));
    else body.push(...bytes);
    status = bytes[0]!;
  }
  body.push(0, ...meta(0x2f, []));
  return [...text('MTrk'), ...u32(body.length), ...body];
}

function midi(division: number, ...tracks: number[][]): Uint8Array {
  return new Uint8Array([...text('MThd'), ...u32(6), 0, 1, 0, tracks.length, division >> 8, division & 255, ...tracks.flat()]);
}

/** 120 BPM until tick 1920, then 60 BPM; 4/4. */
const tempo = track([
  [0, named('tempo')],
  [0, meta(0x51, [0x07, 0xa1, 0x20])],
  [0, meta(0x58, [4, 2, 24, 8])],
  [1920, meta(0x51, [0x0f, 0x42, 0x40])],
]);
const events = track([
  [0, named('EVENTS')],
  [0, meta(0x01, text('[section intro]'))],
  [1920, meta(0x01, text('[prc_verse_1]'))],
  [1920, meta(0x01, text('[lighting (flare)]'))],
]);

describe('notes.mid charts', () => {
  const guitar = track(
    [
      [0, named('PART GUITAR')],
      // Expert: green at beat 0 (short), red+yellow chord at beat 1, orange sustain at beat 4.
      [0, on(96)],
      [60, off(96)],
      [480, on(97)],
      [480, on(98)],
      [520, off(97)],
      [520, off(98)],
      [1920, on(100)],
      [2880, [0x90, 100, 0]], // note on with velocity 0 = note off
      // Easy: blue at beat 1.
      [480, on(63)],
      [500, off(63)],
      // Star Power over the first two Expert notes.
      [0, on(116)],
      [960, off(116)],
      // Forced and open markers are ignored.
      [480, on(101)],
      [490, off(101)],
    ],
    true,
  );
  const chart = parseMidiChart(midi(480, tempo, events, guitar));

  it('reads notes, chords and the tempo map', () => {
    const expert = chart.tracks.Expert!;
    expect(expert.map((n) => n.mask)).toEqual([0b00001, 0b00110, 0b10000]);
    expect(expert[0]!.time).toBeCloseTo(0);
    expect(expert[1]!.time).toBeCloseTo(0.5);
    expect(expert[2]!.time).toBeCloseTo(2);
    expect(chart.resolution).toBe(480);
    expect(chart.timeSignatures).toEqual([{ tick: 0, numerator: 4, denominator: 4 }]);
    expect(chart.tempos.map((t) => Math.round(t.bpm))).toEqual([120, 60]);
  });

  it('turns only notes of a third of a beat or more into sustains', () => {
    const expert = chart.tracks.Expert!;
    expect(expert[0]!.duration).toBe(0);
    expect(expert[1]!.duration).toBe(0);
    // Two beats at 60 BPM.
    expect(expert[2]!.duration).toBeCloseTo(2);
    expect(expert[2]!.beats).toBeCloseTo(2);
    const strict = parseMidiChart(midi(480, tempo, events, guitar), { sustainCutoff: 2000 });
    expect(strict.tracks.Expert![2]!.duration).toBe(0);
  });

  it('reads each difficulty from its own notes', () => {
    expect(chart.tracks.Easy!.map((n) => [n.time, n.mask])).toEqual([[0.5, 0b01000]]);
    expect(chart.tracks.Hard).toBeUndefined();
  });

  it('reads Star Power and named sections', () => {
    expect(chart.phrases?.Expert?.[0]?.noteIds).toEqual([0, 1]);
    expect(chart.phrases?.Easy?.[0]?.noteIds).toEqual([0]);
    expect(chart.sections).toEqual([
      { name: 'Intro', time: 0 },
      { name: 'Verse 1', time: 2 },
    ]);
  });

  it('applies the song.ini delay', () => {
    const late = parseMidiChart(midi(480, tempo, events, guitar), { extraOffset: 0.25 });
    expect(late.tracks.Expert![0]!.time).toBeCloseTo(0.25);
    expect(late.sections![0]!.time).toBeCloseTo(0.25);
  });

  it('gives an empty chart without a guitar part', () => {
    expect(parseMidiChart(midi(480, tempo, events, track([[0, named('PART DRUMS')], [0, on(96)], [10, off(96)]]))).tracks).toEqual({});
  });

  it('refuses files that are not MIDI or are cut short', () => {
    expect(() => parseMidiChart(new Uint8Array([1, 2, 3]))).toThrow();
    const whole = midi(480, tempo, events, guitar);
    expect(() => parseMidiChart(whole.subarray(0, whole.length - 30))).toThrow();
  });
});
