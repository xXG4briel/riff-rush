/** Every number that tunes Star Power. Pass a partial one to change any of them. */
export interface StarPowerConfig {
  /** Energy a completed phrase adds, as a fraction of a full bar. */
  energyPerPhrase: number;
  /** Energy cap: a full bar. */
  maxEnergy: number;
  /** Least energy that lets the player switch Star Power on. */
  minActivationEnergy: number;
  /** What the score multiplier is multiplied by while active (x4 becomes x8 with 2). */
  multiplierFactor: number;
  /** Beats a full bar lasts once active; the energy drains with the music, not the clock. */
  beatsPerFullBar: number;
}

export const DEFAULT_STAR_POWER_CONFIG: Readonly<StarPowerConfig> = {
  energyPerPhrase: 0.25,
  maxEnergy: 1,
  minActivationEnergy: 0.5,
  multiplierFactor: 2,
  // Four bars of 4/4: 8 seconds at 120 BPM for a full bar, so Star Power is short and punchy.
  beatsPerFullBar: 16,
};
