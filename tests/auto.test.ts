import { describe, expect, it } from 'vitest';
import { generateChart } from '../src/chart/auto';

const RATE = 44100;

/** Short decaying tones at the given times. */
function clicks(times: readonly number[], frequencies: readonly number[]): Float32Array {
  const out = new Float32Array(RATE * 12);
  times.forEach((time, n) => {
    const start = Math.round(time * RATE);
    for (let i = 0; i < RATE * 0.1; i++) {
      out[start + i] = Math.sin((2 * Math.PI * frequencies[n % frequencies.length]! * i) / RATE) * Math.exp(-i / 800);
    }
  });
  return out;
}

describe('automatic chart', () => {
  const times = Array.from({ length: 20 }, (_, i) => 1 + i * 0.5);
  const chart = generateChart([clicks(times, [200, 600, 1500, 4000])], RATE);

  it('places a note on every attack, within the Perfect window', () => {
    const notes = chart.tracks.Expert!;
    expect(notes).toHaveLength(times.length);
    notes.forEach((note, i) => expect(Math.abs(note.time - times[i]!)).toBeLessThan(0.02));
  });

  it('thins out easier difficulties and limits their lanes', () => {
    const easy = chart.tracks.Easy!;
    expect(easy.length).toBeLessThan(times.length);
    for (const note of easy) expect(note.mask).toBeLessThan(1 << 3);
  });

  it('puts higher sounds further right', () => {
    const [low, , , high] = chart.tracks.Expert!;
    expect(low!.mask & -low!.mask).toBeLessThan(high!.mask & -high!.mask);
  });

  it('follows the melody: a riff that climbs moves right, a repeated note keeps its lane', () => {
    // A low riff, like a guitar's: G2, B2, D3, G2, B2, D3...
    const riff = [98, 123.5, 146.8];
    const riffTimes = Array.from({ length: 12 }, (_, i) => 1 + i * 0.4);
    const notes = generateChart([clicks(riffTimes, riff)], RATE).tracks.Expert!;
    expect(notes).toHaveLength(riffTimes.length);
    const lanes = notes.map((note) => Math.log2(note.mask & -note.mask));
    expect(lanes[0]).toBeLessThan(lanes[1]!);
    expect(lanes[1]).toBeLessThan(lanes[2]!);
    expect(lanes[3]).toBe(lanes[0]);
    expect(lanes[4]).toBe(lanes[1]);
  });

  it('skips ghost notes: faint plucks over a note that is still ringing', () => {
    const out = new Float32Array(RATE * 6);
    const add = (time: number, frequency: number, gain: number, decay: number, seconds: number) => {
      const start = Math.round(time * RATE);
      for (let i = 0; i < RATE * seconds; i++) out[start + i]! += gain * Math.sin((2 * Math.PI * frequency * i) / RATE) * Math.exp(-i / decay);
    };
    for (const time of [1, 2, 3, 4]) add(time, 220, 1, 20000, 0.9);
    for (const time of [1.3, 2.3, 3.3]) add(time, 330, 0.12, 800, 0.1);
    const notes = generateChart([out], RATE).tracks.Expert!;
    expect(notes.map((note) => Math.round(note.time))).toEqual([1, 2, 3, 4]);
  });

  it('generates nothing from silence', () => {
    expect(generateChart([new Float32Array(RATE)], RATE).tracks.Expert).toEqual([]);
  });
});
