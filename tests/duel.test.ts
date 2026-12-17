import { describe, expect, it } from 'vitest';
import { chartHash, Duel, noProgress, outcome, parseMessage, START_DELAY, type Progress, type Rules, type Transport } from '../src/net/duel';
import { inviteLink, newRoomId, parseInvite } from '../src/net/invite';
import { StarPowerManager } from '../src/game/starpower';
import { Mirror } from '../src/net/mirror';
import { packSong, unpackSong } from '../src/net/songpack';

const rules: Rules = { song: { name: 'Song', artist: 'Band', hash: '3-abc' }, difficulty: 'Hard', noStrum: false };

/** An in-memory room that delivers messages immediately. */
function room() {
  const peers = new Map<string, { message?: (m: unknown, p: string) => void; join?: (p: string) => void; leave?: (p: string) => void }>();
  return (id: string): Transport => {
    const self: NonNullable<ReturnType<typeof peers.get>> = {};
    return {
      send: (message, peer) => peers.get(peer)?.message?.(message, id),
      onMessage: (handler) => (self.message = handler),
      onPeerLeave: (handler) => (self.leave = handler),
      // Registered last by Duel after the others, so connecting here is safe.
      onPeerJoin: (handler) => {
        self.join = handler;
        queueMicrotask(() => {
          const others = [...peers];
          peers.set(id, self);
          for (const [other, handlers] of others) {
            handlers.join?.(id);
            self.join?.(other);
          }
        });
      },
      sendSong: async () => {},
      onSong: () => {},
      onSongProgress: () => {},
      ping: async () => 200,
      leave: () => {
        peers.delete(id);
        for (const handlers of peers.values()) handlers.leave?.(id);
      },
    };
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve));

async function pair() {
  const join = room();
  const host = new Duel(join('host'), true, rules);
  const guest = new Duel(join('guest'), false);
  await settle();
  return { join, host, guest };
}

describe('Duel', () => {
  it('connects two players with the rules of the host', async () => {
    const { host, guest } = await pair();
    expect(host.opponent).toBe('guest');
    expect(guest.opponent).toBe('host');
    expect(guest.rules).toEqual(rules);
  });

  it('refuses a third player', async () => {
    const { join, host } = await pair();
    const third = new Duel(join('third'), false);
    await settle();
    expect(third.full).toBe(true);
    expect(third.opponent).toBeNull();
    expect(host.opponent).toBe('guest');
  });

  it('starts only when both are ready, compensating the latency', async () => {
    const { host, guest } = await pair();
    const delays: number[] = [];
    host.onStart = (delay) => delays.push(delay);
    guest.onStart = (delay) => delays.push(delay);
    guest.ready();
    await settle();
    expect(delays).toEqual([]);
    host.ready();
    await settle();
    expect(delays).toEqual([START_DELAY - 0.1, START_DELAY]);
  });

  it('shares progress and notices when the opponent leaves', async () => {
    const { host, guest } = await pair();
    const progress: Progress = { ...noProgress(), hits: 3, score: 150, combo: 3, perfect: 3 };
    guest.report(progress);
    expect(host.remote).toEqual(progress);
    guest.leave();
    expect(host.abandoned).toBe(true);
    expect(host.opponent).toBeNull();
  });

  it('drops malformed messages', () => {
    expect(parseMessage({ type: 'progress', ...noProgress(), hits: -1 })).toBeNull();
    expect(parseMessage({ type: 'welcome', difficulty: 'Insane', noStrum: false })).toBeNull();
    expect(parseMessage({ type: 'start', delay: 3600 })).toBeNull();
    expect(parseMessage('ready')).toBeNull();
  });

  it('gives the win to most notes hit, then score', () => {
    const p = (hits: number, score: number): Progress => ({ ...noProgress(), hits, score, done: true });
    expect(outcome(p(10, 100), p(9, 9000))).toBe('win');
    expect(outcome(p(9, 100), p(9, 200))).toBe('lose');
    expect(outcome(p(9, 100), p(9, 100))).toBe('draw');
  });
});

