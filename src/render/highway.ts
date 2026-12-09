import { Application, Container, Graphics } from 'pixi.js';
import { LANE_COUNT, lanesOf } from '../chart/types';
import type { Judge } from '../game/judge';
import { Fire } from './fire';
import { laneCenter, layoutFor, scaleAt, xAt, yAt, type Layout } from './projection';

export const LANE_COLORS = [0x2cff7a, 0xff2d55, 0xffe53b, 0x2ec5ff, 0xff8a1f] as const;
const NEAR = -0.1;
/** Spacing of the decorative frets: one beat at 120 BPM. */
const FRET_SECONDS = 0.5;
const POP_SECONDS = 0.25;
const MISTAKE_SECONDS = 0.25;
/** How long the neck shakes after a note played off time. */
const SHAKE_SECONDS = 0.5;
/** How far the head of a fret rises, in button radii: on a hit, and while its sustain is held. */
const POP_LIFT = 0.28;
const HOLD_LIFT = 0.47;
/** Colour of every note, fire and lightning while Star Power is on. */
export const POWER_COLOR = 0x00f0ff;
const SURGE_SECONDS = 0.7;
/** The opening wave, as fractions of the intro: when it starts, the gap between buttons, how long one button takes, and its height in radii. */
const WAVE_START = 0.05;
const WAVE_DELAY = 0.06;
const WAVE_LENGTH = 0.2;
const WAVE_HEIGHT = 1.1;
/** When the wave has run over the last button, as a fraction of the intro. */
export const WAVE_END = WAVE_START + (LANE_COUNT - 1) * WAVE_DELAY + WAVE_LENGTH;

/** What happens on a fret when its note is hit: the head always rises, `fire` adds flames. */
export type HitEffect = 'pop' | 'fire';

