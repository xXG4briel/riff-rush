import { Application, Container, Graphics } from 'pixi.js';
import { LANE_COUNT, lanesOf } from '../chart/types';
import type { Judge } from '../game/judge';
import { Fire } from './fire';
import { laneCenter, layoutFor, scaleAt, xAt, yAt, type Layout } from './projection';
import { NOTE_SKINS, type NoteSkin } from './noteSkins';
import type { HighwayNeck, NoteStyle, PowerEffect } from './styles';

export const LANE_COLORS = [0x2cff7a, 0xff2d55, 0xffe53b, 0x2ec5ff, 0xff8a1f] as const;
const NEAR = -0.1;
/** Spacing of the decorative frets: one beat at 120 BPM. */
const FRET_SECONDS = 0.5;
const POP_SECONDS = 0.25;
/** How long the neck stays dimmed after a note played off time, and how dark it gets at most. */
const MISTAKE_SECONDS = 0.45;
const MISTAKE_DARKNESS = 0.45;
/** How long the neck sways after a note played off time. */
const SHAKE_SECONDS = 0.7;
/** Players who asked their system for less motion get the dimming only. */
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
/** Colour of every note, fire and lightning while Star Power is on. */
export const POWER_COLOR = 0x00f0ff;
const SURGE_SECONDS = 0.7;
/** Time between two lightning bolts while Star Power is on, in seconds: random within this range. */
const BOLT_GAP = [0.06, 0.22] as const;
/** How long one bolt stays, in seconds: random within this range. */
const BOLT_LIFE = [0.14, 0.3] as const;

/** A lightning bolt, in neck coordinates (across, z) so it keeps its place in perspective. Its shape is fixed for its whole life. */
interface Bolt {
  born: number;
  life: number;
  /** Main channel then branches: each a flat list of across, z pairs. */
  paths: number[][];
  /** 1 for the main channel, thinner for branches. */
  weights: number[];
}

const between = ([lo, hi]: readonly [number, number]) => lo + Math.random() * (hi - lo);

/** Midpoint displacement: splits every segment and pushes its middle sideways, `depth` times. */
function jagged(from: [number, number], to: [number, number], roughness: number, depth: number): number[] {
  let points: [number, number][] = [from, to];
  let spread = roughness;
  for (let d = 0; d < depth; d++) {
    const next: [number, number][] = [points[0]!];
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1]!;
      const [bx, bz] = points[i]!;
      next.push([(ax + bx) / 2 + (Math.random() - 0.5) * spread, (az + bz) / 2 + (Math.random() - 0.5) * spread * 0.25], points[i]!);
    }
    points = next;
    spread *= 0.55;
  }
  return points.flat();
}

/**
 * A bolt from far down the neck toward the player, with a few branches that split
 * off and die out. `across` is where it runs: beside the neck, or over it for the big strikes.
 */
function makeBolt(born: number, across: number, near: number, far: number, branches: number): Bolt {
  const main = jagged([across + (Math.random() - 0.5) * 0.1, far], [across + (Math.random() - 0.5) * 0.2, near], 0.22, 5);
  const paths = [main];
  const weights = [1];
  for (let b = 0; b < branches; b++) {
    // A branch leaves from a point of the main channel and heads off at an angle.
    const at = 2 * Math.floor(Math.random() * (main.length / 2 - 4) + 2);
    const x = main[at]!;
    const z = main[at + 1]!;
    const away = (Math.random() < 0.5 ? -1 : 1) * between([0.08, 0.22]);
    paths.push(jagged([x, z], [x + away, Math.max(NEAR, z - between([0.08, 0.25]))], 0.1, 3));
    weights.push(0.45);
  }
  return { born, life: between(BOLT_LIFE), paths, weights };
}
/** The opening wave, as fractions of the intro: when it starts, the gap between buttons, how long one button takes, and its height in radii. */
const WAVE_START = 0.05;
const WAVE_DELAY = 0.06;
const WAVE_LENGTH = 0.2;
const WAVE_HEIGHT = 1.1;
/** When the wave has run over the last button, as a fraction of the intro. */
export const WAVE_END = WAVE_START + (LANE_COUNT - 1) * WAVE_DELAY + WAVE_LENGTH;
/** How much of the intro the neck takes to swing open to full size. */
const OPENING_END = 0.6;
/** When the opening animation is over (neck open and wave done): the HUD may show from then on. */
export const INTRO_END = Math.max(WAVE_END, OPENING_END);

