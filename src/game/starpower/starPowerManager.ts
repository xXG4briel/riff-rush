import type { StarPhrase } from '../../chart/types';
import { DEFAULT_STAR_POWER_CONFIG, type StarPowerConfig } from './config';
import { EnergyManager } from './energyManager';
import { PhraseTracker } from './phraseTracker';
import { ScoreMultiplier } from './scoreMultiplier';
import { StarPowerVisuals } from './starPowerVisuals';

export type StarPowerEvent =
  | { type: 'phraseComplete'; phrase: StarPhrase }
  | { type: 'phraseFailed'; phrase: StarPhrase }
  | { type: 'activated' }
  | { type: 'deactivated' };

/**
 * Coordinates the parts of Star Power. It knows nothing about judging: the
 * judge reports hits and misses and asks for the multiplier.
 */
export class StarPowerManager {
  readonly config: StarPowerConfig;
  readonly tracker: PhraseTracker;
  readonly energy: EnergyManager;
  readonly multiplier: ScoreMultiplier;
  readonly visuals: StarPowerVisuals;
  private events: StarPowerEvent[] = [];
  private lastBeat = 0;

  /** `toBeats` turns song time into beats, so the drain follows tempo changes. */
  constructor(
    phrases: readonly StarPhrase[] = [],
    private readonly toBeats: (seconds: number) => number = (seconds) => seconds * 2,
    config: Partial<StarPowerConfig> = {},
  ) {
    this.config = { ...DEFAULT_STAR_POWER_CONFIG, ...config };
    this.tracker = new PhraseTracker(phrases);
    this.energy = new EnergyManager(this.config);
    this.multiplier = new ScoreMultiplier(this.config);
    this.visuals = new StarPowerVisuals(this.tracker);
  }

  get active(): boolean {
    return this.multiplier.active;
  }

  get canActivate(): boolean {
    return !this.active && this.energy.canActivate;
  }

  /** The score multiplier to use, given the one the combo earned. */
  scoreMultiplier(base: number): number {
    return this.multiplier.apply(base);
  }

  noteHit(noteIndex: number): void {
    const phrase = this.tracker.noteHit(noteIndex);
    if (!phrase) return;
    // While Star Power is on, phrases give no energy: it could never run out otherwise.
    if (!this.active) this.energy.add(this.config.energyPerPhrase);
    this.events.push({ type: 'phraseComplete', phrase });
  }

  noteMissed(noteIndex: number): void {
    const phrase = this.tracker.noteMissed(noteIndex);
    if (phrase) this.events.push({ type: 'phraseFailed', phrase });
  }

  /** Switches on. Refused when there is too little energy or it is already on. */
  activate(time: number): boolean {
    if (!this.canActivate) return false;
    this.multiplier.active = true;
    this.lastBeat = this.toBeats(time);
    this.visuals.activate(time);
    this.events.push({ type: 'activated' });
    return true;
  }

  /** Spends the energy of the beats since the last call, and switches off when it runs out. */
  update(time: number): void {
    if (!this.active) return;
    const beat = this.toBeats(time);
    const beats = Math.max(0, beat - this.lastBeat);
    this.lastBeat = Math.max(this.lastBeat, beat);
    if (this.energy.drain(beats)) this.deactivate();
  }

  private deactivate(): void {
    this.multiplier.active = false;
    this.visuals.deactivate();
    this.events.push({ type: 'deactivated' });
  }

  drainEvents(): StarPowerEvent[] {
    return this.events.splice(0);
  }
}
