// Rules of a 1x1 duel, independent of how the two browsers are connected.
// Each player plays and judges locally; only progress travels over the wire.
import { DIFFICULTIES, type Difficulty, type Note } from '../chart/types';
import type { Frame } from './mirror';
import { MAX_SONG_BYTES } from './songpack';

export const START_DELAY = 4;

/**
 * Which song the host picked. Audio never travels: the guest must own the same
 * song, recognised by `hash` (the notes of the chosen difficulty), not by name.
 */
export interface SongRef {
  name: string;
  artist: string;
  hash: string;
  /** Bytes of the audio file when the host can send it to the guest. */
  size?: number;
}

export interface Rules {
  song: SongRef;
  difficulty: Difficulty;
  noStrum: boolean;
}

/** FNV-1a over the notes (time to the millisecond, and frets): equal charts give equal hashes. */
export function chartHash(notes: readonly Note[]): string {
  let hash = 0x811c9dc5;
  for (const note of notes) {
    const text = `${Math.round(note.time * 1000)}:${note.mask};`;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  }
  return `${notes.length}-${hash.toString(16)}`;
}

export interface Progress {
  hits: number;
  score: number;
  combo: number;
  perfect: number;
  good: number;
  missed: number;
  overstrums: number;
  maxCombo: number;
  failed: boolean;
  /** True once this player's song is over. */
  done: boolean;
}

export type Message =
  | { type: 'hello' }
  | ({ type: 'welcome' } & Rules)
  | { type: 'full' }
  | { type: 'ready' }
  /** The guest asks the host to send the song. */
  | { type: 'want' }
  | { type: 'start'; delay: number }
  | ({ type: 'progress' } & Progress)
  | ({ type: 'frame' } & Frame);

export interface Transport {
  send(message: Message, peer: string): void;
  onMessage(handler: (message: unknown, peer: string) => void): void;
  onPeerJoin(handler: (peer: string) => void): void;
  onPeerLeave(handler: (peer: string) => void): void;
  /** The song file, sent apart from the small messages. Fraction goes from 0 to 1. */
  sendSong(data: Blob, peer: string, onProgress: (fraction: number) => void): Promise<void>;
  onSong(handler: (data: ArrayBuffer, peer: string) => void): void;
  onSongProgress(handler: (fraction: number, peer: string) => void): void;
  /** Round trip in milliseconds. */
  ping(peer: string): Promise<number>;
  leave(): void;
}

const count = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

const text = (value: unknown): value is string => typeof value === 'string' && value.length <= 200;

const indices = (value: unknown): value is number[] =>
  Array.isArray(value) && value.length <= 5000 && value.every((v) => Number.isInteger(v) && v >= 0);

/** The other browser is not trusted: anything unexpected is dropped. */
export function parseMessage(value: unknown): Message | null {
  if (typeof value !== 'object' || value === null) return null;
  const m = value as Record<string, unknown>;
  switch (m.type) {
    case 'hello':
    case 'full':
    case 'ready':
    case 'want':
      return { type: m.type };
    case 'welcome': {
      const song = m.song as Record<string, unknown> | null;
      return DIFFICULTIES.includes(m.difficulty as Difficulty) &&
        typeof m.noStrum === 'boolean' &&
        typeof song === 'object' &&
        song !== null &&
        text(song.name) &&
        text(song.artist) &&
        text(song.hash) &&
        (song.size === undefined || (count(song.size) && song.size <= MAX_SONG_BYTES))
        ? {
            type: 'welcome',
            difficulty: m.difficulty as Difficulty,
            noStrum: m.noStrum,
            song: { name: song.name, artist: song.artist, hash: song.hash, ...(song.size !== undefined && { size: song.size as number }) },
          }
        : null;
    }
    case 'start':
      return count(m.delay) && m.delay <= START_DELAY ? { type: 'start', delay: m.delay } : null;
    case 'progress':
      return count(m.hits) &&
        count(m.score) &&
        count(m.combo) &&
        count(m.perfect) &&
        count(m.good) &&
        count(m.missed) &&
        count(m.overstrums) &&
        count(m.maxCombo) &&
        typeof m.failed === 'boolean' &&
        typeof m.done === 'boolean'
        ? {
            type: 'progress',
            hits: m.hits,
            score: m.score,
            combo: m.combo,
            perfect: m.perfect,
            good: m.good,
            missed: m.missed,
            overstrums: m.overstrums,
            maxCombo: m.maxCombo,
            failed: m.failed,
            done: m.done,
          }
        : null;
    case 'frame':
      return count(m.held) && m.held < 32 && indices(m.hit) && indices(m.missed) && typeof m.wrong === 'boolean'
        ? { type: 'frame', held: m.held, hit: m.hit, missed: m.missed, wrong: m.wrong, power: m.power === true }
        : null;
    default:
      return null;
  }
}

export const noProgress = (): Progress => ({
  hits: 0,
  score: 0,
  combo: 0,
  perfect: 0,
  good: 0,
  missed: 0,
  overstrums: 0,
  maxCombo: 0,
  failed: false,
  done: false,
});

/** Percentage of judged notes that were hit. */
export function accuracy({ hits, missed }: Progress): number {
  return hits + missed === 0 ? 100 : (hits / (hits + missed)) * 100;
}

