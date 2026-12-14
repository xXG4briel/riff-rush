import { CanvasTexture, RepeatWrapping, SRGBColorSpace, type Texture } from 'three';
import { noise } from '../types';

/** Draws on a fresh canvas and wraps it as a texture. Everything on stage is painted in code: no image files. */
function paint(width: number, height: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void, color = true): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!, width, height);
  const texture = new CanvasTexture(canvas);
  if (color) texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Sunburst finish for a guitar top: amber in the middle, red, then almost black at the edge. */
export function sunburst(inner: string, middle: string, outer: string): Texture {
  return paint(256, 256, (g, w, h) => {
    const gradient = g.createRadialGradient(w * 0.45, h * 0.5, 0, w * 0.5, h * 0.5, w * 0.55);
    gradient.addColorStop(0, inner);
    gradient.addColorStop(0.45, middle);
    gradient.addColorStop(0.85, outer);
    gradient.addColorStop(1, '#050202');
    g.fillStyle = gradient;
    g.fillRect(0, 0, w, h);
    // Faint wood grain under the lacquer.
    g.globalAlpha = 0.08;
    for (let i = 0; i < 60; i++) {
      g.fillStyle = i % 2 ? '#000' : '#fff';
      g.fillRect(0, noise(i) * h, w, 1 + noise(i + 9) * 2);
    }
  });
}

/** Black stage planks, worn and slightly glossy. */
export function planks(): Texture {
  const texture = paint(512, 512, (g, w, h) => {
    g.fillStyle = '#141110';
    g.fillRect(0, 0, w, h);
    const rows = 8;
    for (let r = 0; r < rows; r++) {
      const y = (r * h) / rows;
      const shade = 14 + Math.floor(noise(r) * 14);
      g.fillStyle = `rgb(${shade},${shade - 2},${shade - 4})`;
      g.fillRect(0, y + 2, w, h / rows - 4);
      // Board ends staggered from row to row.
      g.fillStyle = '#050404';
      g.fillRect(noise(r + 40) * w, y, 3, h / rows);
      // Scuffs and gaffer-tape marks.
      for (let s = 0; s < 6; s++) {
        g.fillStyle = `rgba(255,255,255,${0.02 + noise(r * 10 + s) * 0.04})`;
        g.fillRect(noise(r * 7 + s) * w, y + noise(s + r) * (h / rows), 20 + noise(s * 3 + r) * 80, 2);
      }
    }
    g.fillStyle = '#000';
    for (let r = 0; r <= rows; r++) g.fillRect(0, (r * h) / rows - 1, w, 3);
  });
  texture.wrapS = texture.wrapT = RepeatWrapping;
  return texture;
}

/** Speaker cloth: a dark weave with a lighter piping round the edge. */
export function grille(): Texture {
  return paint(256, 256, (g, w, h) => {
    g.fillStyle = '#1a1817';
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 3) {
      g.fillStyle = y % 6 ? '#22201e' : '#121110';
      g.fillRect(0, y, w, 1);
    }
    for (let x = 0; x < w; x += 3) {
      g.fillStyle = 'rgba(0,0,0,0.35)';
      g.fillRect(x, 0, 1, h);
    }
    g.strokeStyle = '#cfc6b0';
    g.lineWidth = 6;
    g.strokeRect(10, 10, w - 20, h - 20);
  });
}

/** Front of an amplifier head: black tolex, a gold panel and a row of knobs. */
export function ampPanel(): Texture {
  return paint(512, 128, (g, w, h) => {
    g.fillStyle = '#0d0c0c';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#b8954a';
    g.fillRect(24, 56, w - 48, 52);
    for (let i = 0; i < 10; i++) {
      g.fillStyle = '#111';
      g.beginPath();
      g.arc(70 + i * 40, 82, 13, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#e8e2d0';
    g.font = '700 34px Oswald, sans-serif';
    g.fillText('RR', 30, 42);
  });
}

/** Velvet curtain: vertical folds with soft highlights. */
export function curtain(): Texture {
  const texture = paint(512, 256, (g, w, h) => {
    const gradient = g.createLinearGradient(0, 0, w, 0);
    const folds = 16;
    for (let i = 0; i <= folds; i++) {
      const lit = 0.5 + 0.5 * Math.sin((i / folds) * Math.PI * 2 * 4);
      const c = Math.floor(10 + lit * 26);
      gradient.addColorStop(i / folds, `rgb(${c + 6},${Math.floor(c * 0.35)},${Math.floor(c * 0.4)})`);
    }
    g.fillStyle = gradient;
    g.fillRect(0, 0, w, h);
  });
  texture.wrapS = RepeatWrapping;
  return texture;
}

/** The band's banner over the drums: the game's name in heavy letters on black cloth. */
export function banner(): Texture {
  return paint(1024, 320, (g, w, h) => {
    g.fillStyle = '#060506';
    g.fillRect(0, 0, w, h);
    g.font = '700 200px Oswald, Impact, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // Brushed metal letters with a dark outline.
    const metal = g.createLinearGradient(0, h * 0.2, 0, h * 0.8);
    metal.addColorStop(0, '#fbfbf6');
    metal.addColorStop(0.48, '#9c9a94');
    metal.addColorStop(0.52, '#4a4844');
    metal.addColorStop(1, '#d9d6cc');
    g.lineWidth = 14;
    g.strokeStyle = '#000';
    g.strokeText('RIFF RUSH', w / 2, h / 2 + 8);
    g.fillStyle = metal;
    g.fillText('RIFF RUSH', w / 2, h / 2 + 8);
    g.strokeStyle = '#8c1010';
    g.lineWidth = 6;
    g.strokeRect(14, 14, w - 28, h - 28);
  });
}

/** Front head of the kick drum. */
export function kickHead(): Texture {
  return paint(256, 256, (g, w, h) => {
    g.fillStyle = '#e9e4d8';
    g.beginPath();
    g.arc(w / 2, h / 2, w / 2, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#7a0f12';
    g.beginPath();
    g.arc(w / 2, h / 2, w * 0.36, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.font = '700 52px Oswald, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('RIFF', w / 2, h / 2 - 22);
    g.fillText('RUSH', w / 2, h / 2 + 28);
  });
}

/** A soft round puff, for smoke and glows. */
export function puff(): Texture {
  return paint(128, 128, (g, w, h) => {
    const gradient = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.4, 'rgba(255,255,255,0.45)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gradient;
    g.fillRect(0, 0, w, h);
    // Lumps, so the smoke is not a perfect ball.
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 18; i++) {
      g.fillStyle = `rgba(0,0,0,${0.15 + noise(i) * 0.2})`;
      g.beginPath();
      g.arc(noise(i + 3) * w, noise(i + 7) * h, 8 + noise(i + 11) * 20, 0, Math.PI * 2);
      g.fill();
    }
  });
}

/** Lattice of a truss segment, see-through between the tubes. */
export function truss(): Texture {
  const texture = paint(256, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.strokeStyle = '#d4d6da';
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(0, 4);
    g.lineTo(w, 4);
    g.moveTo(0, h - 4);
    g.lineTo(w, h - 4);
    for (let x = 0; x < w; x += 64) {
      g.moveTo(x, 4);
      g.lineTo(x + 32, h - 4);
      g.lineTo(x + 64, 4);
    }
    g.stroke();
  });
  texture.wrapS = RepeatWrapping;
  return texture;
}