/** What happens on a fret when its note is hit: the head always rises, `fire` adds flames. */
export type HitEffect = 'pop' | 'fire';

export interface HighwayState {
  /** The judge of this player, or a mirror of the opponent's. */
  judge: Pick<Judge, 'notes' | 'states' | 'sustains' | 'combo'>;
  time: number;
  travelTime: number;
  held: number;
  /** Star Power is on: cyan notes and fire, plus whatever the power effect adds. */
  power?: boolean;
  /** Notes of Star Power phrases are drawn as stars. */
  isStar?: (noteIndex: number) => boolean;
  /** Opening animation, 0 (nothing) to 1 (done). Absent once it is over. */
  intro?: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const smoothstep = (value: number) => {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
};
/** Rises quickly and smoothly to 1 by `attack`, then eases back to 0 at age 1. Never jumps. */
const swell = (age: number, attack: number) => (age < attack ? smoothstep(age / attack) : 1 - smoothstep((age - attack) / (1 - attack)));
const noise = (seed: number) => {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
};

/** Draws the note highway over a black stage. Holds no game rules. */
export class Highway {
  private readonly root = new Container();
  private readonly board = new Graphics();
  private readonly notes = new Graphics();
  private readonly fire = new Fire(LANE_COUNT);
  hitEffect: HitEffect = 'fire';
  neckStyle: HighwayNeck = 'wood';
  noteStyle: NoteStyle = 'classic';
  private layout: Layout = layoutFor(1, 1);
  private flashes: number[] = Array(LANE_COUNT).fill(-Infinity);
  private mistakeAt = -Infinity;
  private surgeAt = -Infinity;
  /** What Star Power looks like on the neck. The gradient lives on the page (see the game screen), so here it only tints the neck. */
  powerEffect: PowerEffect = 'lightning';
  private bolts: Bolt[] = [];
  private nextBoltAt = -Infinity;
  private dimmed = false;
  private power = false;
  /** Everything that belongs to the neck, so it can be moved aside from the backdrop. */
  private readonly lane = new Container();
  /** -1 / 1 puts the highway on the left / right half; 0 uses the whole screen. */
  private side: -1 | 0 | 1 = 0;

  constructor(private readonly app: Application) {
    this.lane.addChild(this.board, this.notes, this.fire.view);
    this.root.addChild(this.lane);
    app.stage.addChild(this.root);
  }

  /** Lights up the fret buttons of a note that was just hit. */
  flash(mask: number, time: number): void {
    for (const lane of lanesOf(mask)) this.flashes[lane] = time;
  }

  reset(): void {
    this.flashes.fill(-Infinity);
    this.mistakeAt = -Infinity;
    this.surgeAt = -Infinity;
    this.bolts = [];
    this.nextBoltAt = -Infinity;
  }

  /** A wave of light over the neck when Star Power switches on. */
  surge(time: number): void {
    this.surgeAt = time;
    if (this.powerEffect !== 'lightning') return;
    // The opening strike: bolts down both rails and two over the neck itself.
    for (const side of [-1, 1]) {
      this.bolts.push(makeBolt(time, side * 1.12, NEAR, 1, 4));
      this.bolts.push(makeBolt(time + 0.05, side * 0.45, 0.02, 0.95, 3));
    }
    this.nextBoltAt = time + 0.25;
  }

