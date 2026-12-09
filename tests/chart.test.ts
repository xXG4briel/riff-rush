import { describe, expect, it } from 'vitest';
import { demoChart, DEMO_DURATION } from '../src/audio/demoScore';
import { parseSongIni } from '../src/chart/ini';
import { parseChart } from '../src/chart/parser';
import { createTickConverter } from '../src/chart/tempo';
import { DIFFICULTIES } from '../src/chart/types';

const CHART = `﻿[Song]\r
{\r
  Name = "Test"\r
  Offset = 0.5\r
  Resolution = 192\r
}\r
[SyncTrack]\r
{\r
  0 = TS 4\r
  0 = B 120000\r
  768 = B 60000\r
  768 = TS 6 3\r
}\r
[Events]\r
{\r
  0 = E "section intro"\r
}\r
[SomethingNew]\r
{\r
  garbage\r
}\r
[ExpertSingle]\r
{\r
  960 = N 4 0\r
  0 = N 0 0\r
  384 = N 1 192\r
  384 = N 2 0\r
  384 = N 5 0\r
  576 = N 7 0\r
  768 = S 2 100\r
}\r
[EasySingle]\r
{\r
  192 = N 0 0\r
}\r
`;

describe('tick conversion', () => {
  it('accumulates time across BPM changes', () => {
    const toSeconds = createTickConverter([{ tick: 768, bpm: 60 }, { tick: 0, bpm: 120 }], 192);
    expect(toSeconds(384)).toBeCloseTo(1);
    expect(toSeconds(768)).toBeCloseTo(2);
    expect(toSeconds(960)).toBeCloseTo(3);
  });

  it('assumes 120 BPM until the first tempo event', () => {
    expect(createTickConverter([], 192)(192)).toBeCloseTo(0.5);
  });
});

describe('.chart parser', () => {
  const chart = parseChart(CHART);

  it('reads song and sync data', () => {
    expect(chart.resolution).toBe(192);
    expect(chart.offset).toBe(0.5);
    expect(chart.tempos).toEqual([{ tick: 0, bpm: 120 }, { tick: 768, bpm: 60 }]);
    expect(chart.timeSignatures).toEqual([
      { tick: 0, numerator: 4, denominator: 4 },
      { tick: 768, numerator: 6, denominator: 8 },
    ]);
  });

  it('builds sorted notes, merging chords and skipping non-lane events', () => {
    expect(chart.tracks.Expert).toEqual([
      { time: 0.5, mask: 0b00001, duration: 0, beats: 0 },
      { time: 1.5, mask: 0b00110, duration: 0.5, beats: 1 },
      { time: 3.5, mask: 0b10000, duration: 0, beats: 0 },
    ]);
    expect(chart.tracks.Easy).toHaveLength(1);
    expect(chart.tracks.Hard).toBeUndefined();
  });

  it('adds the song.ini delay', () => {
    expect(parseChart(CHART, 0.1).tracks.Easy![0]!.time).toBeCloseTo(1.1);
  });

  it('does not throw on garbage', () => {
    expect(parseChart('not a chart {{{ ]').tracks).toEqual({});
  });
});

describe('song.ini', () => {
  it('reads keys case-insensitively from [song]', () => {
    expect(parseSongIni('[Song]\nName = A = B\nARTIST=Me\ndelay = -20')).toEqual({ name: 'A = B', artist: 'Me', delay: -20 });
  });
});

describe('demo chart', () => {
  const chart = demoChart();

  it('is about 60 seconds with every difficulty', () => {
    expect(DEMO_DURATION).toBeGreaterThan(55);
    expect(DEMO_DURATION).toBeLessThan(65);
    for (const difficulty of DIFFICULTIES) expect(chart.tracks[difficulty]!.length).toBeGreaterThan(20);
  });

  it('has ordered, non-overlapping notes that fit the song', () => {
    for (const difficulty of DIFFICULTIES) {
      const notes = chart.tracks[difficulty]!;
      notes.forEach((note, i) => {
        expect(note.mask).toBeGreaterThan(0);
        expect(note.mask).toBeLessThan(32);
        const next = notes[i + 1];
        if (next) expect(note.time + note.duration).toBeLessThan(next.time);
        expect(note.time + note.duration).toBeLessThan(DEMO_DURATION);
      });
    }
  });
});
