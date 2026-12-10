import { describe, expect, it } from 'vitest';
import { generatePhrases, phrasesFromRanges } from '../src/chart/phrases';
import { parseChart } from '../src/chart/parser';
import { createBeatConverter } from '../src/chart/tempo';
import type { Note, StarPhrase } from '../src/chart/types';
import { Judge } from '../src/game/judge';
import { EnergyManager, PhraseTracker, ScoreMultiplier, StarPowerManager, DEFAULT_STAR_POWER_CONFIG } from '../src/game/starpower';

const note = (time: number): Note => ({ time, mask: 1, duration: 0, beats: 0 });
/** Notes every half second (one beat at 120 BPM), starting at 1 s. */
const notes = (count: number) => Array.from({ length: count }, (_, i) => note(1 + i * 0.5));
const phrase = (id: string, noteIds: number[]): StarPhrase => ({ id, noteIds, start: 0, end: 0, startBeat: 0, endBeat: 0 });
const beats = (seconds: number) => seconds * 2;

function play(judge: Judge, index: number): void {
  const time = judge.notes[index]!.time;
  judge.fretDown(0, time);
  judge.strum(time);
  judge.fretUp(0, time);
}

/** A manager charged with `phrases` complete phrases. */
function charged(count: number, config = {}) {
  const manager = new StarPowerManager(
    Array.from({ length: count }, (_, i) => phrase(`p${i}`, [i])),
    beats,
    config,
  );
  for (let i = 0; i < count; i++) manager.noteHit(i);
  return manager;
}

describe('PhraseTracker', () => {
  it('completes a phrase once, when its last note is hit', () => {
    const tracker = new PhraseTracker([phrase('a', [0, 1, 2])]);
    expect(tracker.noteHit(0)).toBeNull();
    expect(tracker.noteHit(1)).toBeNull();
    expect(tracker.noteHit(2)?.id).toBe('a');
    expect(tracker.noteHit(2)).toBeNull();
    expect(tracker.statusOf('a')).toBe('complete');
  });

  it('fails a phrase on a missed note, which then never completes or marks stars', () => {
    const tracker = new PhraseTracker([phrase('a', [0, 1, 2])]);
    tracker.noteHit(0);
    expect(tracker.noteMissed(1)?.id).toBe('a');
    expect(tracker.noteMissed(2)).toBeNull();
    expect(tracker.noteHit(2)).toBeNull();
    expect(tracker.statusOf('a')).toBe('failed');
    expect(tracker.isStarNote(0)).toBe(false);
  });

  it('marks the notes of a phrase as stars, and no others', () => {
    const tracker = new PhraseTracker([phrase('a', [1, 2])]);
    expect([0, 1, 2, 3].map((i) => tracker.isStarNote(i))).toEqual([false, true, true, false]);
  });
});

describe('EnergyManager', () => {
  it('caps at a full bar and activates from the minimum', () => {
    const energy = new EnergyManager(DEFAULT_STAR_POWER_CONFIG);
    energy.add(0.25);
    expect(energy.canActivate).toBe(false);
    energy.add(0.25);
    expect(energy.canActivate).toBe(true);
    for (let i = 0; i < 5; i++) energy.add(0.25);
    expect(energy.value).toBe(1);
  });
});

describe('ScoreMultiplier', () => {
  it('doubles the current multiplier only while active', () => {
    const multiplier = new ScoreMultiplier(DEFAULT_STAR_POWER_CONFIG);
    expect(multiplier.apply(4)).toBe(4);
    multiplier.active = true;
    expect(multiplier.apply(4)).toBe(8);
  });
});

