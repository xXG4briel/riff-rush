import { tr } from '../i18n';
import type { Shot } from './director';

/** A band on stage drawn behind the highway. Driven entirely by the song clock: it keeps no time of its own. */
export interface StageScene {
  /** Draws a frame. `time` is song time in seconds, `beat` the beat count at that time (fractional), `shot` the camera take on air. */
  update(time: number, beat: number, shot: Shot): void;
  /** The player hit a note: the guitarist strums it. */
  hit(time: number, mask: number): void;
  /** Star Power switched on or off. */
  power(on: boolean, time: number): void;
  /** Back to the start of a song: Star Power off, no sparks in the air. */
  reset(): void;
  /** Frees the GPU resources and removes the canvas. */
  dispose(): void;
}

/** What plays behind the highway in Play mode: the band on stage, or the spinning record. */
export const BACKDROPS = ['band', 'vinyl'] as const;
export type Backdrop = (typeof BACKDROPS)[number];
export const BACKDROP_NAMES: Record<Backdrop, string> = {
  get band() { return tr('Live band', 'Banda ao vivo'); },
  get vinyl() { return tr('Spinning record', 'Disco girando'); },
};
export const isBackdrop = (value: unknown): value is Backdrop => BACKDROPS.includes(value as Backdrop);

/** `low` drops shadows, bloom and resolution, for slower machines. */
export const STAGE_QUALITIES = ['high', 'low'] as const;
export type StageQuality = (typeof STAGE_QUALITIES)[number];
export const STAGE_QUALITY_NAMES: Record<StageQuality, string> = {
  get high() { return tr('High', 'Alta'); },
  get low() { return tr('Low', 'Baixa'); },
};
export const isStageQuality = (value: unknown): value is StageQuality => STAGE_QUALITIES.includes(value as StageQuality);

export const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
export const smoothstep = (value: number): number => {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
};
/** Moves `current` toward `target`, frame-rate independent: `rate` is how fast, per second. */
export const approach = (current: number, target: number, rate: number, dt: number): number =>
  target + (current - target) * Math.exp(-rate * dt);
/** Fixed pseudo-random value in [0, 1) for a seed: the same scene every visit. */
export const noise = (seed: number): number => {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
};
/** Smooth 1D noise in [-1, 1], for handheld camera sway. */
export const wobble = (t: number, seed: number): number => {
  const i = Math.floor(t);
  const f = smoothstep(t - i);
  return (noise(i + seed * 17.3) * (1 - f) + noise(i + 1 + seed * 17.3) * f) * 2 - 1;
};
/** 1 at every beat, decaying quickly to 0 before the next. */
export const pulse = (beat: number, sharpness = 6): number => Math.exp(-sharpness * (beat - Math.floor(beat)));
