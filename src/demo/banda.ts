// Dev page for the stage backdrop (`npm run dev`, then /banda.html): the band behind the
// real highway, with every camera take on a key. Not part of the game build.
import '@fontsource/oswald/latin-700.css';
import { Application } from 'pixi.js';
import type { Note } from '../chart/types';
import type { NoteState } from '../game/judge';
import { Highway } from '../render/highway';
import { loadSettings } from '../settings';
import { Director, TAKES, type Shot, type Take } from '../stage/director';
import { STAGE_QUALITIES, type StageQuality } from '../stage/types';

const BPM = 160;
const TRAVEL = 1.2;
const requested = new URLSearchParams(location.search).get('qualidade');
const quality: StageQuality = STAGE_QUALITIES.includes(requested as StageQuality) ? (requested as StageQuality) : 'high';

/** A dense solo: runs up and down the frets in eighths and sixteenths, with a chord every bar. */
function soloNotes(): Note[] {
  const beat = 60 / BPM;
  const notes: Note[] = [];
  const run = [0, 1, 2, 3, 4, 3, 2, 1, 2, 3, 4, 3, 1, 2, 0, 1];
  let step = 0;
  for (let b = 4; b < 4 * 600; b += 0.5) {
    const bar = Math.floor(b / 4);
    const sixteenths = bar % 4 === 2 || bar % 4 === 3;
    const parts = sixteenths ? [0, 0.25] : [0];
    for (const part of parts) {
      const at = b + part;
      const chord = at % 4 === 0;
      const lane = run[step++ % run.length]!;
      const mask = chord ? (1 << lane) | (1 << Math.min(4, lane + 2)) : 1 << lane;
      const hold = bar % 8 === 7 && at % 4 === 0;
      notes.push({ time: at * beat, mask, duration: hold ? beat * 1.5 : 0, beats: hold ? 1.5 : 0 });
      if (hold) {
        b += 1.5;
        break;
      }
    }
  }
  return notes;
}

async function main(): Promise<void> {
  const settings = loadSettings();
  const pixi = new Application();
  await pixi.init({
    preference: 'webgl',
    resizeTo: window,
    antialias: true,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio, 2),
    backgroundAlpha: 0,
    background: '#000000',
  });
  document.getElementById('front')!.append(pixi.canvas);

  const { ThreeStage } = await import('../stage/three/stage');
  const scene = new ThreeStage(document.getElementById('back')!, quality);
  const label = document.getElementById('take')!;

  const highway = new Highway(pixi);
  highway.neckStyle = settings.neckStyle;
  highway.noteStyle = settings.noteStyle;
  highway.powerEffect = settings.powerEffect;

  const notes = soloNotes();
  const director = new Director(notes);
  /** A take forced from the keyboard, or null to let the director cut. */
  let forced: Shot | null = null;
  const judge = { notes, states: notes.map((): NoteState => 'pending'), sustains: [] as { index: number; end: number; mask: number }[], combo: 0 };
  let next = 0;
  let held = 0;
  let heldUntil = 0;
  let power = false;
  let showHighway = true;
  const start = performance.now();
  const clock = () => (performance.now() - start) / 1000;

  window.addEventListener('keydown', (event) => {
    if (event.key === 'h' || event.key === 'H') {
      showHighway = !showHighway;
      highway.visible = showHighway;
    } else if (event.key === 'p' || event.key === 'P') {
      power = !power;
      if (power) highway.surge(clock());
      scene.power(power, clock());
    } else if (event.key >= '1' && event.key <= String(TAKES.length)) {
      forced = { take: TAKES[Number(event.key) - 1] as Take, since: clock() };
    } else if (event.key === '0') {
      forced = null;
    }
  });

  pixi.ticker.add(() => {
    const time = clock();
    // Plays every note perfectly, like the autoplay bot.
    while (next < notes.length && notes[next]!.time <= time) {
      const note = notes[next]!;
      judge.states[next] = 'hit';
      judge.combo++;
      highway.flash(note.mask, time);
      scene.hit(time, note.mask);
      held = note.mask;
      heldUntil = note.time + Math.max(0.08, note.duration);
      if (note.duration > 0) judge.sustains.push({ index: next, end: note.time + note.duration, mask: note.mask });
      next++;
    }
    judge.sustains = judge.sustains.filter((s) => s.end > time);
    if (time > heldUntil) held = 0;
    const beat = (time * BPM) / 60;
    const shot = forced ?? director.shotAt(time, beat, power);
    label.textContent = `${shot.take}${forced ? '' : ' (director)'}`;
    scene.update(time, beat, shot);
    highway.draw({ judge, time, travelTime: TRAVEL, held, power });
  });
}

void main();
