export const MIN_TAPS = 8;
const OUTLIER_SECONDS = 0.12;

/** Signed distance from a tap to the nearest metronome beat. */
export function tapError(tapTime: number, firstBeat: number, interval: number): number {
  const beat = Math.max(0, Math.round((tapTime - firstBeat) / interval));
  return tapTime - (firstBeat + beat * interval);
}

/** Average tap error in ms, ignoring taps far from the median. Null until there are enough taps. */
export function averageOffsetMs(errors: readonly number[]): number | null {
  if (errors.length < MIN_TAPS) return null;
  const sorted = [...errors].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)]!;
  const kept = sorted.filter((e) => Math.abs(e - median) <= OUTLIER_SECONDS);
  return Math.round((kept.reduce((sum, e) => sum + e, 0) / kept.length) * 1000);
}
