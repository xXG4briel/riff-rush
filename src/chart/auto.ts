// Automatic charts: find the attacks in the audio (spectral flux) and turn them into notes.
// Notes sit on the detected times themselves, so no tempo estimate is needed.
// The lane follows the pitch of each note compared with the notes around it, so a riff
// that climbs moves right, whatever the register of the song.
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
/** A longer window for the pitch of a note: 4096 samples tell apart the low notes of a guitar. */
const PITCH_FRAME = 4096;
/** Pitches searched, as MIDI notes: E2 (the low string of a guitar) to C7. */
const LOWEST_NOTE = 40;
const HIGHEST_NOTE = 96;
/** Harmonics summed for each candidate pitch, with their weights: the fundamental counts most. */
const HARMONIC_WEIGHTS = [1, 0.8, 0.6, 0.4];
/**
 * An attack weaker than this share of the strongest one nearby is a ghost note, cymbal wash or
 * noise over a chord that is still ringing, unless the sound clearly gets louder there.
 */
const PROMINENCE = 0.45;
/** Loudness after an attack over loudness just before it: a real note at least doubles it. */
const CLEAR_RISE = 2;
/** How long after an attack its loudness is measured, and the stretch just before it. */
const LEVEL_SPAN = 0.06;
const BEFORE_FROM = 0.05;
const BEFORE_TO = 0.015;
const PROMINENCE_SPAN = 1.5;
/** Notes compared with each other to pick lanes: a few bars around each note. */
const CONTOUR_SPAN = 4;

const RULES: Record<Difficulty, { gap: number; lanes: number; chordShare: number }> = {
  Expert: { gap: 0.12, lanes: 5, chordShare: 0.15 },
  Hard: { gap: 0.22, lanes: 5, chordShare: 0.08 },
  Medium: { gap: 0.4, lanes: 4, chordShare: 0 },
  Easy: { gap: 0.7, lanes: 3, chordShare: 0 },
};

interface Onset {
  time: number;
  strength: number;
  /** The note heard right after the attack, as a MIDI number: low notes go left, high notes go right. */
  pitch: number;
  /** Seconds the sound keeps ringing. */
  ring: number;
  /** How many times louder the sound is just after the attack than just before it. */
  rise: number;
}

/** RMS of the mixed channels between two sample positions. */
function rms(channels: readonly Float32Array[], from: number, to: number): number {
  const length = channels[0]?.length ?? 0;
  let sum = 0;
  let count = 0;
  for (let i = Math.max(0, from); i < Math.min(length, to); i++) {
    let sample = 0;
    for (const channel of channels) sample += channel[i]!;
    sample /= channels.length;
    sum += sample * sample;
    count++;
  }
  return count ? Math.sqrt(sum / count) : 0;
}

/** The loudest 10 ms after the attack over the level just before it. */
function loudnessRise(channels: readonly Float32Array[], sampleRate: number, start: number): number {
  const block = Math.max(1, Math.round(sampleRate * 0.01));
  let after = 0;
  for (let from = start; from < start + sampleRate * LEVEL_SPAN; from += block) after = Math.max(after, rms(channels, from, from + block));
  const before = rms(channels, start - Math.round(sampleRate * BEFORE_FROM), start - Math.round(sampleRate * BEFORE_TO));
  return after / (before + 1e-4);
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

/** The strongest pitch in the `PITCH_FRAME` samples from `start`, by summing the harmonics of each candidate. */
function dominantPitch(channels: readonly Float32Array[], sampleRate: number, start: number, scratch: { re: Float64Array; im: Float64Array; window: Float64Array }): number {
  const { re, im, window } = scratch;
  const length = channels[0]?.length ?? 0;
  for (let i = 0; i < PITCH_FRAME; i++) {
    let sample = 0;
    if (start + i < length) for (const channel of channels) sample += channel[start + i]!;
    re[i] = (sample / channels.length) * window[i]!;
    im[i] = 0;
  }
  fft(re, im);
  const half = PITCH_FRAME / 2;
  const magnitude = (frequency: number): number => {
    const bin = Math.round((frequency * PITCH_FRAME) / sampleRate);
    return bin < half ? Math.hypot(re[bin]!, im[bin]!) : 0;
  };
  let best = -1;
  let pitch = LOWEST_NOTE;
  for (let note = LOWEST_NOTE; note <= HIGHEST_NOTE; note++) {
    const frequency = 440 * 2 ** ((note - 69) / 12);
    let score = 0;
    HARMONIC_WEIGHTS.forEach((weight, h) => (score += weight * magnitude(frequency * (h + 1))));
    if (score > best) {
      best = score;
      pitch = note;
    }
  }
  return pitch;
}

function detectOnsets(channels: readonly Float32Array[], sampleRate: number): Onset[] {
  const length = channels[0]?.length ?? 0;
  const frames = Math.max(0, Math.floor((length - FRAME) / HOP) + 1);
  const flux = new Float64Array(frames);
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
    for (let bin = 1; bin < BINS; bin++) {
      const magnitude = Math.log1p(Math.hypot(re[bin]!, im[bin]!));
      const rise = Math.max(0, magnitude - previous[bin]!);
      previous[bin] = magnitude;
      flux[f]! += rise;
      energy[f]! += magnitude;
    }
  }
  const scratch = {
    re: new Float64Array(PITCH_FRAME),
    im: new Float64Array(PITCH_FRAME),
    window: Float64Array.from({ length: PITCH_FRAME }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / PITCH_FRAME)),
  };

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
    const start = Math.round(time * sampleRate);
    const pitch = dominantPitch(channels, sampleRate, start, scratch);
    onsets.push({ time, strength: value, pitch, ring: (end - f) * seconds, rise: loudnessRise(channels, sampleRate, start) });
  }
  return prominent(onsets);
}

/** Drops weak attacks that add little to what is already sounding: notes follow what stands out in the mix. */
function prominent(onsets: readonly Onset[]): Onset[] {
  return onsets.filter((onset) => {
    let strongest = 0;
    for (const other of onsets) {
      if (Math.abs(other.time - onset.time) <= PROMINENCE_SPAN) strongest = Math.max(strongest, other.strength);
    }
    return onset.strength >= strongest * PROMINENCE || onset.rise >= CLEAR_RISE;
  });
}

/**
 * The lane of each note: its pitch ranked among the distinct pitches of the notes around it.
 * The same pitch keeps its lane, a higher one goes right, and a passage with few pitches
 * stays near the middle instead of jumping from edge to edge.
 */
function contourLanes(notes: readonly Onset[], lanes: number): number[] {
  return notes.map((note) => {
    const nearby = new Set<number>();
    for (const other of notes) if (Math.abs(other.time - note.time) <= CONTOUR_SPAN) nearby.add(other.pitch);
    const distinct = [...nearby].sort((a, b) => a - b);
    const rank = distinct.indexOf(note.pitch);
    if (distinct.length <= lanes) return rank + Math.floor((lanes - distinct.length) / 2);
    return Math.round((rank * (lanes - 1)) / (distinct.length - 1));
  });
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
  const laneOf = contourLanes(chosen, lanes);
  const strengths = chosen.map((o) => o.strength).sort((a, b) => b - a);
  const chordAbove = strengths[Math.floor(strengths.length * chordShare)] ?? Infinity;

  return chosen.map((onset, i) => {
    const lane = laneOf[i]!;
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