  /** Splits the screen with another highway. */
  place(side: -1 | 0 | 1): void {
    if (side === this.side) return;
    this.side = side;
    // Forces a new layout on the next frame.
    this.layout = layoutFor(0, 0);
  }

  /** A failed player's highway fades away. */
  dim(dimmed: boolean): void {
    this.dimmed = dimmed;
  }

  set visible(visible: boolean) {
    this.root.visible = visible;
  }

  /** Darkens and shakes the neck for a moment after an early or late note. */
  mistake(time: number): void {
    this.mistakeAt = time;
  }

  /** `state` is null in menus, where the stage is just black. */
  draw(state: HighwayState | null): void {
    const { width, height } = this.app.screen;
    if (width !== this.layout.width || height !== this.layout.height) {
      this.layout = layoutFor(width, height, this.side !== 0);
    }
    this.board.clear();
    this.notes.clear();
    this.power = state?.power ?? false;
    this.moveNeck(width, height, state);
    if (!state) {
      this.fire.hide();
      return;
    }
    this.drawBoard(state);
    this.drawMistake(state.time);
    this.drawNotes(state);
    this.drawPops(state);
    // Some note styles make their own hit effect instead of flames.
    if (this.hitEffect === 'fire' && this.skin.fire) this.drawFlames(state.time);
    else this.fire.hide();
  }

  /** The neck unfolds from the middle at the start and dips down and shakes after a mistake. */
  private moveNeck(width: number, height: number, state: HighwayState | null): void {
    const lane = this.lane;
    lane.pivot.set(width / 2, height / 2);
    let dip = 0;
    let tilt = 0;
    let scale = 1;
    let fade = 1;
    if (state) {
      const age = (state.time - this.mistakeAt) / SHAKE_SECONDS;
      if (age >= 0 && age < 1 && !reducedMotion.matches) {
        // Fades to nothing by the end, so the sway never stops with a jump.
        const decay = (1 - age) * (1 - age);
        // A soft sag and a slow sway: it sinks a little, comes back and settles.
        dip = height * 0.016 * decay * (1 - Math.cos(2 * Math.PI * 1.5 * age));
        tilt = 0.01 * decay * Math.sin(2 * Math.PI * 1.5 * age);
      }
      const opening = clamp01((state.intro ?? 1) / OPENING_END);
      const eased = 1 - Math.pow(1 - opening, 3);
      scale = 0.04 + 0.96 * eased;
      tilt += -0.8 * (1 - eased);
      fade = clamp01(opening * 2.5);
    }
    lane.position.set(width / 2 + this.side * width * 0.25, height / 2 + dip);
    lane.rotation = tilt;
    lane.scale.set(scale);
    lane.alpha = (this.dimmed ? 0.3 : 1) * fade;
  }

  private quad(g: Graphics, left: number, right: number, near: number, far: number): Graphics {
    const l = this.layout;
    return g.poly([
      xAt(l, left, near), yAt(l, near),
      xAt(l, right, near), yAt(l, near),
      xAt(l, right, far), yAt(l, far),
      xAt(l, left, far), yAt(l, far),
    ]);
  }

  private drawBoard({ time, travelTime, held, intro = 1 }: HighwayState): void {
    const l = this.layout;
    const g = this.board;
    this.drawNeck(g, time, travelTime);
    this.drawPowerEffect(g, time);
    this.quad(g, -1, 1, -0.07, 0.07).fill({ color: 0x000000, alpha: 0.45 });

    for (let lane = 0; lane < LANE_COUNT; lane++) {
      const x = xAt(l, laneCenter(lane), 0);
      const r = l.halfWidth * 0.175;
      // At the start a wave runs over the buttons, left to right: each one goes up and comes back down.
      const phase = clamp01((intro - WAVE_START - lane * WAVE_DELAY) / WAVE_LENGTH);
      const arc = Math.sin(Math.PI * phase);
      const lift = r * WAVE_HEIGHT * arc;
      if (lift > 0) {
        // The empty socket stays on the strike line and the colour glows under the raised button.
        g.ellipse(x, l.strikeY, r, r * 0.36).fill(0x17181d);
        g.ellipse(x, l.strikeY, r * (1 + arc * 0.25), r * 0.36 * (1 + arc * 0.25)).stroke({ color: LANE_COLORS[lane]!, width: r * 0.1, alpha: arc });
      }
      this.skin.target(g, x, l.strikeY - lift, r, LANE_COLORS[lane]!, (held & (1 << lane)) !== 0 || arc > 0.6);
    }
  }

