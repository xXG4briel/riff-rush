const SVG = 'http://www.w3.org/2000/svg';
/** Yellow in the middle keeps the blend from turning muddy. */
const STOPS = ['#ff2d55', '#ffe53b', '#2cff7a'];
const GRADIENT_ID = 'rock-meter-gradient';
function svg(tag: string, attributes: Record<string, string | number>): SVGElement {
  const element = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

/** Speedometer-style dial from red (empty) to green (full). */
export function gauge(): { element: SVGElement; set(value: number): void } {
  const element = svg('svg', { class: 'gauge', viewBox: '0 0 200 115', role: 'img' });
  element.append(svg('path', { d: 'M 8 100 A 92 92 0 0 1 192 100 Z', fill: '#0e0e10', stroke: '#5a5a64', 'stroke-width': 3 }));

  const gradient = svg('linearGradient', { id: GRADIENT_ID, gradientUnits: 'userSpaceOnUse', x1: 17, y1: 0, x2: 183, y2: 0 });
  gradient.append(...STOPS.map((color, i) => svg('stop', { offset: i / (STOPS.length - 1), 'stop-color': color })));
  element.append(
    gradient,
    svg('path', { d: 'M 26 100 A 74 74 0 0 1 174 100', stroke: `url(#${GRADIENT_ID})`, 'stroke-width': 18, fill: 'none' }),
  );

  const needle = svg('polygon', { points: '96,100 100,24 104,100', fill: '#fff' });
  element.append(needle, svg('circle', { cx: 100, cy: 100, r: 10, fill: '#8a8a94' }));

  let shown = -1;
  return {
    element,
    set(value) {
      const percent = Math.round(Math.min(1, Math.max(0, value)) * 100);
      if (percent === shown) return;
      shown = percent;
      needle.setAttribute('transform', `rotate(${percent * 1.8 - 90} 100 100)`);
      element.setAttribute('aria-label', `Rock meter ${percent}%`);
    },
  };
}
