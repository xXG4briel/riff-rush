import type { StarPowerConfig } from './config';

/** The energy bar: fills with phrases, drains while Star Power is on. */
export class EnergyManager {
  private amount = 0;

  constructor(private readonly config: StarPowerConfig) {}

  get value(): number {
    return this.amount;
  }

  get canActivate(): boolean {
    return this.amount >= this.config.minActivationEnergy;
  }

  add(energy: number): void {
    this.amount = Math.min(this.config.maxEnergy, this.amount + energy);
  }

  /** Spends the energy of `beats` musical beats. Returns true when the bar is empty. */
  drain(beats: number): boolean {
    this.amount = Math.max(0, this.amount - (beats / this.config.beatsPerFullBar) * this.config.maxEnergy);
    return this.amount === 0;
  }
}