  /**
   * Star Power on the neck: a flash when it starts, then lightning or a cyan glow
   * rising from the far end. "Off" leaves the neck alone: only the notes (and their
   * fire) turn cyan.
   */
  private drawPowerEffect(g: Graphics, time: number): void {
    if (this.powerEffect === 'off') return;
    const surge = (time - this.surgeAt) / SURGE_SECONDS;
    if (surge >= 0 && surge < 1) this.quad(g, -1, 1, NEAR, 1).fill({ color: POWER_COLOR, alpha: (1 - surge) * (this.powerEffect === 'gradient' ? 0.3 : 0.4) });
    if (this.powerEffect === 'gradient') {
      if (!this.power) return;
      // Bands of cyan, stronger toward the horizon: a gradient that breathes slowly.
      const breathe = 0.75 + 0.25 * Math.sin(time * 4);
      for (let band = 0; band < 8; band++) {
        const near = 0.25 + band * 0.1;
        this.quad(g, -1, 1, near, near + 0.1).fill({ color: POWER_COLOR, alpha: 0.025 * (band + 1) * breathe });
      }
      return;
    }
    this.drawLightning(g, time);
  }

  /** Neon lightning along both sides of the neck: branching bolts that strike, flicker and fade. */
  private drawLightning(g: Graphics, time: number): void {
    if (!this.power) {
      this.bolts = [];
      return;
    }
    if (time >= this.nextBoltAt) {
      const side = Math.random() < 0.5 ? -1 : 1;
      this.bolts.push(makeBolt(time, side * between([1.06, 1.22]), NEAR + Math.random() * 0.2, between([0.6, 1]), Math.floor(between([1, 4]))));
      this.nextBoltAt = time + between(BOLT_GAP);
    }
    // Pausing rewinds the song: bolts from the future go too.
    this.bolts = this.bolts.filter((b) => time < b.born + b.life && time >= b.born - 1);
    const l = this.layout;
    const unit = l.halfWidth * 0.01;
    for (const bolt of this.bolts) {
      const age = (time - bolt.born) / bolt.life;
      if (age < 0) continue;
      // White hot when it strikes, then fading with a flicker.
      const flicker = age < 0.15 ? 1 : (1 - age) * (0.6 + 0.4 * noise(Math.floor(time * 40) + bolt.born * 97));
      // A fresh strike lights up the neck on its side.
      const across = bolt.paths[0]![0]!;
      if (age < 0.4) {
        const edge = Math.sign(across) || 1;
        const reach = Math.min(0.6, Math.abs(across) * 0.5);
        this.quad(g, edge > 0 ? 1 - reach : -1, edge > 0 ? 1 : -1 + reach, NEAR, 1).fill({ color: POWER_COLOR, alpha: 0.1 * (1 - age / 0.4) });
      }
      bolt.paths.forEach((path, p) => {
        const weight = bolt.weights[p]!;
        for (const [color, width, alpha] of [[POWER_COLOR, 12, 0.22], [POWER_COLOR, 5, 0.75], [0xffffff, 1.8, 1]] as const) {
          for (let i = 2; i < path.length; i += 2) {
            // Thinner far away and toward the tip of a branch.
            const z = path[i + 1]!;
            const taper = p === 0 ? 1 : 1 - (i / path.length) * 0.7;
            g.moveTo(xAt(l, path[i - 2]!, path[i - 1]!), yAt(l, path[i - 1]!));
            g.lineTo(xAt(l, path[i]!, z), yAt(l, z));
            g.stroke({ color, width: Math.max(0.6, width * unit * weight * taper * scaleAt(Math.max(0, z))), alpha: alpha * flicker, cap: 'round' });
          }
        }
      });
    }
  }

