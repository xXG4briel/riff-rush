// How notes, star notes, sustains and the fret buttons look, one skin per note style.
// The highway decides where things go; a skin only decides how they are drawn there.
import type { Graphics } from 'pixi.js';
import type { NoteStyle } from './styles';

/** A hit or a held sustain on one fret button. */
export interface PopState {
  /** 0 → 1 over the short animation after a hit; null when it is over. */
  age: number | null;
  /** Seconds since the last hit on this fret. */
  since: number;
  /** A sustain on this fret is being held. */
  held: boolean;
}

export interface NoteSkin {
  /** Fret button on the strike line; `down` while its fret is held. */
  target(g: Graphics, x: number, y: number, r: number, color: number, down: boolean): void;
  gem(g: Graphics, x: number, y: number, r: number, color: number): void;
  /** Notes of a Star Power phrase. */
  star(g: Graphics, x: number, y: number, r: number, color: number): void;
  /** Sustain tail: `bar(half)` is a strip of that half-width along the lane, ready to fill. */
  tail(bar: (half: number) => Graphics, color: number, active: boolean): void;
  /** What a hit, or a held sustain, does to the fret button. */
  pop(g: Graphics, x: number, y: number, r: number, color: number, state: PopState): void;
  /** Flames over a hit note; skins without them make their own effect in `pop`. */
  fire: boolean;
}

/** How far the head of a classic button rises, in button radii: on a hit, and while its sustain is held. */
const POP_LIFT = 0.28;
const HOLD_LIFT = 0.47;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/** Scales the brightness of a colour: below 1 darker, above 1 lighter. */
function shade(color: number, factor: number): number {
  const channel = (shift: number) => {
    const value = (color >> shift) & 0xff;
    const scaled = factor <= 1 ? value * factor : value + (255 - value) * (factor - 1);
    return Math.round(Math.min(255, Math.max(0, scaled))) << shift;
  };
  return channel(16) | channel(8) | channel(0);
}

/** Five-pointed star lying on the neck (flattened to half its height). */
function starPoints(x: number, y: number, radius: number, lift = 0): number[] {
  return Array.from({ length: 10 }, (_, i) => {
    const angle = (i * Math.PI) / 5 - Math.PI / 2;
    const reach = i % 2 === 0 ? radius : radius * 0.52;
    return [x + Math.cos(angle) * reach, y - lift + Math.sin(angle) * reach * 0.5];
  }).flat();
}

/** Half sphere seen from above: curved top over an elliptical bottom edge. */
function dome(g: Graphics, x: number, y: number, rx: number, ry: number, height: number): Graphics {
  return g
    .moveTo(x - rx, y)
    .bezierCurveTo(x - rx, y - height, x + rx, y - height, x + rx, y)
    .bezierCurveTo(x + rx, y + ry * 1.33, x - rx, y + ry * 1.33, x - rx, y)
    .closePath();
}

/** A ring that grows and fades after a hit. */
function hitRing(g: Graphics, x: number, y: number, r: number, color: number, age: number | null): void {
  if (age !== null) g.ellipse(x, y, r * (1.05 + age * 0.35), r * (0.4 + age * 0.14)).stroke({ color, width: r * 0.08, alpha: 1 - age });
}

// ---------------------------------------------------------------------------------------------
// Classic: domed gems on a white base, raised metal buttons, flames on a hit.

