import type { JudgeEvent } from './judge';

/** Consecutive mistakes that make the crowd boo. */
export const BOO_STREAK = 5;
const BOO_COOLDOWN = 6;

/** Decides when the crowd boos: after a run of mistakes, and when the player fails. */
export class Crowd {
  private streak = 0;
  private quietUntil = -Infinity;

  /** `now` is any monotonic clock in seconds. */
  react(events: readonly JudgeEvent[], now: number): boolean {
    let boo = false;
    for (const event of events) {
      if (event.type === 'offbeat') continue;
      if (event.type === 'hit') this.streak = 0;
      else if (event.type === 'fail') boo = true;
      else if (++this.streak >= BOO_STREAK && now >= this.quietUntil) boo = true;
    }
    if (boo) {
      this.streak = 0;
      this.quietUntil = now + BOO_COOLDOWN;
    }
    return boo;
  }
}