  private drawMistake(time: number): void {
    const age = (time - this.mistakeAt) / MISTAKE_SECONDS;
    // Dims in over a few frames and fades out slowly, instead of flashing grey at once.
    if (age >= 0 && age < 1) this.quad(this.board, -1, 1, NEAR, 1).fill({ color: 0x26262c, alpha: swell(age, 0.15) * MISTAKE_DARKNESS });
  }

  /** The neck in the chosen style, then its side rails, which turn cyan with Star Power unless the effect is off. */
  private drawNeck(g: Graphics, time: number, travelTime: number): void {
    if (this.neckStyle === 'neon') this.drawNeonNeck(g, time, travelTime);
    else if (this.neckStyle === 'midnight') this.drawMidnightNeck(g, time, travelTime);
    else if (this.neckStyle === 'practice') this.drawPracticeNeck(g, time, travelTime);
    else this.drawWoodNeck(g, time, travelTime);
    this.drawRails(g, time);
  }

  /** Calls `line` for every beat line on the neck: one per beat at 120 BPM, scrolling at note speed. */
  private beatLines(time: number, travelTime: number, line: (z: number) => void): void {
    const phase = ((time % FRET_SECONDS) + FRET_SECONDS) % FRET_SECONDS;
    for (let z = -phase / travelTime; z < 1; z += FRET_SECONDS / travelTime) if (z >= NEAR) line(z);
  }

  /** Classic: dark wood with metal frets scrolling at note speed and one string per lane. */
  private drawWoodNeck(g: Graphics, time: number, travelTime: number): void {
    this.quad(g, -1, 1, NEAR, 1).fill(0x100906);
    // Wood grain: fixed pseudo-random streaks along the neck.
    for (let i = 0; i < 46; i++) {
      const across = -0.98 + ((i * 0.618) % 1) * 1.94;
      this.quad(g, across, across + 0.004 + (i % 5) * 0.004, NEAR, 1).fill({ color: i % 3 === 0 ? 0x000000 : 0x6b3a20, alpha: 0.35 });
    }
    this.beatLines(time, travelTime, (z) => {
      this.quad(g, -1, 1, z - 0.012, z).fill({ color: 0x000000, alpha: 0.5 });
      this.quad(g, -1, 1, z, z + 0.012).fill(0xb9bccb);
      this.quad(g, -1, 1, z + 0.003, z + 0.006).fill(0xffffff);
    });
    for (let lane = 0; lane < LANE_COUNT; lane++) {
      const c = laneCenter(lane);
      this.quad(g, c - 0.009, c + 0.009, NEAR, 1).fill({ color: 0x000000, alpha: 0.5 });
      this.quad(g, c - 0.004, c + 0.004, NEAR, 1).fill(0xd8dbe6);
    }
  }

