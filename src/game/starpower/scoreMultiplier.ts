import type { StarPowerConfig } from './config';

/** Applies the Star Power bonus on top of the multiplier the combo already earned. */
export class ScoreMultiplier {
  active = false;

  constructor(private readonly config: StarPowerConfig) {}

  apply(base: number): number {
    return this.active ? base * this.config.multiplierFactor : base;
  }
}
