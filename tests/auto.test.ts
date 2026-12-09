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

  it('generates nothing from silence', () => {
    expect(generateChart([new Float32Array(RATE)], RATE).tracks.Expert).toEqual([]);
  });
});
