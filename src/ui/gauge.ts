import { tr } from '../i18n';
const SVG = 'http://www.w3.org/2000/svg';
const CENTER = 100;
const RADIUS = 74;
/** Three zones like a classic rock meter: critical, so-so, comfortable. */
const ZONES = [
  { from: 0, to: 1 / 3, dim: '#4a0f1c', lit: '#ff2d55', get name() { return tr('danger', 'perigo'); } },
  { from: 1 / 3, to: 2 / 3, dim: '#4a410e', lit: '#ffe53b', name: 'ok' },
  { from: 2 / 3, to: 1, dim: '#0c4222', lit: '#2cff7a', get name() { return tr('good', 'bom'); } },
] as const;
/** Visual gap between zones, in meter units. */
const GAP = 0.012;
const DANGER_BELOW = 0.2;

function svg(tag: string, attributes: Record<string, string | number>): SVGElement {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

function point(value: number): [number, number] {
  const angle = Math.PI * (1 - value);
  return [CENTER + RADIUS * Math.cos(angle), CENTER - RADIUS * Math.sin(angle)];
}

function arc(from: number, to: number): string {
  const [x1, y1] = point(from);
  const [x2, y2] = point(to);
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${RADIUS} ${RADIUS} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

/**
 * Rock meter dial: three zones (red, yellow, green) that light up as the
 * needle enters them, so the state reads at a glance without color alone
 * (position and a pulsing frame also signal danger).
 */
export function gauge(): { element: SVGElement; set(value: number): void } {
  const element = svg('svg', { class: 'gauge', viewBox: '0 0 200 115', role: 'img' });
  element.append(svg('path', { d: 'M 8 100 A 92 92 0 0 1 192 100 Z', class: 'gauge-frame', fill: '#0e0e10', stroke: '#5a5a64', 'stroke-width': 3 }));

  const lamps = ZONES.map((zone) => {
    const path = svg('path', {
      d: arc(zone.from + GAP, zone.to - GAP),
      stroke: zone.dim,
      'stroke-width': 18,
      fill: 'none',
    });
    element.append(path);
    return path;
  });

  const needle = svg('polygon', { points: '96,100 100,24 104,100', fill: '#fff', class: 'gauge-needle' });
  element.append(needle, svg('circle', { cx: CENTER, cy: CENTER, r: 10, fill: '#8a8a94' }));

  let shown = -1;
  let zoneShown = -1;
  return {
    element,
    set(value) {
      const clamped = Math.min(1, Math.max(0, value));
      const percent = Math.round(clamped * 100);
      if (percent === shown) return;
      shown = percent;
      needle.style.transform = `rotate(${percent * 1.8 - 90}deg)`;

      const zone = Math.min(ZONES.length - 1, Math.floor(clamped * ZONES.length));
      if (zone !== zoneShown) {
        zoneShown = zone;
        lamps.forEach((lamp, i) => lamp.setAttribute('stroke', (i === zone ? ZONES[i]?.lit : ZONES[i]?.dim) ?? ''));
      }
      element.classList.toggle('danger', clamped < DANGER_BELOW);
      element.setAttribute('aria-label', `${tr('Rock meter', 'Medidor de rock')} ${percent}%, ${ZONES[zone]?.name}`);
    },
  };
}
