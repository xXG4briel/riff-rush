import type { TempoEvent } from './types';

interface Segment {
  tick: number;
  time: number;
  secondsPerTick: number;
}

function buildSegments(tempos: TempoEvent[], resolution: number): Segment[] {
  const sorted = tempos.filter((t) => t.bpm > 0).sort((a, b) => a.tick - b.tick);
  if (sorted[0]?.tick !== 0) sorted.unshift({ tick: 0, bpm: 120 });

  const segments: Segment[] = [];
  for (const { tick, bpm } of sorted) {
    const prev = segments[segments.length - 1];
    const time = prev ? prev.time + (tick - prev.tick) * prev.secondsPerTick : 0;
    segments.push({ tick, time, secondsPerTick: 60 / (bpm * resolution) });
  }

  return segments;
}

/** Binary search for the last segment whose `key` is at or before `value`. */
function segmentAt(segments: Segment[], key: 'tick' | 'time', value: number): Segment {
  let lo = 0;
  let hi = segments.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (segments[mid]![key] <= value) lo = mid;
    else hi = mid - 1;
  }
  return segments[lo]!;
}

/** Builds a tick → seconds converter that accounts for every BPM change. */
export function createTickConverter(tempos: TempoEvent[], resolution: number): (tick: number) => number {
  const segments = buildSegments(tempos, resolution);
  return (tick) => {
    const segment = segmentAt(segments, 'tick', tick);
    return segment.time + (tick - segment.tick) * segment.secondsPerTick;
  };
}

/**
 * Builds a seconds → beats converter, the musical clock: it follows every BPM change.
 * `offset` is the chart offset, so the input is time in the audio.
 */
export function createBeatConverter(tempos: TempoEvent[], resolution: number, offset = 0): (seconds: number) => number {
  const segments = buildSegments(tempos, resolution);
  return (seconds) => {
    const time = seconds - offset;
    const segment = segmentAt(segments, 'time', time);
    return (segment.tick + (time - segment.time) / segment.secondsPerTick) / resolution;
  };
}