  /** Practice: light beige maple with dark frets and strings, calm and always the same, whatever the settings say. */
  private drawPracticeNeck(g: Graphics, time: number, travelTime: number): void {
    this.quad(g, -1, 1, NEAR, 1).fill(0xd8c49c);
    // Soft grain, lighter and darker than the wood.
    for (let i = 0; i < 40; i++) {
      const across = -0.98 + ((i * 0.618) % 1) * 1.94;
      this.quad(g, across, across + 0.004 + (i % 5) * 0.004, NEAR, 1).fill({ color: i % 3 === 0 ? 0xf0e2c0 : 0xb89f72, alpha: 0.35 });
    }
    // Far away it fades slightly, so the notes coming in stand out.
    this.quad(g, -1, 1, 0.7, 1).fill({ color: 0x000000, alpha: 0.12 });
    this.beatLines(time, travelTime, (z) => {
      this.quad(g, -1, 1, z - 0.012, z).fill({ color: 0x000000, alpha: 0.18 });
      this.quad(g, -1, 1, z, z + 0.012).fill(0x6f6a62);
      this.quad(g, -1, 1, z + 0.003, z + 0.006).fill(0xe9e6df);
    });
    for (let lane = 0; lane < LANE_COUNT; lane++) {
      const c = laneCenter(lane);
      this.quad(g, c - 0.008, c + 0.008, NEAR, 1).fill({ color: 0x000000, alpha: 0.2 });
      this.quad(g, c - 0.004, c + 0.004, NEAR, 1).fill(0x5d5850);
    }
  }

  /** Synthwave: deep purple with a neon grid, pink beat lines and cyan lane lines, glowing toward the horizon. */
  private drawNeonNeck(g: Graphics, time: number, travelTime: number): void {
    this.quad(g, -1, 1, NEAR, 1).fill(0x0b0418);
    // A purple haze far away, like a sunset over the grid.
    this.quad(g, -1, 1, 0.55, 1).fill({ color: 0x3a0f52, alpha: 0.35 });
    this.quad(g, -1, 1, 0.8, 1).fill({ color: 0x6a1a7a, alpha: 0.3 });
    this.beatLines(time, travelTime, (z) => {
      this.quad(g, -1, 1, z - 0.01, z + 0.01).fill({ color: 0xff2d95, alpha: 0.18 });
      this.quad(g, -1, 1, z - 0.003, z + 0.003).fill({ color: 0xff2d95, alpha: 0.85 });
    });
    // Lines between the lanes rather than strings over them.
    for (let lane = 0; lane <= LANE_COUNT; lane++) {
      const c = laneCenter(lane) - 0.2;
      if (Math.abs(c) > 0.99) continue;
      this.quad(g, c - 0.012, c + 0.012, NEAR, 1).fill({ color: 0x00f0ff, alpha: 0.12 });
      this.quad(g, c - 0.003, c + 0.003, NEAR, 1).fill({ color: 0x00f0ff, alpha: 0.6 });
    }
  }

  /** Midnight: flat matte black with faint lines, nothing to distract from the notes. */
  private drawMidnightNeck(g: Graphics, time: number, travelTime: number): void {
    this.quad(g, -1, 1, NEAR, 1).fill(0x0b0b0e);
    for (let lane = 0; lane < LANE_COUNT; lane += 2) {
      // Every other lane slightly lighter, so the lanes read without lines.
      const c = laneCenter(lane);
      this.quad(g, c - 0.2, c + 0.2, NEAR, 1).fill({ color: 0xffffff, alpha: 0.025 });
    }
    this.beatLines(time, travelTime, (z) => {
      this.quad(g, -1, 1, z - 0.002, z + 0.002).fill({ color: 0xffffff, alpha: 0.12 });
    });
  }