const classic: NoteSkin = {
  fire: true,
  target(g, x, y, r, color, down) {
    // Flat oval button: coloured rim, very dark ring and dark centre, which lights up while held.
    const ry = r * 0.36;
    g.ellipse(x, y + r * 0.09, r, ry).fill({ color: 0x000000, alpha: 0.55 });
    g.ellipse(x, y, r, ry).fill(color);
    g.ellipse(x, y - r * 0.02, r * 0.78, ry * 0.76).fill(0x17181d);
    g.ellipse(x, y - r * (down ? 0.02 : 0.05), r * 0.52, ry * 0.5).fill(down ? color : 0x3b3d46);
    if (down) g.ellipse(x, y - r * 0.04, r * 0.26, ry * 0.24).fill({ color: 0xffffff, alpha: 0.75 });
  },
  gem(g, x, y, r, color) {
    // Every vertical measure uses `v`, so the gem can be flattened without narrowing it.
    const v = r * 0.7;
    g.ellipse(x, y + v * 0.14, r * 1.06, v * 0.52).fill({ color: 0x000000, alpha: 0.5 });
    g.ellipse(x, y + v * 0.08, r, v * 0.52).fill(0x9a9da8);
    g.ellipse(x, y, r, v * 0.52).fill(0xf4f5fa);
    dome(g, x, y - v * 0.05, r * 0.82, v * 0.34, v * 0.86).fill(color);
    // Shine on the upper left of the dome.
    g.ellipse(x - r * 0.4, y - v * 0.31, r * 0.2, v * 0.1).fill({ color: 0xffffff, alpha: 0.45 });
    g.ellipse(x, y - v * 0.52, r * 0.5, v * 0.26).fill(0x08080c);
    g.ellipse(x, y - v * 0.54, r * 0.33, v * 0.15).fill(0xf4f5fa);
  },
  star(g, x, y, r, color) {
    g.poly(starPoints(x, y, r * 1.45, -r * 0.1)).fill({ color: 0x000000, alpha: 0.5 });
    g.poly(starPoints(x, y, r * 1.4)).fill(0xf4f5fa);
    g.poly(starPoints(x, y, r * 1.08, r * 0.08)).fill(color);
    g.ellipse(x, y - r * 0.12, r * 0.4, r * 0.17).fill(0x08080c);
    g.ellipse(x, y - r * 0.14, r * 0.26, r * 0.1).fill(0xf4f5fa);
  },
  tail(bar, color, active) {
    bar(0.05).fill({ color, alpha: active ? 0.95 : 0.6 });
    if (active) bar(0.015).fill(0xffffff);
  },
  pop(g, x, y, r, color, { age, since, held }) {
    // The head of the button rises out of its ring, higher while the sustain is held, and shows the note colour.
    // Up fast, down slower.
    const pop = age !== null ? POP_LIFT * Math.sin(Math.PI * Math.sqrt(age)) : 0;
    const hold = held ? HOLD_LIFT * clamp01(since / 0.1) : 0;
    const lift = r * Math.max(pop, hold);
    const head = r * 0.62;
    const ry = head * 0.38;
    hitRing(g, x, y, r, color, age);
    // The shaft under the raised head, then its metal top with a circle of the note colour in the middle.
    g.ellipse(x, y, head, ry).fill(0x17181d);
    g.rect(x - head, y - lift, head * 2, lift).fill(0x3b3d46);
    g.ellipse(x, y - lift, head, ry).fill(0x5d606c);
    g.ellipse(x, y - lift, head * 0.84, ry * 0.84).fill(0x17181d);
    const grow = clamp01(since / 0.06);
    g.ellipse(x, y - lift, head * 0.8 * grow, ry * 0.8 * grow).fill({ color, alpha: 0.35 });
    g.ellipse(x, y - lift, head * 0.56 * grow, ry * 0.56 * grow).fill(color);
    g.ellipse(x, y - lift - ry * 0.12, head * 0.24 * grow, ry * 0.24 * grow).fill({ color: 0xffffff, alpha: 0.75 });
  },
};

// ---------------------------------------------------------------------------------------------
// Minimal: flat, a black border, a coloured border and a black centre.

