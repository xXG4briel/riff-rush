import { describe, expect, it } from 'vitest';
import type { Note } from '../src/chart/types';
import { Director, hardThreshold, MIN_HARD_DENSITY, noteDensity, pickTake, SHOT_BEATS, soloRanges, TAKES, type Take } from '../src/stage/director';
import { BODY, makeRig } from '../src/stage/three/rig';
import { Vector3 } from 'three';

const note = (time: number): Note => ({ time, mask: 1, duration: 0, beats: 0 });
/** One note every `step` seconds from `from` up to (not including) `to`. */
const run = (from: number, to: number, step: number): Note[] => {
  const notes: Note[] = [];
  for (let t = from; t < to - 1e-9; t += step) notes.push(note(Math.round(t * 1000) / 1000));
  return notes;
};
/** 120 BPM: two beats a second. */
const beatAt = (time: number) => time * 2;

describe('noteDensity', () => {
  it('counts notes per second in the window ahead', () => {
    const notes = run(0, 10, 0.5);
    expect(noteDensity(notes, 0)).toBe(2);
    expect(noteDensity(notes, 9)).toBeCloseTo(2 / 3);
    expect(noteDensity(notes, 20)).toBe(0);
  });
});

describe('hardThreshold', () => {
  it('never goes below the minimum, so calm charts have no hard parts', () => {
    expect(hardThreshold(run(0, 60, 1))).toBe(MIN_HARD_DENSITY);
    expect(hardThreshold([])).toBe(Infinity);
  });

  it('picks out the busiest part of the song', () => {
    const notes = [...run(0, 40, 0.5), ...run(40, 50, 0.1), ...run(50, 60, 0.5)];
    const threshold = hardThreshold(notes);
    expect(threshold).toBeGreaterThan(2);
    expect(noteDensity(notes, 42)).toBeGreaterThanOrEqual(threshold);
  });
});

describe('soloRanges', () => {
  it('runs from each solo section to the next section', () => {
    expect(soloRanges([{ name: 'Verse', time: 0 }, { name: 'Guitar Solo', time: 30 }, { name: 'Outro', time: 50 }, { name: 'solo 2', time: 70 }])).toEqual([
      [30, 50],
      [70, Infinity],
    ]);
    expect(soloRanges(undefined)).toEqual([]);
  });
});

describe('pickTake', () => {
  it('never repeats the previous take outside hard parts', () => {
    for (let i = 0; i < 200; i++) {
      for (const previous of TAKES) {
        expect(pickTake(i, false, false, previous)).not.toBe(previous);
        expect(pickTake(i, false, true, previous)).not.toBe(previous);
      }
    }
  });

  it('shows the lights and the crowd with Star Power', () => {
    for (let i = 0; i < 100; i++) expect(['wide', 'front', 'top']).toContain(pickTake(i, false, true, null));
  });

  it('goes to the guitarist in hard parts, alternating the two shots', () => {
    expect(pickTake(5, true, false, 'drummer')).toBe('guitaristHard');
    expect(pickTake(6, true, false, 'guitaristHard')).toBe('guitarist');
    expect(pickTake(7, true, true, 'guitarist')).toBe('guitaristHard');
  });

  it('uses every ordinary take over a song', () => {
    const seen = new Set<Take>();
    let previous: Take | null = null;
    for (let i = 0; i < 100; i++) seen.add((previous = pickTake(i, false, false, previous)));
    for (const take of ['wide', 'top', 'front', 'guitarist', 'vocalist', 'drummer'] as const) expect(seen).toContain(take);
  });
});

describe('Director', () => {
  const notes = [...run(4, 40, 0.5), ...run(40, 52, 0.1), ...run(52, 80, 0.5)];

  it('opens on the wide shot until the first note', () => {
    const director = new Director(notes);
    expect(director.shotAt(-2, beatAt(-2), false).take).toBe('wide');
    expect(director.shotAt(3, beatAt(3), false).take).toBe('wide');
  });

  it('cuts only at shot boundaries, and the cut remembers when it happened', () => {
    const director = new Director(notes);
    const first = director.shotAt(8, beatAt(8), false);
    // Same shot (beats 16..23) a moment later: nothing changes.
    expect(director.shotAt(11.4, beatAt(11.4), false)).toBe(first);
    // Next shot.
    const next = director.shotAt(12, beatAt(12), false);
    expect(next.take).not.toBe(first.take);
    expect(next.since).toBe(12);
  });

  it('is the same every play', () => {
    const takes = (director: Director) => Array.from({ length: 40 }, (_, i) => director.shotAt(i * 2, beatAt(i * 2), false).take);
    expect(takes(new Director(notes))).toEqual(takes(new Director(notes)));
  });

  it('follows the guitarist through the hard part', () => {
    const director = new Director(notes);
    // Shots start every SHOT_BEATS beats = 4 s at 120 BPM; 40..48 s is all dense notes.
    for (let t = 0; t < 40; t += 0.5) director.shotAt(t, beatAt(t), false);
    const during = [40, 44].map((t) => director.shotAt(t, beatAt(t), false).take);
    expect(during).toEqual(['guitaristHard', 'guitarist']);
    expect(SHOT_BEATS / 2).toBe(4);
  });

  it('treats a charted solo as hard even when sparse', () => {
    const director = new Director(run(0, 100, 1), [{ name: 'Solo', time: 20 }, { name: 'Chorus', time: 30 }]);
    expect(director.isHard(25)).toBe(true);
    expect(director.isHard(35)).toBe(false);
  });

  it('cuts at once when Star Power switches on', () => {
    const director = new Director(notes);
    director.shotAt(60, beatAt(60), false);
    const cut = director.shotAt(60.5, beatAt(60.5), true);
    expect(['wide', 'front', 'top']).toContain(cut.take);
    expect(cut.since).toBe(60.5);
  });
});

describe('band rig', () => {
  const rig = makeRig({ skin: 0, shirt: 0, pants: 0, shoes: 0, hair: 0, hairStyle: 'short' });
  rig.root.updateMatrixWorld(true);
  const world = (node: { getWorldPosition(v: Vector3): Vector3 }) => node.getWorldPosition(new Vector3());

  it('is built on the locked skeleton', () => {
    expect(rig.hipHeight).toBe(BODY.hipHeight);
    expect(rig.armL.upper).toBe(BODY.upperArm);
    expect(rig.armL.lower).toBe(BODY.forearm);
    expect(rig.legR.upper).toBe(BODY.thigh);
    expect(world(rig.armR.root).x).toBeCloseTo(-BODY.shoulderX);
    expect(world(rig.armR.root).y).toBeCloseTo(BODY.hipHeight + BODY.chestY + BODY.shoulderY);
  });

  it('keeps the feet on the floor with the knees slightly bent', () => {
    const hip = world(rig.legL.root).y;
    const toAnkle = hip - BODY.ankle;
    // Long enough to reach the floor even when the hips drop for a head-bang, never locked straight.
    expect(BODY.thigh + BODY.shin).toBeGreaterThan(toAnkle);
    expect(BODY.thigh + BODY.shin - toAnkle).toBeLessThan(0.15);
  });
});