  private drawRails(g: Graphics, time: number): void {
    for (const edge of [-1, 1]) {
      if (this.power && this.powerEffect !== 'off') {
        // The rail itself pulses; nothing spills over the neck or past it.
        const pulse = 0.5 + 0.5 * Math.sin(time * 9);
        this.quad(g, edge - 0.05, edge + 0.05, NEAR, 1).fill(0x05222c);
        this.quad(g, edge - 0.03, edge + 0.02, NEAR, 1).fill(0x0d8da0);
        this.quad(g, edge - 0.03, edge + 0.02, NEAR, 1).fill({ color: POWER_COLOR, alpha: 0.35 * pulse });
        this.quad(g, edge - 0.012, edge - 0.002, NEAR, 1).fill(0xb8ffff);
      } else if (this.neckStyle === 'neon') {
        this.quad(g, edge - 0.16, edge + 0.16, NEAR, 1).fill({ color: 0xff2d95, alpha: 0.08 });
        this.quad(g, edge - 0.035, edge + 0.035, NEAR, 1).fill(0x3a0b2a);
        this.quad(g, edge - 0.018, edge + 0.018, NEAR, 1).fill(0xff2d95);
        this.quad(g, edge - 0.005, edge + 0.005, NEAR, 1).fill(0xffd0ea);
      } else if (this.neckStyle === 'midnight') {
        this.quad(g, edge - 0.012, edge + 0.012, NEAR, 1).fill(0x3a3a44);
      } else {
        this.quad(g, edge - 0.05, edge + 0.05, NEAR, 1).fill(0x222228);
        this.quad(g, edge - 0.03, edge + 0.02, NEAR, 1).fill(0x73737f);
        this.quad(g, edge - 0.012, edge - 0.002, NEAR, 1).fill(0xb4b4be);
      }
    }
  }

  /** The look of the notes and buttons, from the note style. */
  private get skin(): NoteSkin {
    return NOTE_SKINS[this.noteStyle];
  }

  /** A hit or a held sustain on each fret button, drawn by the note style. */
  private drawPops({ time, judge }: HighwayState): void {
    const l = this.layout;
    const r = l.halfWidth * 0.175;
    const holding = judge.sustains.reduce((mask, s) => mask | s.mask, 0);
    for (let lane = 0; lane < LANE_COUNT; lane++) {
      const since = time - this.flashes[lane]!;
      const age = since / POP_SECONDS;
      const popping = age >= 0 && age < 1;
      const held = (holding & (1 << lane)) !== 0 && since >= 0;
      if (!popping && !held) continue;
      this.skin.pop(this.notes, xAt(l, laneCenter(lane), 0), l.strikeY, r, LANE_COLORS[lane]!, { age: popping ? age : null, since, held });
    }
  }

  /** Fire over the targets of notes that were just hit. */
  private drawFlames(time: number): void {
    // The fire takes the colour of the notes: cyan during Star Power.
    const ice = this.power;
    const l = this.layout;
    for (let lane = 0; lane < LANE_COUNT; lane++) {
      const age = time - this.flashes[lane]!;
      this.fire.draw(lane, age, xAt(l, laneCenter(lane), 0), l.strikeY, l.halfWidth * 0.165, LANE_COLORS[lane]!, ice);
    }
  }

  private drawNotes({ judge, time, travelTime, isStar }: HighwayState): void {
    const l = this.layout;
    const g = this.notes;
    const sustaining = new Set(judge.sustains.map((s) => s.index));

    // Back to front, so nearer notes cover farther ones.
    for (let i = judge.notes.length - 1; i >= 0; i--) {
      const note = judge.notes[i]!;
      const head = (note.time - time) / travelTime;
      const tail = (note.time + note.duration - time) / travelTime;
      if (head > 1 || tail < NEAR) continue;
      const state = judge.states[i];
      const active = sustaining.has(i);

      for (const lane of lanesOf(note.mask)) {
        const c = laneCenter(lane);
        const color = this.power ? POWER_COLOR : LANE_COLORS[lane]!;

        if (note.duration > 0 && (state !== 'hit' || active)) {
          const from = Math.max(active ? 0 : NEAR, head);
          const to = Math.min(1, tail);
          if (to > from) {
            this.skin.tail((half) => this.quad(g, c - half, c + half, from, to), state === 'missed' ? 0x555566 : color, active);
          }
        }

        if (state === 'hit' || head < NEAR) continue;
        const radius = l.halfWidth * 0.16 * scaleAt(head);
        const draw = state === 'pending' && isStar?.(i) ? this.skin.star : this.skin.gem;
        draw(g, xAt(l, c, head), yAt(l, head), radius, state === 'missed' ? 0x555566 : color);
      }
    }
  }
}
