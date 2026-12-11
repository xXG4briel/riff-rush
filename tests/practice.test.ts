import { describe, expect, it } from 'vitest';
import { stretch } from '../src/audio/stretch';
import { parseChart } from '../src/chart/parser';
import type { Chart, Note } from '../src/chart/types';
import { Judge } from '../src/game/judge';
import { PRACTICE_PREROLL, PRACTICE_TAIL, practiceRange, practiceSections } from '../src/game/practice';
import { parseChartData } from '../src/net/songpack';

const note = (time: number, duration = 0): Note => ({ time, mask: 1, duration, beats: duration * 2 });

/** 120 BPM in 4/4: a bar is 2 s. */
const chart = (extra: Partial<Chart> = {}): Chart => ({
  resolution: 192,
  offset: 0,
  tempos: [{ tick: 0, bpm: 120 }],
  timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
  tracks: {},
  ...extra,
});

describe('chart sections', () => {
  const text = `[Song]
{
  Resolution = 192
  Offset = 0.5
}
[SyncTrack]
{
  0 = B 120000
}
[Events]
{
  768 = E "section Verse 1"
  0 = E "[section intro_riff]"
  384 = E "lyric hello"
}
[ExpertSingle]
{
  0 = N 0 0
}`;

  it('reads named sections in order, in seconds of audio', () => {
    expect(parseChart(text).sections).toEqual([
      { name: 'Intro riff', time: 0.5 },
      { name: 'Verse 1', time: 2.5 },
    ]);
  });

  it('survives storage and keeps charts without sections working', () => {
    const parsed = parseChart(text);
    expect(parseChartData(JSON.parse(JSON.stringify(parsed)))?.sections).toEqual(parsed.sections);
    expect(parseChartData(JSON.parse(JSON.stringify({ ...parsed, sections: undefined })))?.sections).toBeUndefined();
    expect(parseChartData({ ...parsed, sections: [{ name: 3, time: 'x' }] })?.sections).toBeUndefined();
  });
});

describe('practice sections', () => {
  it('uses named sections, giving empty ones to the part before', () => {
    const notes = [note(1), note(5), note(11)];
    const parts = practiceSections(chart({ sections: [{ name: 'Intro', time: 2 }, { name: 'Verse', time: 4 }, { name: 'Break', time: 8 }, { name: 'Solo', time: 10 }] }), notes);
    expect(parts.map((p) => [p.name, p.start, p.end, p.notes])).toEqual([
      // The note before the first section belongs to it.
      ['Intro', 1, 4, 1],
      ['Verse', 4, 10, 1],
      ['Solo', 10, 11 + PRACTICE_TAIL, 1],
    ]);
  });

  it('falls back to groups of eight bars', () => {
    const notes = [note(0), note(17), note(40)];
    const parts = practiceSections(chart(), notes);
    expect(parts.map((p) => [p.name, p.start])).toEqual([
      ['Bars 1–8', 0],
      ['Bars 9–16', 16],
      ['Bars 17–21', 32],
    ]);
  });

  it('follows time-signature changes', () => {
    // 3/4 from bar 2 on: bars of 1.5 s after the first 2 s.
    const parts = practiceSections(chart({ timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }, { tick: 768, numerator: 3, denominator: 4 }] }), [note(0), note(13)]);
    expect(parts[1]!.start).toBeCloseTo(2 + 7 * 1.5);
  });

  it('has nothing to offer without notes', () => {
    expect(practiceSections(chart(), [])).toEqual([]);
  });
});

describe('practice range', () => {
  const notes = [note(1), note(10, 1), note(12), note(19, 4), note(30)];

  it('keeps the part, starting with a short pre-roll', () => {
    const range = practiceRange(notes, { start: 9, end: 20, speed: 1 });
    expect(range.audioStart).toBe(10 - PRACTICE_PREROLL);
    expect(range.audioEnd).toBe(20 + PRACTICE_TAIL);
    expect(range.notes.map((n) => n.time)).toEqual([2, 4, 11]);
    // The last sustain is cut where the audio ends.
    expect(range.notes[2]!.duration).toBe(2);
    expect(range.notes[2]!.beats).toBeCloseTo(4);
  });

  it('spreads notes out when slowed down', () => {
    const range = practiceRange(notes, { start: 9, end: 20, speed: 0.5 });
    expect(range.notes.map((n) => n.time)).toEqual([4, 8, 22]);
    expect(range.notes[0]!.duration).toBe(2);
    // Sustain points are those of the real song.
    expect(range.notes[0]!.beats).toBe(2);
  });

  it('never starts before the song', () => {
    expect(practiceRange(notes, { start: 0, end: 5, speed: 1 }).audioStart).toBe(0);
  });
});

describe('stretch', () => {
  const rate = 8000;
  const tone = Float32Array.from({ length: rate }, (_, i) => Math.sin((2 * Math.PI * 200 * i) / rate));
  const idle = () => Promise.resolve();

  it('cuts without changing anything at normal speed', async () => {
    const [out] = await stretch({ channels: [tone], sampleRate: rate }, 0.25, 0.5, 1, idle);
    expect(out!.length).toBe(rate / 4);
    expect(out![10]).toBe(tone[rate / 4 + 10]);
  });

  it('makes audio longer and keeps its pitch', async () => {
    const [out] = await stretch({ channels: [tone], sampleRate: rate }, 0, 1, 0.5, idle);
    expect(out!.length).toBe(2 * rate);
    // Count upward zero crossings in the middle second: still about 200 per second.
    let crossings = 0;
    for (let i = rate / 2 + 1; i < rate * 1.5; i++) if (out![i - 1]! < 0 && out![i]! >= 0) crossings++;
    expect(crossings).toBeGreaterThan(190);
    expect(crossings).toBeLessThan(210);
    // And its level.
    const peak = out!.slice(rate / 2, rate * 1.5).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(peak).toBeGreaterThan(0.8);
    expect(peak).toBeLessThan(1.2);
  });
});

describe('no-fail judge', () => {
  it('lets the meter empty without failing', () => {
    const judge = new Judge(Array.from({ length: 40 }, (_, i) => note(i)));
    judge.noFail = true;
    judge.update(100);
    expect(judge.meter).toBe(0);
    expect(judge.failed).toBe(false);
    expect(judge.missed).toBe(40);
  });
});
