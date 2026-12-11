import { loadApplause } from '../audio/applause';
import { boo, loadBoo } from '../audio/boo';
import { audioContext, SongPlayer } from '../audio/engine';
import type { Note } from '../chart/types';
import { FRET_ACTIONS, type Action } from '../input/mapping';
import { Crowd } from './crowd';
import { Judge, type JudgeEvent } from './judge';
import type { StarPowerManager } from './starpower';

const START_LEAD_IN = 3;
const RESUME_REWIND = 3;
const END_PADDING = 0.5;

/** One playthrough: connects the audio clock to the judge. */
export class Session {
  readonly judge: Judge;
  paused = false;
  private readonly crowd = new Crowd();
  /** Off in practice: no booing while the player is learning. */
  crowdReacts = true;
  private readonly player: SongPlayer;
  private readonly end: number;
  /** Strums are ignored before this song position (countdowns). */
  private liveFrom = 0;

  constructor(
    buffer: AudioBuffer,
    notes: readonly Note[],
    noStrum: boolean,
    private readonly offset: number,
    starPower?: StarPowerManager,
  ) {
    void loadBoo();
    void loadApplause();
    this.judge = new Judge(notes, noStrum, starPower);
    this.player = new SongPlayer(buffer);
    const lastNoteEnd = notes.reduce((max, n) => Math.max(max, n.time + n.duration), 0);
    this.end = Math.max(buffer.duration, lastNoteEnd + offset) + END_PADDING;
  }

  /** Time used for both judging and drawing: the audio clock minus the calibration offset. */
  get time(): number {
    return this.player.time - this.offset;
  }

  get progress(): number {
    return Math.min(1, Math.max(0, this.player.time / this.end));
  }

  get countdown(): number {
    return Math.max(0, Math.ceil(this.liveFrom - this.player.time));
  }

  get finished(): boolean {
    return !this.paused && this.player.time >= this.end;
  }

  /** Seconds before the song starts; the intro animation lasts as long. */
  leadIn = START_LEAD_IN;

  start(leadIn = START_LEAD_IN): void {
    this.leadIn = leadIn;
    this.player.play(0, leadIn);
  }

  pause(): void {
    if (this.paused) return;
    this.paused = true;
    this.liveFrom = Math.max(this.liveFrom, this.player.pause());
  }

  /** Rewinds visually for a few seconds so the player can get ready. */
  resume(heldFrets: number): void {
    if (!this.paused) return;
    this.paused = false;
    this.judge.resync(heldFrets);
    this.player.play(this.liveFrom - RESUME_REWIND, 0);
  }

  stop(): void {
    this.player.stop();
  }

  handle(action: Action, down: boolean): void {
    if (this.paused) return;
    const lane = FRET_ACTIONS.indexOf(action);
    if (lane >= 0) {
      if (down) this.judge.fretDown(lane, this.time);
      else this.judge.fretUp(lane, this.time);
    } else if (down && action === 'power') {
      this.judge.activatePower(this.time);
    } else if (down && (action === 'strumUp' || action === 'strumDown') && this.player.time >= this.liveFrom) {
      this.judge.strum(this.time);
    }
  }

  update(): JudgeEvent[] {
    if (!this.paused) this.judge.update(this.time);
    const events = this.judge.drainEvents();
    if (this.crowdReacts && this.crowd.react(events, audioContext().currentTime)) boo();
    return events;
  }
}
