// Dev-only bot that plays the chart perfectly, for demo videos: open the game with
// `?autoplay` while running `npm run dev`. It sends the same actions as the
// keyboard, so the highway lights the frets just as for a person.
import type { Note } from '../chart/types';
import { FRET_ACTIONS, type Action } from '../input/mapping';

/** A tap is held this long before the frets are let go, in seconds. */
const TAP_HOLD = 0.07;

export const autoplayRequested = (): boolean => import.meta.env.DEV && new URLSearchParams(location.search).has('autoplay');

export class AutoPlayer {
  private next = 0;
  private held = 0;
  private releaseAt = Infinity;

  constructor(
    private readonly notes: () => readonly Note[],
    private readonly press: (action: Action, down: boolean) => void,
    private readonly strums: boolean,
  ) {}

  /** Called every frame before the session judges, with the song time. */
  update(time: number, canPower: boolean): void {
    const notes = this.notes();
    // Skip notes already behind (e.g. after a pause rewound and replayed them).
    while (this.next < notes.length && notes[this.next]!.time < time - 0.06) this.next++;
    if (this.held && time >= this.releaseAt) this.setFrets(0);
    const note = notes[this.next];
    if (note && time >= note.time) {
      // Let go first, so the same fret twice in a row is pressed again.
      this.setFrets(0);
      this.setFrets(note.mask);
      if (this.strums) {
        this.press('strumDown', true);
        this.press('strumDown', false);
      }
      const following = notes[this.next + 1];
      this.releaseAt = Math.min(note.time + Math.max(note.duration, TAP_HOLD), following ? following.time - 0.005 : Infinity);
      this.next++;
    }
    if (canPower) {
      this.press('power', true);
      this.press('power', false);
    }
  }

  /** Lets go of every fret, so the next song does not start with frets held. */
  release(): void {
    this.setFrets(0);
  }

  private setFrets(mask: number): void {
    FRET_ACTIONS.forEach((action, lane) => {
      const bit = 1 << lane;
      if ((this.held & bit) !== (mask & bit)) this.press(action, (mask & bit) !== 0);
    });
    this.held = mask;
  }
}
