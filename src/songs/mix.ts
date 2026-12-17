// Community charts often split the song into one audio file per instrument. They are
// decoded one at a time and summed into a single stereo buffer, so only the running sum
// and the stem being added are in memory at once (phones have little to spare).
import { audioContext } from '../audio/engine';

type Stereo = [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];

/** Adds a decoded stem into the stereo sum, growing it when the stem is longer. Mono stems go to both sides. */
export function addStem(sum: Stereo | null, stem: readonly Float32Array[]): Stereo {
  const left = stem[0] ?? new Float32Array(0);
  const right = stem[1] ?? left;
  const length = Math.max(sum?.[0].length ?? 0, left.length);
  let out = sum;
  if (!out || out[0].length < length) {
    const grown: Stereo = [new Float32Array(length), new Float32Array(length)];
    if (out) {
      grown[0].set(out[0]);
      grown[1].set(out[1]);
    }
    out = grown;
  }
  for (let i = 0; i < left.length; i++) {
    out[0][i]! += left[i]!;
    out[1][i]! += right[i] ?? 0;
  }
  return out;
}

/** Scales the mix down when the summed stems would clip; a mix that fits is left as it is. */
export function fitPeak(channels: readonly Float32Array[]): void {
  let peak = 0;
  for (const channel of channels) for (let i = 0; i < channel.length; i++) peak = Math.max(peak, Math.abs(channel[i]!));
  if (peak <= 1) return;
  const gain = 0.98 / peak;
  for (const channel of channels) for (let i = 0; i < channel.length; i++) channel[i]! *= gain;
}

const decodeOne = async (file: Blob) => audioContext().decodeAudioData(await file.arrayBuffer());

/** Decodes a song's audio: one file as it is, several files mixed together. */
export async function decodeSongAudio(files: readonly Blob[]): Promise<AudioBuffer> {
  if (files.length === 1) return decodeOne(files[0]!);
  let sum: Stereo | null = null;
  let sampleRate = audioContext().sampleRate;
  for (const file of files) {
    const buffer = await decodeOne(file);
    sampleRate = buffer.sampleRate;
    sum = addStem(sum, Array.from({ length: Math.min(2, buffer.numberOfChannels) }, (_, i) => buffer.getChannelData(i)));
  }
  if (!sum) throw new Error('no audio');
  fitPeak(sum);
  const mixed = audioContext().createBuffer(2, Math.max(1, sum[0].length), sampleRate);
  mixed.copyToChannel(sum[0], 0);
  mixed.copyToChannel(sum[1], 1);
  return mixed;
}
