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
  // They add up: baseLatency is the context's own buffering, outputLatency the device's.
  return (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
}

/** Longest stretch the clock is carried forward past the last audio timestamp. */
const MAX_EXTRAPOLATION = 0.05;
let lastHeard = 0;

/**
 * The audio clock at the sample now leaving the speakers, in AudioContext seconds.
 *
 * `currentTime` moves in whole audio buffers (about 11 ms, often 23 ms between two
 * frames at 60 fps), which makes notes stutter and judging uneven. The browser's
 * output timestamp says when the speakers played a given audio-clock value; carrying
 * it forward to this instant, by a few milliseconds at most, gives a smooth clock
 * that is still the audio clock. Never goes backwards.
 */
export function heardTime(): number {
  const ctx = audioContext();
  let time = ctx.currentTime - outputLatency();
  const stamp = typeof ctx.getOutputTimestamp === 'function' ? ctx.getOutputTimestamp() : null;
  if (ctx.state === 'running' && stamp?.contextTime && stamp.performanceTime) {
    const since = (performance.now() - stamp.performanceTime) / 1000;
    time = stamp.contextTime + Math.min(MAX_EXTRAPOLATION, Math.max(0, since));
  }
  lastHeard = Math.max(lastHeard, time);
  return lastHeard;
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
/** A stopped song fades out this fast instead of cutting off with a click. */
const STOP_FADE = 0.03;

export class SongPlayer {
  private source: AudioBufferSourceNode | null = null;
  private gain: GainNode | null = null;
  private startedAt = 0;
  private pausedAt = 0;

  constructor(readonly buffer: AudioBuffer) {}

  /** Starts (or resumes) from `position` after `leadIn` seconds of countdown. */
  play(position = this.pausedAt, leadIn = 3): void {
    this.stop();
    const ctx = audioContext();
    // A negative position means "that much silence before the song starts".
    const when = ctx.currentTime + leadIn + Math.max(0, -position);
    this.startedAt = when - Math.max(0, position);
    this.source = ctx.createBufferSource();
    this.source.buffer = this.buffer;
    this.gain = ctx.createGain();
    this.source.connect(this.gain).connect(output());
    this.source.start(when, Math.max(0, position));
  }

  /** Song position being heard, in seconds. Runs below the start position during the lead-in. */
  get time(): number {
    return this.source ? heardTime() - this.startedAt : this.pausedAt;
  }

  pause(): number {
    this.pausedAt = Math.max(0, this.time);
    this.stop();
    return this.pausedAt;
  }

  stop(): void {
    if (!this.source || !this.gain) return;
    const now = audioContext().currentTime;
    const { source, gain } = this;
    gain.gain.setValueAtTime(1, now);
    gain.gain.linearRampToValueAtTime(0, now + STOP_FADE);
    source.stop(now + STOP_FADE);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    this.source = null;
    this.gain = null;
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
