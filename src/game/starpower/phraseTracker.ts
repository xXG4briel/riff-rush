import type { StarPhrase } from '../../chart/types';

export type PhraseStatus = 'pending' | 'complete' | 'failed';

/** Follows the notes of every phrase. A phrase is rewarded once, when its last note is hit with none missed. */
export class PhraseTracker {
  private readonly phraseOf = new Map<number, StarPhrase>();
  private readonly waiting = new Map<string, Set<number>>();
  private readonly status = new Map<string, PhraseStatus>();

  constructor(phrases: readonly StarPhrase[]) {
    for (const phrase of phrases) {
      const notes = phrase.noteIds.filter((id) => !this.phraseOf.has(id));
      if (notes.length === 0 || this.status.has(phrase.id)) continue;
      for (const id of notes) this.phraseOf.set(id, phrase);
      this.waiting.set(phrase.id, new Set(notes));
      this.status.set(phrase.id, 'pending');
    }
  }

  statusOf(id: string): PhraseStatus | undefined {
    return this.status.get(id);
  }

  phraseFor(noteIndex: number): StarPhrase | undefined {
    return this.phraseOf.get(noteIndex);
  }

  /** Whether a note carries the star mark: it belongs to a phrase that has not failed. */
  isStarNote(noteIndex: number): boolean {
    const phrase = this.phraseOf.get(noteIndex);
    return phrase !== undefined && this.status.get(phrase.id) !== 'failed';
  }

  /** Returns the phrase if this hit completed it. */
  noteHit(noteIndex: number): StarPhrase | null {
    const phrase = this.phraseOf.get(noteIndex);
    if (!phrase || this.status.get(phrase.id) !== 'pending') return null;
    const waiting = this.waiting.get(phrase.id)!;
    waiting.delete(noteIndex);
    if (waiting.size > 0) return null;
    this.status.set(phrase.id, 'complete');
    return phrase;
  }

  /** Returns the phrase if this miss made it fail. */
  noteMissed(noteIndex: number): StarPhrase | null {
    const phrase = this.phraseOf.get(noteIndex);
    if (!phrase || this.status.get(phrase.id) !== 'pending') return null;
    this.status.set(phrase.id, 'failed');
    return phrase;
  }
}