describe('Mirror', () => {
  const notes = [
    { time: 1, mask: 1, duration: 1, beats: 2 },
    { time: 3, mask: 2, duration: 0, beats: 0 },
  ];

  it('shows a hit when the note reaches the strike line', () => {
    const mirror = new Mirror(notes);
    mirror.apply({ held: 1, hit: [0, 99], missed: [], wrong: false });
    expect(mirror.advance(0.9)).toEqual([]);
    expect(mirror.states[0]).toBe('pending');
    expect(mirror.advance(1)).toEqual([notes[0]]);
    expect(mirror.states[0]).toBe('hit');
    expect(mirror.sustains).toHaveLength(1);
  });

  it('drops the sustain when the fret is released and records misses', () => {
    const mirror = new Mirror(notes);
    mirror.apply({ held: 1, hit: [0], missed: [], wrong: false });
    mirror.advance(1);
    mirror.apply({ held: 0, hit: [], missed: [1], wrong: true });
    expect(mirror.takeMistake()).toBe(true);
    expect(mirror.takeMistake()).toBe(false);
    mirror.advance(1.5);
    expect(mirror.sustains).toEqual([]);
    expect(mirror.states[1]).toBe('missed');
  });
});

describe('invite link', () => {
  it('round-trips without carrying the password', () => {
    const invite = { room: newRoomId(), locked: true };
    const link = inviteLink('https://example.test/game/?autoplay#old', invite);
    // Through the duel/ page, which gives chat apps a challenge preview.
    expect(link).toBe(`https://example.test/game/duel/#room=${invite.room}&locked`);
    expect(parseInvite(new URL(link).hash)).toEqual(invite);
    expect(parseInvite('#room=<script>')).toBeNull();
  });

  it('carries the song and difficulty as a hint', () => {
    const invite = { room: newRoomId(), locked: false, song: 'Rock & Roll #1 - ação', difficulty: 'Hard' as const };
    const link = inviteLink('https://example.test/game/', invite);
    expect(parseInvite(new URL(link).hash)).toEqual(invite);
    expect(parseInvite(`#room=${invite.room}&level=Impossible`)).toEqual({ room: invite.room, locked: false });
    // Links from before songs were added still open.
    expect(parseInvite(`#room=${invite.room}&locked`)).toEqual({ room: invite.room, locked: true });
  });
});

describe('Mirror Star Power', () => {
  const track = Array.from({ length: 4 }, (_, i) => ({ time: 1 + i, mask: 1, duration: 0, beats: 0 }));
  const phrase = (id: string, noteIds: number[]) => ({ id, noteIds, start: 0, end: 0, startBeat: 0, endBeat: 0 });
  const build = () => new Mirror(track, new StarPowerManager([phrase('a', [0, 1]), phrase('b', [2, 3])], (s) => s * 2));

  it('charges from the opponent hits and turns on when they report it', () => {
    const mirror = build();
    mirror.apply({ held: 1, hit: [0, 1, 2, 3], missed: [], wrong: false, power: true });
    mirror.advance(2);
    expect(mirror.starPower.active).toBe(false);
    mirror.advance(4);
    expect(mirror.starPower.active).toBe(true);
    expect(mirror.starPower.drainEvents().map((e) => e.type)).toContain('activated');
  });

  it('gives up an activation that never gets enough energy', () => {
    const mirror = build();
    mirror.apply({ held: 0, hit: [], missed: [], wrong: false, power: true });
    mirror.advance(1);
    mirror.advance(4);
    expect(mirror.starPower.active).toBe(false);
  });
});

describe('song choice', () => {
  const note = (time: number, mask: number) => ({ time, mask, duration: 0, beats: 0 });

  it('recognises the same chart and tells different ones apart', () => {
    const chart = [note(1, 1), note(1.5, 3)];
    expect(chartHash(chart)).toBe(chartHash([note(1.0004, 1), note(1.5, 3)]));
    expect(chartHash(chart)).not.toBe(chartHash([note(1, 1), note(1.5, 4)]));
    expect(chartHash(chart)).not.toBe(chartHash([note(1, 1)]));
  });

  it('rejects a welcome without a valid song', () => {
    const welcome = { type: 'welcome', difficulty: 'Hard', noStrum: false };
    expect(parseMessage(welcome)).toBeNull();
    expect(parseMessage({ ...welcome, song: { name: 'a', artist: 'b' } })).toBeNull();
    expect(parseMessage({ ...welcome, song: { name: 'a'.repeat(500), artist: 'b', hash: 'c' } })).toBeNull();
    expect(parseMessage({ ...welcome, song: rules.song })).toEqual({ ...welcome, song: rules.song });
  });
});