describe('StarPowerManager', () => {
  it('gives 25% per completed phrase, once, up to 100%', () => {
    const manager = new StarPowerManager([phrase('a', [0]), phrase('b', [1])], beats);
    manager.noteHit(0);
    manager.noteHit(0);
    expect(manager.energy.value).toBe(0.25);
    manager.noteHit(1);
    expect(manager.energy.value).toBe(0.5);
    expect(charged(6).energy.value).toBe(1);
  });

  it('gives nothing for a failed phrase', () => {
    const manager = new StarPowerManager([phrase('a', [0, 1])], beats);
    manager.noteHit(0);
    manager.noteMissed(1);
    manager.noteHit(1);
    expect(manager.energy.value).toBe(0);
  });

  it('refuses to activate below the minimum and accepts above it', () => {
    const low = charged(1);
    expect(low.activate(0)).toBe(false);
    expect(low.active).toBe(false);
    const enough = charged(2);
    expect(enough.activate(0)).toBe(true);
    expect(enough.active).toBe(true);
  });

  it('cannot be activated twice at once', () => {
    const manager = charged(4);
    expect(manager.activate(0)).toBe(true);
    expect(manager.activate(1)).toBe(false);
    expect(manager.drainEvents().filter((e) => e.type === 'activated')).toHaveLength(1);
  });

  it('drains by beats and switches off when empty', () => {
    // 4 phrases = a full bar = 16 beats = 8 s at 120 BPM.
    const manager = charged(4);
    manager.activate(10);
    manager.update(14);
    expect(manager.energy.value).toBeCloseTo(0.5);
    expect(manager.active).toBe(true);
    manager.update(18.1);
    expect(manager.energy.value).toBe(0);
    expect(manager.active).toBe(false);
    expect(manager.scoreMultiplier(4)).toBe(4);
    expect(manager.drainEvents().map((e) => e.type)).toContain('deactivated');
  });

  it('follows the tempo: at double the BPM the same time spends twice the energy', () => {
    const toBeats = createBeatConverter([{ tick: 0, bpm: 240 }], 192);
    const manager = new StarPowerManager([phrase('a', [0]), phrase('b', [1])], toBeats);
    manager.noteHit(0);
    manager.noteHit(1);
    manager.activate(0);
    manager.update(4);
    // 4 s at 240 BPM = 16 beats = a full bar.
    expect(manager.energy.value).toBeCloseTo(0);
  });

  it('gets no energy from phrases completed while it is on, so it always ends', () => {
    const manager = new StarPowerManager([phrase('a', [0]), phrase('b', [1]), phrase('c', [2]), phrase('d', [3])], beats);
    manager.noteHit(0);
    manager.noteHit(1);
    manager.activate(0);
    manager.noteHit(2);
    manager.noteHit(3);
    expect(manager.energy.value).toBe(0.5);
    manager.update(100);
    expect(manager.active).toBe(false);
  });

  it('is configurable', () => {
    const manager = charged(1, { energyPerPhrase: 0.6, multiplierFactor: 3, minActivationEnergy: 0.5 });
    expect(manager.energy.value).toBe(0.6);
    expect(manager.activate(0)).toBe(true);
    expect(manager.scoreMultiplier(2)).toBe(6);
  });
});

describe('Judge with Star Power', () => {
  it('charges from phrases hit in a row, doubles the score and restores it after', () => {
    const track = notes(40);
    const manager = new StarPowerManager([phrase('a', [0, 1]), phrase('b', [2, 3])], beats);
    const judge = new Judge(track, false, manager);
    for (let i = 0; i < 4; i++) play(judge, i);
    expect(judge.drainEvents().filter((e) => e.type === 'phrase')).toHaveLength(2);
    expect(judge.multiplier).toBe(1);
    // Half a bar is enough, whatever the multiplier.
    expect(judge.activatePower(track[3]!.time)).toBe(true);
    expect(judge.multiplier).toBe(2);
    // Half a bar lasts 8 beats (4 s); the combo reaches 10 three seconds in: x2 becomes x4.
    for (let i = 4; i < 10; i++) play(judge, i);
    expect(judge.multiplier).toBe(4);
    judge.update(track[9]!.time + 17);
    expect(manager.active).toBe(false);
  });

  it('can still be switched on right after a miss resets the combo', () => {
    const track = notes(10);
    const manager = new StarPowerManager([phrase('a', [0]), phrase('b', [1])], beats);
    const judge = new Judge(track, false, manager);
    play(judge, 0);
    play(judge, 1);
    judge.strum(track[2]!.time + 0.3);
    expect(judge.combo).toBe(0);
    expect(judge.activatePower(track[2]!.time + 0.3)).toBe(true);
  });

  it('a missed note of a phrase gives no energy', () => {
    const manager = new StarPowerManager([phrase('a', [0, 1])], beats);
    const judge = new Judge(notes(3), false, manager);
    judge.update(1.5);
    play(judge, 1);
    expect(manager.energy.value).toBe(0);
    expect(manager.tracker.statusOf('a')).toBe('failed');
  });
});

describe('phrases in charts', () => {
  it('reads S 2 events of a track and links the notes inside', () => {
    const chart = parseChart(`[Song]\n{\n  Resolution = 192\n}\n[SyncTrack]\n{\n  0 = B 120000\n}\n[ExpertSingle]\n{\n  0 = N 0 0\n  192 = N 1 0\n  384 = N 2 0\n  768 = N 3 0\n  0 = S 2 400\n  768 = S 2 10\n}\n`);
    const [first, second] = chart.phrases!.Expert!;
    expect(first).toMatchObject({ id: 'Expert-1', noteIds: [0, 1, 2], startBeat: 0 });
    expect(first!.end).toBeCloseTo(1.04, 2);
    expect(second!.noteIds).toEqual([3]);
  });

  it('generates phrases for charts without them', () => {
    const generated = generatePhrases('x', notes(30), beats, { size: 4, gap: 8 });
    expect(generated.length).toBeGreaterThan(1);
    expect(generated[0]!.noteIds).toEqual([8, 9, 10, 11]);
    expect(phrasesFromRanges('y', notes(3), [{ start: 5, end: 6 }], beats)).toEqual([]);
  });
});