const minimal: NoteSkin = {
  fire: true,
  target(g, x, y, r, color, down) {
    // The centre lights up while held.
    const ry = r * 0.36;
    g.ellipse(x, y, r, ry).fill(0x000000);
    g.ellipse(x, y, r * 0.86, ry * 0.86).fill(color);
    g.ellipse(x, y, r * 0.62, ry * 0.62).fill(down ? color : 0x000000);
    if (down) g.ellipse(x, y, r * 0.3, ry * 0.3).fill({ color: 0xffffff, alpha: 0.6 });
  },
  gem(g, x, y, r, color) {
    const ry = r * 0.42;
    g.ellipse(x, y, r, ry).fill(0x000000);
    g.ellipse(x, y, r * 0.84, ry * 0.84).fill(color);
    g.ellipse(x, y, r * 0.54, ry * 0.54).fill(0x000000);
  },
  star(g, x, y, r, color) {
    g.poly(starPoints(x, y, r * 1.4)).fill(0x000000);
    g.poly(starPoints(x, y, r * 1.16)).fill(color);
    g.poly(starPoints(x, y, r * 0.72)).fill(0x000000);
  },
  tail(bar, color, active) {
    // A solid coloured bar with a black border, like the notes.
    bar(0.05).fill(0x000000);
    bar(0.03).fill({ color, alpha: active ? 1 : 0.75 });
    if (active) bar(0.012).fill(0xffffff);
  },
  pop(g, x, y, r, color, { age, held }) {
    // No raised head: the black centre fills with the note colour, fading after a hit and steady while held.
    hitRing(g, x, y, r, color, age);
    const glow = held ? 1 : 1 - (age ?? 1);
    const ry = r * 0.36;
    g.ellipse(x, y, r * 0.62, ry * 0.62).fill({ color, alpha: glow });
    g.ellipse(x, y, r * 0.3, ry * 0.3).fill({ color: 0xffffff, alpha: 0.75 * glow });
  },
};

// ---------------------------------------------------------------------------------------------
// Neon: hollow outlines like a neon sign, a white-hot tube inside a coloured glow.

/** Strength of the light on a hit: half its first size and brightness, so it does not cover the notes. */
const NEON_HIT = 0.5;

/** A neon tube along a shape: wide faint glow, coloured body, white core. */
function neonStroke(draw: () => Graphics, r: number, color: number, power = 1): void {
  draw().stroke({ color, width: r * 0.42, alpha: 0.16 * power });
  draw().stroke({ color, width: r * 0.22, alpha: 0.5 * power });
  draw().stroke({ color: shade(color, 1.5), width: r * 0.09, alpha: Math.min(1, 0.95 * power) });
}

const neon: NoteSkin = {
  fire: false,
  target(g, x, y, r, color, down) {
    const ry = r * 0.36;
    // Off: a dim tube. Held: full brightness and a soft fill.
    if (down) g.ellipse(x, y, r * 0.8, ry * 0.8).fill({ color, alpha: 0.25 });
    neonStroke(() => g.ellipse(x, y, r * 0.86, ry * 0.86), r, color, down ? 1.2 : 0.55);
  },
  gem(g, x, y, r, color) {
    const ry = r * 0.42;
    neonStroke(() => g.ellipse(x, y, r * 0.8, ry * 0.8), r, color);
  },
  star(g, x, y, r, color) {
    neonStroke(() => g.poly(starPoints(x, y, r * 1.2)), r * 0.9, color);
  },
  tail(bar, color, active) {
    bar(0.06).fill({ color, alpha: active ? 0.25 : 0.12 });
    bar(0.025).fill({ color, alpha: active ? 0.9 : 0.55 });
    bar(0.008).fill({ color: 0xffffff, alpha: active ? 1 : 0.6 });
  },
  pop(g, x, y, r, color, { age, held }) {
    if (age !== null) {
      // A short beam of light rises up the lane and a glowing ring spreads, both kept subtle.
      const fade = (1 - age) * NEON_HIT;
      const height = r * (2.5 + age * 2) * NEON_HIT;
      g.poly([x - r * 0.45, y, x + r * 0.45, y, x + r * 0.12, y - height, x - r * 0.12, y - height]).fill({ color, alpha: 0.35 * fade });
      g.poly([x - r * 0.15, y, x + r * 0.15, y, x + r * 0.04, y - height, x - r * 0.04, y - height]).fill({ color: 0xffffff, alpha: 0.6 * fade });
      neonStroke(() => g.ellipse(x, y, r * (1 + age * 0.4 * NEON_HIT), r * (0.38 + age * 0.15 * NEON_HIT)), r * 0.8, color, fade);
    }
    if (held) neonStroke(() => g.ellipse(x, y, r * 0.55, r * 0.2), r * 0.8, 0xffffff, 0.8);
  },
};

export const NOTE_SKINS: Record<NoteStyle, NoteSkin> = { classic, minimal, neon };