describe('song transfer', () => {
  const note = (time: number, mask: number) => ({ time, mask, duration: 0, beats: 0 });
  const chart = {
    resolution: 192,
    offset: 0,
    tempos: [{ tick: 0, bpm: 120 }],
    timeSignatures: [{ tick: 0, numerator: 4, denominator: 4 }],
    tracks: { Hard: [note(1, 1), note(1.5, 3)] },
    phrases: { Hard: [{ id: 'p', startBeat: 0, endBeat: 4, start: 0, end: 2, noteIds: [0, 1] }] },
  };
  const bytes = async (blob: Blob) => blob.arrayBuffer();

  it('survives the trip with chart and audio intact', async () => {
    const audio = new Blob([new Uint8Array([1, 2, 3, 4])]);
    const packed = unpackSong(await bytes(packSong({ name: 'N', artist: 'A', chart }, [audio])));
    expect(packed?.chart).toEqual(chart);
    expect(packed?.name).toBe('N');
    expect(packed!.audio).toHaveLength(1);
    expect(new Uint8Array(await packed!.audio[0]!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(chartHash(packed!.chart.tracks.Hard!)).toBe(chartHash(chart.tracks.Hard));
  });

  it('keeps a song split by instrument in its parts', async () => {
    const parts = [new Blob([new Uint8Array([1, 2])]), new Blob([new Uint8Array([3])]), new Blob([new Uint8Array([4, 5, 6])])];
    const packed = unpackSong(await bytes(packSong({ name: 'N', artist: 'A', chart }, parts)));
    const contents = await Promise.all(packed!.audio.map(async (part) => [...new Uint8Array(await part.arrayBuffer())]));
    expect(contents).toEqual([[1, 2], [3], [4, 5, 6]]);
  });

  it('refuses parts that do not add up to the audio sent', async () => {
    const header = (parts: unknown) => new TextEncoder().encode(JSON.stringify({ name: 'N', artist: 'A', chart, parts }));
    const wire = (parts: unknown, audio: number[]) => {
      const h = header(parts);
      const length = new Uint8Array(4);
      new DataView(length.buffer).setUint32(0, h.length);
      return new Blob([length, h, new Uint8Array(audio)]).arrayBuffer();
    };
    expect(unpackSong(await wire([2, 2], [1, 2, 3]))).toBeNull();
    expect(unpackSong(await wire([3, 0], [1, 2, 3]))).toBeNull();
    expect(unpackSong(await wire('3', [1, 2, 3]))).toBeNull();
    expect(unpackSong(await wire([1, 2], [1, 2, 3]))?.audio).toHaveLength(2);
  });

  it('refuses malformed or hostile songs', async () => {
    const audio = new Blob([new Uint8Array([1])]);
    const pack = (c: unknown) => bytes(packSong({ name: 'N', artist: 'A', chart: c as typeof chart }, [audio]));
    expect(unpackSong(new ArrayBuffer(2))).toBeNull();
    expect(unpackSong(await pack({ ...chart, resolution: 'x' }))).toBeNull();
    expect(unpackSong(await pack({ ...chart, tracks: { Hard: [note(2, 1), note(1, 1)] } }))).toBeNull();
    expect(unpackSong(await pack({ ...chart, tracks: { Hard: [note(1, 99)] } }))).toBeNull();
    expect(unpackSong(await pack({ ...chart, tracks: { Hard: [note(1, 1)] }, phrases: { Hard: [{ ...chart.phrases.Hard[0], noteIds: [5] }] } }))).toBeNull();
    const lying = new Uint8Array(await pack(chart));
    new DataView(lying.buffer).setUint32(0, 0xffffffff);
    expect(unpackSong(lying.buffer)).toBeNull();
  });

  it('only the host answers a request for the song, and only before starting', async () => {
    const { host, guest } = await pair();
    let wanted = 0;
    host.onWant = () => wanted++;
    guest.onWant = () => wanted++;
    guest.request();
    host.request();
    await settle();
    expect(wanted).toBe(1);
  });
});
