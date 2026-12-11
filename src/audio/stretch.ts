// Slows audio down without lowering its pitch (WSOLA: waveform-similarity overlap-add).
// Short windowed grains are copied from the input at the slowed pace and laid down
// overlapping; each grain is nudged to where it best matches the sound already
// written, which keeps the waveform continuous instead of phasey.

/** Grain length and overlap, in seconds. */
const GRAIN = 0.046;
/** How far a grain may move to find the best match, in seconds. */
const SEEK = 0.012;
/** The coarse search compares every n-th sample; a fine search then refines around the best spot. */
const COARSE = 8;
const FINE = COARSE;
/** Grains processed between two breaks, so the page stays responsive. */
const GRAINS_PER_SLICE = 400;

export interface StretchInput {
  channels: readonly Float32Array[];
  sampleRate: number;
}

/**
 * Cuts `[from, to)` seconds out of the audio and stretches it to `1 / speed` its length.
 * At speed 1 the cut is returned as is.
 */
export async function stretch({ channels, sampleRate }: StretchInput, from: number, to: number, speed: number, yieldEvery: () => Promise<void> = idle): Promise<Float32Array[]> {
  const length = channels[0]?.length ?? 0;
  const start = Math.max(0, Math.min(length, Math.round(from * sampleRate)));
  const end = Math.max(start, Math.min(length, Math.round(to * sampleRate)));
  if (speed === 1) return channels.map((c) => c.slice(start, end));

  const grain = 2 * Math.round((GRAIN * sampleRate) / 2);
  const hop = grain / 2;
  const seek = Math.round(SEEK * sampleRate);
  const outLength = Math.ceil((end - start) / speed);
  const out = channels.map(() => new Float32Array(outLength + grain));
  // A mono mix, used only to compare waveforms.
  const mono = new Float32Array(end - start);
  for (const channel of channels) for (let i = start; i < end; i++) mono[i - start]! += channel[i]! / channels.length;
  const window = new Float32Array(grain);
  for (let i = 0; i < grain; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / grain);

  /** Where in the input the sound following the last grain would naturally continue. */
  let follow = start;
  const grains = Math.ceil(outLength / hop);
  for (let g = 0; g < grains; g++) {
    if (g > 0 && g % GRAINS_PER_SLICE === 0) await yieldEvery();
    const target = start + Math.round(g * hop * speed);
    let best = target;
    if (g > 0) {
      const lo = Math.max(start, target - seek);
      const hi = Math.min(end - grain, target + seek);
      const score = (at: number, step: number) => {
        let sum = 0;
        for (let i = 0; i < hop; i += step) sum += mono[at - start + i]! * mono[follow - start + i]!;
        return sum;
      };
      let bestScore = -Infinity;
      for (let at = lo; at <= hi; at += COARSE) {
        const s = score(at, COARSE);
        if (s > bestScore) [bestScore, best] = [s, at];
      }
      const around = best;
      bestScore = -Infinity;
      for (let at = Math.max(lo, around - FINE); at <= Math.min(hi, around + FINE); at++) {
        const s = score(at, 2);
        if (s > bestScore) [bestScore, best] = [s, at];
      }
      if (hi < lo) best = Math.max(start, Math.min(target, end - 1));
    }
    const offset = g * hop;
    channels.forEach((channel, c) => {
      const dest = out[c]!;
      for (let i = 0; i < grain; i++) {
        const from = best + i;
        if (from >= end) break;
        dest[offset + i]! += channel[from]! * window[i]!;
      }
    });
    follow = best + hop;
  }
  return out.map((c) => c.subarray(0, outLength));
}

const idle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** {@link stretch} for a decoded buffer, giving back a buffer ready to play. */
export async function stretchBuffer(buffer: AudioBuffer, from: number, to: number, speed: number): Promise<AudioBuffer> {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const out = await stretch({ channels, sampleRate: buffer.sampleRate }, from, to, speed);
  const result = new AudioBuffer({ numberOfChannels: out.length, length: Math.max(1, out[0]?.length ?? 0), sampleRate: buffer.sampleRate });
  out.forEach((data, i) => result.copyToChannel(data as Float32Array<ArrayBuffer>, i));
  return result;
}