/** Most notes hit wins; score breaks a tie. */
export function outcome(self: Progress, other: Progress): 'win' | 'lose' | 'draw' {
  const difference = self.hits - other.hits || self.score - other.score;
  return difference > 0 ? 'win' : difference < 0 ? 'lose' : 'draw';
}

export class Duel {
  opponent: string | null = null;
  /** The host decides them; the guest learns them on joining. */
  rules: Rules | null;
  selfReady = false;
  opponentReady = false;
  started = false;
  /** The room already had two players. */
  full = false;
  /** The opponent disconnected. */
  abandoned = false;
  remote: Progress = noProgress();
  onChange: () => void = () => {};
  /** Seconds until the song must start. */
  onStart: (delay: number) => void = () => {};
  /** Host: the guest wants the song file. */
  onWant: () => void = () => {};
  /** Guest: the host's song arrived. */
  onSong: (data: ArrayBuffer) => void = () => {};
  onSongProgress: (fraction: number) => void = () => {};
  /** What the opponent is doing on their highway. */
  onFrame: (frame: Frame) => void = () => {};
  private closed = false;

  constructor(
    private readonly transport: Transport,
    readonly host: boolean,
    rules: Rules | null = null,
  ) {
    this.rules = rules;
    transport.onPeerJoin((peer) => {
      if (!this.host && !this.opponent) this.send({ type: 'hello' }, peer);
    });
    transport.onPeerLeave((peer) => this.left(peer));
    transport.onSong((data, peer) => {
      if (!this.host && peer === this.opponent && !this.closed) this.onSong(data);
    });
    transport.onSongProgress((fraction, peer) => {
      if (!this.host && peer === this.opponent && !this.closed) this.onSongProgress(fraction);
    });
    transport.onMessage((data, peer) => {
      const message = parseMessage(data);
      if (message && !this.closed) this.receive(message, peer);
    });
  }

  ready(): void {
    if (!this.opponent || this.selfReady) return;
    this.selfReady = true;
    this.send({ type: 'ready' }, this.opponent);
    this.onChange();
    void this.startWhenBothReady();
  }

  /** Guest: ask the host for the song. */
  request(): void {
    if (this.opponent && !this.host && !this.closed) this.send({ type: 'want' }, this.opponent);
  }

  /** Host: send the song to the opponent. */
  offer(song: Blob, onProgress: (fraction: number) => void): Promise<void> {
    if (!this.opponent || !this.host || this.closed || this.started) return Promise.resolve();
    return this.transport.sendSong(song, this.opponent, onProgress);
  }

  report(progress: Progress): void {
    if (this.opponent && !this.closed) this.send({ type: 'progress', ...progress }, this.opponent);
  }

  show(frame: Frame): void {
    if (this.opponent && !this.closed) this.send({ type: 'frame', ...frame }, this.opponent);
  }

  leave(): void {
    if (this.closed) return;
    this.closed = true;
    this.transport.leave();
  }

  private send(message: Message, peer: string): void {
    this.transport.send(message, peer);
  }

  private receive(message: Message, peer: string): void {
    if (message.type === 'hello') {
      if (!this.host || !this.rules) return;
      if ((this.opponent && this.opponent !== peer) || this.started) return this.send({ type: 'full' }, peer);
      this.opponent = peer;
      this.abandoned = false;
      this.send({ type: 'welcome', ...this.rules }, peer);
    } else if (message.type === 'welcome') {
      if (this.host || this.opponent) return;
      this.opponent = peer;
      this.rules = { song: message.song, difficulty: message.difficulty, noStrum: message.noStrum };
    } else if (message.type === 'full') {
      if (this.host || this.opponent) return;
      this.full = true;
    } else {
      if (peer !== this.opponent) return;
      if (message.type === 'want') {
        if (this.host && !this.started) this.onWant();
        return;
      } else if (message.type === 'ready') {
        this.opponentReady = true;
        void this.startWhenBothReady();
      } else if (message.type === 'start') {
        if (this.host || this.started || !this.selfReady) return;
        this.started = true;
        this.onStart(message.delay);
      } else if (message.type === 'frame') {
        const { type: _, ...frame } = message;
        // Many per second and no state of the duel changes.
        return this.onFrame(frame);
      } else {
        const { type: _, ...progress } = message;
        this.remote = progress;
      }
    }
    this.onChange();
  }

  /** Only the host starts, and tells the guest to wait half a round trip less. */
  private async startWhenBothReady(): Promise<void> {
    const peer = this.opponent;
    if (!this.host || !peer || !this.selfReady || !this.opponentReady || this.started) return;
    this.started = true;
    const roundTrip = await this.transport.ping(peer).catch(() => 0);
    if (this.closed || this.opponent !== peer) return;
    this.send({ type: 'start', delay: Math.max(0, START_DELAY - roundTrip / 2000) }, peer);
    this.onStart(START_DELAY);
  }

  private left(peer: string): void {
    if (peer !== this.opponent || this.closed) return;
    this.abandoned = true;
    if (!this.started) {
      // The room stays open for someone else (or for the same player coming back).
      this.opponent = null;
      this.opponentReady = false;
      this.selfReady = false;
    }
    this.onChange();
  }
}
