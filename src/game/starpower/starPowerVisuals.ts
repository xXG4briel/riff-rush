import type { PhraseTracker } from './phraseTracker';

/**
 * What the renderer needs to know, and nothing else: the look of Star Power is
 * decided here and drawn by the highway. Lane colours and input are not touched.
 */
export class StarPowerVisuals {
  /** Notes that are drawn as stars, and notes and track tinted cyan, while this is true. */
  active = false;
  /** Song time of the last activation, for the wave of light. */
  surgedAt = -Infinity;

  constructor(private readonly tracker: PhraseTracker) {}

  isStarNote = (noteIndex: number): boolean => this.tracker.isStarNote(noteIndex);

  activate(time: number): void {
    this.active = true;
    this.surgedAt = time;
  }

  deactivate(): void {
    this.active = false;
  }
}