export interface HighwayState {
  /** The judge of this player, or a mirror of the opponent's. */
  judge: Pick<Judge, 'notes' | 'states' | 'sustains' | 'combo'>;
  time: number;
  travelTime: number;
  held: number;
  /** Star Power is on: cyan notes and neck, blue fire and lightning. */
  power?: boolean;
  /** Notes of Star Power phrases are drawn as stars. */
  isStar?: (noteIndex: number) => boolean;
  /** Opening animation, 0 (nothing) to 1 (done). Absent once it is over. */
  intro?: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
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
  private layout: Layout = layoutFor(1, 1);
  private flashes: number[] = Array(LANE_COUNT).fill(-Infinity);
  private mistakeAt = -Infinity;
  private surgeAt = -Infinity;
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
  }

  /** A wave of light over the neck when Star Power switches on. */
  surge(time: number): void {
    this.surgeAt = time;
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
    if (this.hitEffect === 'fire') this.drawFlames(state.time);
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
      if (age >= 0 && age < 1) {
        const decay = Math.exp(-4.5 * age);
        // Always down: it drops, springs back and settles, wobbling a little.
        dip = height * 0.035 * decay * (1 - Math.cos(2 * Math.PI * 2.2 * age));
        tilt = 0.022 * decay * Math.sin(2 * Math.PI * 3 * age);
      }
      const opening = clamp01((state.intro ?? 1) / 0.6);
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
    if (this.power) this.drawLightning(g, time);
    const surge = (time - this.surgeAt) / SURGE_SECONDS;
    if (surge >= 0 && surge < 1) this.quad(g, -1, 1, NEAR, 1).fill({ color: POWER_COLOR, alpha: (1 - surge) * 0.4 });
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
      this.drawTarget(g, x, l.strikeY - lift, r, LANE_COLORS[lane]!, (held & (1 << lane)) !== 0 || arc > 0.6);
    }
  }

  /** Neon lightning crackling along both sides of the neck. It strikes at about 16 frames per second. */
  private drawLightning(g: Graphics, time: number): void {
    const l = this.layout;
    const frame = Math.floor(time * 16);
    const widen = l.halfWidth * 0.008;
    for (const side of [-1, 1]) {
      for (let bolt = 0; bolt < 2; bolt++) {
        const seed = frame * 13 + bolt * 71 + (side + 1) * 29;
        // Some frames are dark, which makes it flicker.
        if (noise(seed) < 0.18) continue;
        const start = noise(seed + 1) * 0.35;
        const length = 0.45 + noise(seed + 2) * 0.55;
        const base = side * (1.14 + bolt * 0.14);
        const points: number[] = [];
        const fork: number[] = [];
        const steps = 11;
        for (let i = 0; i <= steps; i++) {
          const z = NEAR + start + (i / steps) * length * (1 - NEAR - start);
          const across = base + (noise(seed + 10 + i) - 0.5) * 0.2;
          points.push(xAt(l, across, z), yAt(l, z));
          if (i === 5) fork.push(xAt(l, across, z), yAt(l, z));
          if (i > 5 && i < 9) fork.push(xAt(l, across + side * 0.04 * (i - 5) + (noise(seed + 40 + i) - 0.5) * 0.1, z), yAt(l, z));
        }
        const strokes = [points, fork];
        for (const path of strokes) {
          for (const [color, width, alpha] of [[POWER_COLOR, 7, 0.22], [POWER_COLOR, 3, 0.75], [0xffffff, 1.2, 1]] as const) {
            g.moveTo(path[0]!, path[1]!);
            for (let i = 2; i < path.length; i += 2) g.lineTo(path[i]!, path[i + 1]!);
            g.stroke({ color, width: width * widen * 0.45 + width * 0.35, alpha });
          }
        }
      }
    }
  }

  private drawMistake(time: number): void {
    const age = (time - this.mistakeAt) / MISTAKE_SECONDS;
    if (age >= 0 && age < 1) this.quad(this.board, -1, 1, NEAR, 1).fill({ color: 0x26262c, alpha: (1 - age) * 0.8 });
  }

  /** Wooden neck with metal frets scrolling at note speed, one string per lane and chrome rails. */
  private drawNeck(g: Graphics, time: number, travelTime: number): void {
    this.quad(g, -1, 1, NEAR, 1).fill(0x100906);
    // Wood grain: fixed pseudo-random streaks along the neck.
    for (let i = 0; i < 46; i++) {
      const across = -0.98 + ((i * 0.618) % 1) * 1.94;
      this.quad(g, across, across + 0.004 + (i % 5) * 0.004, NEAR, 1).fill({ color: i % 3 === 0 ? 0x000000 : 0x6b3a20, alpha: 0.35 });
    }

    const phase = ((time % FRET_SECONDS) + FRET_SECONDS) % FRET_SECONDS;
    for (let z = -phase / travelTime; z < 1; z += FRET_SECONDS / travelTime) {
      if (z < NEAR) continue;
      this.quad(g, -1, 1, z - 0.012, z).fill({ color: 0x000000, alpha: 0.5 });
      this.quad(g, -1, 1, z, z + 0.012).fill(0xb9bccb);
      this.quad(g, -1, 1, z + 0.003, z + 0.006).fill(0xffffff);
    }

    for (let lane = 0; lane < LANE_COUNT; lane++) {
      const c = laneCenter(lane);
      this.quad(g, c - 0.009, c + 0.009, NEAR, 1).fill({ color: 0x000000, alpha: 0.5 });
      this.quad(g, c - 0.004, c + 0.004, NEAR, 1).fill(0xd8dbe6);
    }

    for (const edge of [-1, 1]) {
      if (this.power) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 9);
        this.quad(g, edge - 0.3, edge + 0.3, NEAR, 1).fill({ color: POWER_COLOR, alpha: 0.07 + pulse * 0.05 });
        this.quad(g, edge - 0.05, edge + 0.05, NEAR, 1).fill(0x05222c);
        this.quad(g, edge - 0.03, edge + 0.02, NEAR, 1).fill(0x0d8da0);
        this.quad(g, edge - 0.012, edge - 0.002, NEAR, 1).fill(0xb8ffff);
        continue;
      }
      this.quad(g, edge - 0.05, edge + 0.05, NEAR, 1).fill(0x222228);
      this.quad(g, edge - 0.03, edge + 0.02, NEAR, 1).fill(0x73737f);
      this.quad(g, edge - 0.012, edge - 0.002, NEAR, 1).fill(0xb4b4be);
    }
  }

  /** Flat oval button: coloured rim, very dark ring and dark centre, which lights up while held. */
  private drawTarget(g: Graphics, x: number, y: number, r: number, color: number, down: boolean): void {
    const ry = r * 0.36;
    g.ellipse(x, y + r * 0.09, r, ry).fill({ color: 0x000000, alpha: 0.55 });
    g.ellipse(x, y, r, ry).fill(color);
    g.ellipse(x, y - r * 0.02, r * 0.78, ry * 0.76).fill(0x17181d);
    g.ellipse(x, y - r * (down ? 0.02 : 0.05), r * 0.52, ry * 0.5).fill(down ? color : 0x3b3d46);
    if (down) g.ellipse(x, y - r * 0.04, r * 0.26, ry * 0.24).fill({ color: 0xffffff, alpha: 0.75 });
  }

  /** Domed oval gem: white base, coloured body and a white oval with a black rim on top. */
  private drawGem(g: Graphics, x: number, y: number, r: number, color: number): void {
    // Every vertical measure uses `v`, so the gem can be flattened without narrowing it.
    const v = r * 0.7;
    g.ellipse(x, y + v * 0.14, r * 1.06, v * 0.52).fill({ color: 0x000000, alpha: 0.5 });
    g.ellipse(x, y + v * 0.08, r, v * 0.52).fill(0x9a9da8);
    g.ellipse(x, y, r, v * 0.52).fill(0xf4f5fa);
    this.dome(g, x, y - v * 0.05, r * 0.82, v * 0.34, v * 0.86).fill(color);
    // Shine on the upper left of the dome.
    g.ellipse(x - r * 0.4, y - v * 0.31, r * 0.2, v * 0.1).fill({ color: 0xffffff, alpha: 0.45 });
    g.ellipse(x, y - v * 0.52, r * 0.5, v * 0.26).fill(0x08080c);
    g.ellipse(x, y - v * 0.54, r * 0.33, v * 0.15).fill(0xf4f5fa);
  }

  /** Star-shaped gem, lying on the neck, worn by the notes of a Star Power phrase. */
  private drawStar(g: Graphics, x: number, y: number, r: number, color: number): void {
    const points = (radius: number, lift: number) =>
      Array.from({ length: 10 }, (_, i) => {
        const angle = (i * Math.PI) / 5 - Math.PI / 2;
        const reach = i % 2 === 0 ? radius : radius * 0.52;
        return [x + Math.cos(angle) * reach, y - lift + Math.sin(angle) * reach * 0.5];
      }).flat();
    g.poly(points(r * 1.45, -r * 0.1)).fill({ color: 0x000000, alpha: 0.5 });
    g.poly(points(r * 1.4, 0)).fill(0xf4f5fa);
    g.poly(points(r * 1.08, r * 0.08)).fill(color);
    g.ellipse(x, y - r * 0.12, r * 0.4, r * 0.17).fill(0x08080c);
    g.ellipse(x, y - r * 0.14, r * 0.26, r * 0.1).fill(0xf4f5fa);
  }

  /** Half sphere seen from above: curved top over an elliptical bottom edge. */
  private dome(g: Graphics, x: number, y: number, rx: number, ry: number, height: number): Graphics {
    return g
      .moveTo(x - rx, y)
      .bezierCurveTo(x - rx, y - height, x + rx, y - height, x + rx, y)
      .bezierCurveTo(x + rx, y + ry * 1.33, x - rx, y + ry * 1.33, x - rx, y)
      .closePath();
  }

  /** The head of the button rises a little out of its ring, higher while the sustain is held, and shows the note colour. */
  private drawPops({ time, judge }: HighwayState): void {
    const l = this.layout;
    const g = this.notes;
    const r = l.halfWidth * 0.175;
    const holding = judge.sustains.reduce((mask, s) => mask | s.mask, 0);
    for (let lane = 0; lane < LANE_COUNT; lane++) {
      const since = time - this.flashes[lane]!;
      const age = since / POP_SECONDS;
      const popping = age >= 0 && age < 1;
      const held = (holding & (1 << lane)) !== 0 && since >= 0;
      if (!popping && !held) continue;
      const x = xAt(l, laneCenter(lane), 0);
      const y = l.strikeY;
      const color = LANE_COLORS[lane]!;
      // Up fast, down slower.
      const pop = popping ? POP_LIFT * Math.sin(Math.PI * Math.sqrt(age)) : 0;
      const hold = held ? HOLD_LIFT * clamp01(since / 0.1) : 0;
      const lift = r * Math.max(pop, hold);
      const head = r * 0.62;
      const ry = head * 0.38;
      if (popping) g.ellipse(x, y, r * (1.05 + age * 0.35), r * (0.4 + age * 0.14)).stroke({ color, width: r * 0.08, alpha: 1 - age });
      // The shaft under the raised head, then its metal top with a circle of the note colour in the middle.
      g.ellipse(x, y, head, ry).fill(0x17181d);
      g.rect(x - head, y - lift, head * 2, lift).fill(0x3b3d46);
      g.ellipse(x, y - lift, head, ry).fill(0x5d606c);
      g.ellipse(x, y - lift, head * 0.84, ry * 0.84).fill(0x17181d);
      const grow = clamp01(since / 0.06);
      g.ellipse(x, y - lift, head * 0.8 * grow, ry * 0.8 * grow).fill({ color, alpha: 0.35 });
      g.ellipse(x, y - lift, head * 0.56 * grow, ry * 0.56 * grow).fill(color);
      g.ellipse(x, y - lift - ry * 0.12, head * 0.24 * grow, ry * 0.24 * grow).fill({ color: 0xffffff, alpha: 0.75 });
    }
  }

  /** Fire over the targets of notes that were just hit. */
  private drawFlames(time: number): void {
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
            this.quad(g, c - 0.05, c + 0.05, from, to).fill({ color: state === 'missed' ? 0x555566 : color, alpha: active ? 0.95 : 0.6 });
            if (active) this.quad(g, c - 0.015, c + 0.015, from, to).fill(0xffffff);
          }
        }

        if (state === 'hit' || head < NEAR) continue;
        const radius = l.halfWidth * 0.16 * scaleAt(head);
        const draw = state === 'pending' && isStar?.(i) ? this.drawStar : this.drawGem;
        draw.call(this, g, xAt(l, c, head), yAt(l, head), radius, state === 'missed' ? 0x555566 : color);
      }
    }
  }
}
