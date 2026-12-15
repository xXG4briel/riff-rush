import { tr } from '../i18n';
import { DEPTH, scaleAt, xAt, yAt, type Layout } from '../render/projection';

export const LAMP_COUNT = 4;
/** The rail lights one bulb at a time from the first hit to 2x (10 hits). */
const HITS_TO_2X = 10;
/** Then the row lights up, last bulb first, one per 5 hits, until all bulbs are on at 4x (30 hits). */
const HITS_TO_4X = 30;
const HITS_PER_ROW_LAMP = 5;
/** Past 4x a light purple brightens bulb after bulb, in the same order, one per 2.5 hits. */
const HITS_PER_VIOLET_LAMP = 2.5;
/** The charge stops growing once every bulb is purple, so a mistake is always seen on the bulbs. */
const MAX_CHARGE = HITS_TO_4X + 2 * LAMP_COUNT * HITS_PER_VIOLET_LAMP;
/** Width of a bulb lying on the rail at full size, in px (see .lamps.rail .lamp). */
const RAIL_BULB_THICKNESS = 40;
/** Pause between two bulbs going out, left to right. */
const OFF_STEP_MS = 70;

/** Hits a mistake takes off the bulbs. The multiplier still starts over, but the lamps only step back. */
const MISTAKE_LOSS = 5;

/** What the bulbs show: it grows with every hit and a mistake only takes a few hits off, not all of them. */
export class LampCharge {
  value = 0;

  hit(): void {
    this.value = Math.min(MAX_CHARGE, this.value + 1);
  }

  mistake(): void {
    this.value = Math.max(0, this.value - MISTAKE_LOSS);
  }
}

/** What each bulb shows for `hits` of charge: how many yellow ones are on, and how purple each one is (0 to 1). */
export interface LampLevels {
  rail: number;
  row: number;
  railViolet: number[];
  rowViolet: number[];
}

export function lampsLit(hits: number): LampLevels {
  const clampCount = (n: number) => Math.min(LAMP_COUNT, Math.max(0, Math.floor(n)));
  const violet = (slot: number) => Math.min(1, Math.max(0, (hits - HITS_TO_4X) / HITS_PER_VIOLET_LAMP - slot));
  return {
    rail: clampCount((hits * LAMP_COUNT) / HITS_TO_2X),
    row: clampCount((hits - HITS_TO_2X) / HITS_PER_ROW_LAMP),
    // Purple takes the rail first, nearest bulb first, then the row, last bulb first.
    railViolet: Array.from({ length: LAMP_COUNT }, (_, i) => violet(i)),
    rowViolet: Array.from({ length: LAMP_COUNT }, (_, i) => violet(LAMP_COUNT + (LAMP_COUNT - 1 - i))),
  };
}

/** Bulbs on for `count` lit: the rail fills from the nearest bulb, the row from its last bulb to its first. */
export function levelsFor(layout: 'row' | 'rail', count: number): number[] {
  return Array.from({ length: LAMP_COUNT }, (_, i) => ((layout === 'row' ? i >= LAMP_COUNT - count : i < count) ? 1 : 0));
}

/**
 * While Star Power is on the bulbs are its energy gauge (`energy` is the share left of what it started with): all eight when full, going out as it drains,
 * in the opposite order they lit up (the row first, left to right, then the rail from the far bulb to the nearest).
 */
export function starLevels(energy: number): { rail: number[]; row: number[] } {
  const units = Math.min(1, Math.max(0, energy)) * 2 * LAMP_COUNT;
  const slot = (k: number) => Math.min(1, Math.max(0, units - k));
  return {
    rail: Array.from({ length: LAMP_COUNT }, (_, i) => slot(i)),
    row: Array.from({ length: LAMP_COUNT }, (_, i) => slot(LAMP_COUNT + (LAMP_COUNT - 1 - i))),
  };
}

