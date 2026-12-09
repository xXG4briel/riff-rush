// Automatic charts: find the attacks in the audio (spectral flux) and turn them into notes.
// Notes sit on the detected times themselves, so no tempo estimate is needed.
import { withGeneratedPhrases } from './phrases';
import type { Chart, Difficulty, Note } from './types';

const FRAME = 1024;
const HOP = 256;
/** Bins used for analysis, up to roughly 11 kHz. */
const BINS = FRAME / 4;
const PLACEHOLDER_BPM = 120;
const SUSTAIN_MIN = 0.4;
const SUSTAIN_GAP = 0.15;
const SUSTAIN_MAX = 2;

const RULES: Record<Difficulty, { gap: number; lanes: number; chordShare: number }> = {
  Expert: { gap: 0.12, lanes: 5, chordShare: 0.15 },
  Hard: { gap: 0.22, lanes: 5, chordShare: 0.08 },
  Medium: { gap: 0.4, lanes: 4, chordShare: 0 },
  Easy: { gap: 0.7, lanes: 3, chordShare: 0 },
};

interface Onset {
  time: number;
  strength: number;
  /** Spectral centroid of what is new: low sounds go left, high sounds go right. */
  pitch: number;
  /** Seconds the sound keeps ringing. */
  ring: number;
}

/** In-place radix-2 FFT. */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const angle = (-2 * Math.PI) / size;
    const half = size >> 1;
    for (let k = 0; k < half; k++) {
      const cos = Math.cos(angle * k);
      const sin = Math.sin(angle * k);
      for (let a = k; a < n; a += size) {
        const b = a + half;
        const tr = re[b]! * cos - im[b]! * sin;
        const ti = re[b]! * sin + im[b]! * cos;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a] = re[a]! + tr;
        im[a] = im[a]! + ti;
      }
    }
  }
}

function detectOnsets(channels: readonly Float32Array[], sampleRate: number): Onset[] {
  const length = channels[0]?.length ?? 0;
  const frames = Math.max(0, Math.floor((length - FRAME) / HOP) + 1);
  const flux = new Float64Array(frames);
  const pitch = new Float64Array(frames);
  const energy = new Float64Array(frames);
  const window = Float64Array.from({ length: FRAME }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FRAME));
  const re = new Float64Array(FRAME);
  const im = new Float64Array(FRAME);
  const previous = new Float64Array(BINS);

  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < FRAME; i++) {
      let sample = 0;
      for (const channel of channels) sample += channel[f * HOP + i]!;
      re[i] = (sample / channels.length) * window[i]!;
      im[i] = 0;
    }
    fft(re, im);
    let weighted = 0;
    for (let bin = 1; bin < BINS; bin++) {
      const magnitude = Math.log1p(Math.hypot(re[bin]!, im[bin]!));
      const rise = Math.max(0, magnitude - previous[bin]!);
      previous[bin] = magnitude;
      flux[f]! += rise;
      weighted += rise * bin;
      energy[f]! += magnitude;
    }
    pitch[f] = flux[f]! > 0 ? weighted / flux[f]! : 0;
  }

  const seconds = HOP / sampleRate;
  const around = Math.round(0.4 / seconds);
  const neighbours = Math.max(1, Math.round(0.03 / seconds));
  const loudest = flux.reduce((max, v) => Math.max(max, v), 0);
  const onsets: Onset[] = [];
  let sum = 0;
  let from = 0;
  let to = 0;
  // The first frame is skipped: everything is "new" there.
  for (let f = 1; f < frames; f++) {
    while (to < Math.min(frames, f + around)) sum += flux[to++]!;
    while (from < f - around) sum -= flux[from++]!;
    const value = flux[f]!;
    // A peak must stand out from its surroundings and not be mere background noise.
    if (value < (sum / (to - from)) * 1.5 || value < loudest * 0.05) continue;
    let isPeak = true;
    for (let j = Math.max(0, f - neighbours); j <= Math.min(frames - 1, f + neighbours); j++) {
      if (flux[j]! > value || (flux[j] === value && j < f)) isPeak = false;
    }
    if (!isPeak) continue;

    let end = f;
    while (end + 1 < frames && end - f < SUSTAIN_MAX / seconds && energy[end + 1]! > energy[f]! * 0.75) end++;
    // The flux rises when an attack enters the later part of the window.
    const time = (f * HOP + FRAME * 0.75) / sampleRate;
    onsets.push({ time, strength: value, pitch: pitch[f]!, ring: (end - f) * seconds });
  }
  return onsets;
}

/** Strongest onsets first, keeping at least `gap` seconds between notes. */
function thin(onsets: readonly Onset[], gap: number): Onset[] {
  const kept: Onset[] = [];
  for (const onset of [...onsets].sort((a, b) => b.strength - a.strength)) {
    let low = 0;
    let high = kept.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (kept[mid]!.time < onset.time) low = mid + 1;
      else high = mid;
    }
    const clear = (other: Onset | undefined) => !other || Math.abs(other.time - onset.time) >= gap;
    if (clear(kept[low - 1]) && clear(kept[low])) kept.splice(low, 0, onset);
  }
  return kept;
}

function trackFor(onsets: readonly Onset[], difficulty: Difficulty): Note[] {
  const { gap, lanes, chordShare } = RULES[difficulty];
  const chosen = thin(onsets, gap);
  const pitches = chosen.map((o) => o.pitch).sort((a, b) => a - b);
  const strengths = chosen.map((o) => o.strength).sort((a, b) => b - a);
  const chordAbove = strengths[Math.floor(strengths.length * chordShare)] ?? Infinity;

  return chosen.map((onset, i) => {
    // Ranking the pitches uses every lane, whatever the song's register.
    const lane = Math.min(lanes - 1, Math.floor((pitches.indexOf(onset.pitch) / pitches.length) * lanes));
    let mask = 1 << lane;
    if (chordShare > 0 && onset.strength > chordAbove) mask |= 1 << (lane + 1 < lanes ? lane + 1 : lane - 1);
    const room = (chosen[i + 1]?.time ?? Infinity) - onset.time - SUSTAIN_GAP;
    const held = Math.min(onset.ring, room, SUSTAIN_MAX);
    const duration = held >= SUSTAIN_MIN ? held : 0;
    return { time: onset.time, mask, duration, beats: (duration * PLACEHOLDER_BPM) / 60 };
  });
}

export function generateChart(channels: readonly Float32Array[], sampleRate: number): Chart {
  const onsets = detectOnsets(channels, sampleRate);
  return withGeneratedPhrases({
    resolution: 192,
    offset: 0,
    tempos: [{ tick: 0, bpm: PLACEHOLDER_BPM }],
    timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
    tracks: {
      Expert: trackFor(onsets, 'Expert'),
      Hard: trackFor(onsets, 'Hard'),
      Medium: trackFor(onsets, 'Medium'),
      Easy: trackFor(onsets, 'Easy'),
    },
  });
}
