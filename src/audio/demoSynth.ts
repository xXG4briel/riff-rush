import { BARS, DEMO_DURATION, LEAD, PROGRESSION, SECONDS_PER_STEP, STEPS_PER_BAR } from './demoScore';

const frequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

interface Voice {
  type: OscillatorType;
  midi: number;
  start: number;
  length: number;
  level: number;
  detune?: number;
}

function voice(ctx: BaseAudioContext, bus: AudioNode, v: Voice): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = v.type;
  osc.frequency.value = frequency(v.midi);
  osc.detune.value = v.detune ?? 0;
  gain.gain.setValueAtTime(0, v.start);
  gain.gain.linearRampToValueAtTime(v.level, v.start + 0.008);
  gain.gain.setValueAtTime(v.level, v.start + v.length * 0.7);
  gain.gain.linearRampToValueAtTime(0, v.start + v.length);
  osc.connect(gain).connect(bus);
  osc.start(v.start);
  osc.stop(v.start + v.length);
  // Lets the renderer drop finished voices instead of processing them to the end of the song.
  osc.onended = () => gain.disconnect();
}

/** One filter per instrument: a filter per note makes rendering many times slower. */
function lowpass(ctx: BaseAudioContext, cutoff: number, destination: AudioNode): BiquadFilterNode {
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = cutoff;
  filter.connect(destination);
  return filter;
}

function kick(ctx: BaseAudioContext, bus: AudioNode, start: number): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.setValueAtTime(150, start);
  osc.frequency.exponentialRampToValueAtTime(45, start + 0.12);
  gain.gain.setValueAtTime(0.9, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + 0.25);
  osc.connect(gain).connect(bus);
  osc.start(start);
  osc.stop(start + 0.25);
}

function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const buffer = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Seeded generator so the song renders identically every time.
  let seed = 1;
  for (let i = 0; i < data.length; i++) {
    seed = (seed * 16807) % 2147483647;
    data[i] = (seed / 2147483647) * 2 - 1;
  }
  return buffer;
}

function noiseHit(ctx: BaseAudioContext, bus: AudioNode, noise: AudioBuffer, start: number, length: number, cutoff: number, level: number): void {
  const source = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  source.buffer = noise;
  filter.type = 'highpass';
  filter.frequency.value = cutoff;
  gain.gain.setValueAtTime(level, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + length);
  source.connect(filter).connect(gain).connect(bus);
  source.start(start);
  source.stop(start + length);
}

const BAR_SECONDS = STEPS_PER_BAR * SECONDS_PER_STEP;
const CHUNK_BARS = 2;
/** Room for echoes and releases to ring past the end of a chunk. */
const TAIL_SECONDS = 1.5;
const PEAK = 0.9;

/** Synthesises `CHUNK_BARS` bars, with time 0 at the start of `firstBar`. */
async function renderChunk(firstBar: number, sampleRate: number): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(1, Math.ceil((CHUNK_BARS * BAR_SECONDS + TAIL_SECONDS) * sampleRate), sampleRate);
  const bus = ctx.destination;

  const echo = ctx.createDelay(1);
  const feedback = ctx.createGain();
  echo.delayTime.value = SECONDS_PER_STEP * 3;
  feedback.gain.value = 0.3;
  echo.connect(feedback).connect(echo);
  feedback.connect(bus);

  const noise = noiseBuffer(ctx);
  const bass = lowpass(ctx, 600, bus);
  const pad = lowpass(ctx, 1200, bus);
  const lead = lowpass(ctx, 3500, bus);
  const leadEcho = lowpass(ctx, 3500, echo);

  const endBar = Math.min(BARS, firstBar + CHUNK_BARS);
  for (let bar = firstBar; bar < endBar; bar++) {
    const barStart = (bar - firstBar) * BAR_SECONDS;
    const chord = PROGRESSION[bar % PROGRESSION.length]!;
    for (let step = 0; step < STEPS_PER_BAR; step++) {
      const t = barStart + step * SECONDS_PER_STEP;
      if (step % 4 === 0) kick(ctx, bus, t);
      if (step % 8 === 4) noiseHit(ctx, bus, noise, t, 0.18, 1500, 0.45);
      if (step % 2 === 0) {
        noiseHit(ctx, bus, noise, t, 0.04, 7000, step % 4 === 2 ? 0.2 : 0.1);
        const midi = chord.root + (step % 4 === 2 ? 12 : 0);
        voice(ctx, bass, { type: 'sawtooth', midi, start: t, length: SECONDS_PER_STEP * 1.8, level: 0.28 });
      }
    }
    for (const midi of chord.triad) {
      voice(ctx, pad, { type: 'sawtooth', midi, start: barStart, length: BAR_SECONDS, level: 0.035 });
    }
  }

  for (const note of LEAD) {
    const bar = Math.floor(note.step / STEPS_PER_BAR);
    if (bar < firstBar || bar >= endBar) continue;
    const start = note.step * SECONDS_PER_STEP - firstBar * BAR_SECONDS;
    const length = note.length * SECONDS_PER_STEP * 0.95;
    for (const detune of [-8, 8]) {
      const v: Voice = { type: 'square', midi: note.midi, start, length, level: 0.09, detune };
      voice(ctx, lead, v);
      voice(ctx, leadEcho, { ...v, level: 0.025 });
    }
  }

  return ctx.startRendering();
}

/**
 * Renders the whole demo song offline, so it plays like any decoded audio file.
 * It is built from short chunks because render time grows steeply with the number
 * of scheduled nodes in one context.
 */
export async function renderDemoSong(sampleRate: number): Promise<AudioBuffer> {
  const length = Math.ceil(DEMO_DURATION * sampleRate);
  const mix = new Float32Array(length);
  for (let bar = 0; bar < BARS; bar += CHUNK_BARS) {
    const chunk = (await renderChunk(bar, sampleRate)).getChannelData(0);
    const offset = Math.round(bar * BAR_SECONDS * sampleRate);
    for (let i = 0; i < chunk.length && offset + i < length; i++) mix[offset + i]! += chunk[i]!;
  }

  const peak = mix.reduce((max, sample) => Math.max(max, Math.abs(sample)), 0);
  const scale = peak > 0 ? PEAK / peak : 1;
  for (let i = 0; i < length; i++) mix[i]! *= scale;

  const song = new AudioBuffer({ length, sampleRate, numberOfChannels: 1 });
  song.copyToChannel(mix, 0);
  return song;
}
