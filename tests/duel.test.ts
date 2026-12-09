import { describe, expect, it } from 'vitest';
import { Duel, noProgress, outcome, parseMessage, START_DELAY, type Progress, type Rules, type Transport } from '../src/net/duel';
import { inviteLink, newRoomId, parseInvite } from '../src/net/invite';
import { StarPowerManager } from '../src/game/starpower';
import { Mirror } from '../src/net/mirror';

const rules: Rules = { difficulty: 'Hard', noStrum: false };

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
    const link = inviteLink('https://example.test/game/#old', invite);
    expect(link).toBe(`https://example.test/game/#room=${invite.room}&locked`);
    expect(parseInvite(new URL(link).hash)).toEqual(invite);
    expect(parseInvite('#room=<script>')).toBeNull();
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