/** A bulb with a glass globe, a filament and a screw base. Its glow follows the CSS variable --level. */
const BULB = `
<svg viewBox="0 0 24 40" aria-hidden="true">
  <path class="glass" d="M12 1.5C6 1.5 1.8 6 1.8 12c0 4 2 6.6 4 8.7 1 1.1 1.6 2.2 1.6 3.6V27h9.2v-2.7c0-1.4.6-2.5 1.6-3.6 2-2.1 4-4.7 4-8.7C22.2 6 18 1.5 12 1.5z"/>
  <path class="filament" d="M9.6 26V15.5m4.8 10.5V15.5M9.6 15.5c0-3.2 4.8-3.2 4.8 0"/>
  <path class="shine" d="M5.4 9.5c.5-3 2.7-5 5.3-5.4" />
  <rect class="base" x="7.2" y="27" width="9.6" height="3.2" rx="0.8"/>
  <rect class="base" x="7.6" y="30.4" width="8.8" height="3" rx="0.8"/>
  <rect class="base" x="8" y="33.6" width="8" height="3" rx="0.8"/>
  <path class="tip" d="M9.4 36.6h5.2L13 39.2h-2z"/>
</svg>`;

/** `rail` bolts the bulbs to the right rail of the neck, lying on their side; `row` lines them up above the rock meter. */
export function lamps(layout: 'row' | 'rail'): {
  element: HTMLElement;
  /** `levels` is how bright each bulb is (0 to 1) and `violet` how purple; `active` is Star Power. Outside Star Power, bulbs going out do so one after another, left to right. */
  set(levels: number[], violet: number[], active: boolean): void;
  /** Rail only: puts each bulb on the rail, following the perspective of the neck. */
  place(layout: Layout): void;
} {
  const element = document.createElement('div');
  element.className = `lamps ${layout}`;
  element.setAttribute('role', 'img');
  const bulbs = Array.from({ length: LAMP_COUNT }, () => {
    const bulb = document.createElement('span');
    bulb.className = 'lamp';
    bulb.innerHTML = BULB;
    element.append(bulb);
    return bulb;
  });

  let shown = '';
  return {
    element,
    place(neck) {
      if (layout !== 'rail') return;
      // Each bulb is 42px thick at full size. Stepping the perspective scale by that thickness
      // (distance on screen = k of the way to the horizon) puts the bulbs side by side, touching.
      const k = RAIL_BULB_THICKNESS / 2 / (neck.strikeY - neck.horizonY);
      let scale = scaleAt(0.02);
      bulbs.forEach((bulb) => {
        const z = (1 / scale - 1) / DEPTH;
        bulb.style.left = `${xAt(neck, 1.05, z)}px`;
        bulb.style.top = `${yAt(neck, z)}px`;
        bulb.style.setProperty('--s', scale.toFixed(3));
        scale *= (1 - k) / (1 + k);
      });
    },
    set(levels, violet, active) {
      const key = `${levels.map((v) => v.toFixed(2)).join(',')}|${violet.map((v) => v.toFixed(2)).join(',')}|${active}`;
      if (key === shown) return;
      shown = key;
      // Left to right: the row over the meter first, then the rail.
      const base = layout === 'row' ? 0 : LAMP_COUNT;
      bulbs.forEach((bulb, i) => {
        const level = levels[i] ?? 0;
        const was = Number(bulb.dataset.level ?? 0);
        bulb.dataset.level = String(level);
        bulb.style.setProperty('--level', level.toFixed(2));
        bulb.style.setProperty('--violet', (violet[i] ?? 0).toFixed(2));
        // The staggered goodbye is for a broken streak; Star Power drains by itself.
        bulb.style.setProperty('--delay', !active && was > 0 && level === 0 ? `${(base + i) * OFF_STEP_MS}ms` : '0ms');
      });
      element.classList.toggle('active', active);
      element.setAttribute('aria-label', tr(`Lamps: ${levels.filter((v) => v > 0.5).length} of ${LAMP_COUNT} lit`, `Lâmpadas: ${levels.filter((v) => v > 0.5).length} de ${LAMP_COUNT} acesas`));
    },
  };
}
