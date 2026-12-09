let context: AudioContext | null = null;
let master: GainNode | null = null;

export function audioContext(): AudioContext {
  if (!context) {
    context = new AudioContext({ latencyHint: 'interactive' });
    master = context.createGain();
    master.connect(context.destination);
  }
  return context;
}

export function output(): GainNode {
  audioContext();
  return master!;
}

export function setVolume(volume: number): void {
  output().gain.value = volume;
}

/** Delay between the audio clock and what actually reaches the speakers, as reported by the browser. */
export function outputLatency(): number {
  const ctx = audioContext();
  return ctx.outputLatency || ctx.baseLatency || 0;
}

/** Must be called from a user gesture at least once (browser autoplay rules). */
export async function unlockAudio(): Promise<void> {
  const ctx = audioContext();
  if (ctx.state !== 'running') await ctx.resume();
}

/**
 * Plays one buffer and is the game's only clock: song time is always derived
 * from `AudioContext.currentTime`.
 */
export class SongPlayer {
  private source: AudioBufferSourceNode | null = null;
  private startedAt = 0;
  private pausedAt = 0;
  /** Sampled once per play so that notes do not jitter if the reported value drifts. */
  private latency = 0;

  constructor(readonly buffer: AudioBuffer) {}

  /** Starts (or resumes) from `position` after `leadIn` seconds of countdown. */
  play(position = this.pausedAt, leadIn = 3): void {
    this.stop();
    const ctx = audioContext();
    // A negative position means "that much silence before the song starts".
    const when = ctx.currentTime + leadIn + Math.max(0, -position);
    this.startedAt = when - Math.max(0, position);
    this.source = ctx.createBufferSource();
    this.latency = outputLatency();
    this.source.buffer = this.buffer;
    this.source.connect(output());
    this.source.start(when, Math.max(0, position));
  }

  /** Song position being heard, in seconds. Runs below the start position during the lead-in. */
  get time(): number {
    return this.source ? audioContext().currentTime - this.startedAt - this.latency : this.pausedAt;
  }

  pause(): number {
    this.pausedAt = Math.max(0, this.time);
    this.stop();
    return this.pausedAt;
  }

  stop(): void {
    if (!this.source) return;
    this.source.stop();
    this.source.disconnect();
    this.source = null;
  }
}

/** Short pitched blip, used by the metronome and for miss feedback. */
export function blip(when: number, frequency: number, length = 0.05, type: OscillatorType = 'square', level = 0.25): OscillatorNode {
  const ctx = audioContext();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = frequency;
  gain.gain.setValueAtTime(level, when);
  gain.gain.exponentialRampToValueAtTime(0.001, when + length);
  osc.connect(gain).connect(output());
  osc.start(when);
  osc.stop(when + length);
  return osc;
}
