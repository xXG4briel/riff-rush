import { Container, Sprite, Texture } from 'pixi.js';

export const FIRE_SECONDS = 0.6;
/** Tongues of flame, in three layers: big and red behind, small and yellow-white in front. */
const LAYERS = [
  { count: 10, height: 3.6, width: 1.25, life: 0.62, spread: 1.9, from: 0xff7a10, to: 0xb81404, alpha: 0.62 },
  { count: 12, height: 2.7, width: 0.95, life: 0.55, spread: 1.4, from: 0xffb020, to: 0xff4e08, alpha: 0.7 },
  { count: 10, height: 1.7, width: 0.7, life: 0.45, spread: 0.9, from: 0xfff4b0, to: 0xffc01c, alpha: 0.8 },
] as const;
const ICE_LAYERS = [
  { from: 0x18a8ff, to: 0x0a3fc0 },
  { from: 0x40e0ff, to: 0x1088f0 },
  { from: 0xf0ffff, to: 0x70f4ff },
] as const;
/** Fire is this fraction of its original height. */
const HEIGHT = 0.4;
/** Glow on the neck, flash of the impact and the bed of embers. */
const GLOWS = 3;
const TONGUE_VARIANTS = 4;

/** Stable pseudo-random value in [0, 1), so a frame depends only on the clock. */
function noise(seed: number): number {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
}

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return [element, element.getContext('2d')!];
}

/** Soft round dot; added on top of each other, many of them read as volumetric fire. */
function dotTexture(): Texture {
  const size = 64;
  const [element, ctx] = canvas(size, size);
  const gradient = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.35, 'rgba(255,255,255,0.65)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return Texture.from(element);
}

/** A tongue of flame with a ragged edge, bright at the base and thin at the tip. Every variant is cut differently. */
function tongueTexture(variant: number): Texture {
  const w = 64;
  const h = 128;
  const [element, ctx] = canvas(w, h);
  // Notches on each side, from the base to the tip; the right edge is not a mirror of the left.
  const edge = (side: -1 | 1) =>
    Array.from({ length: 6 }, (_, i) => {
      const along = (i + 1) / 7;
      const bulge = Math.sin(Math.PI * Math.pow(along, 0.8));
      const cut = noise(variant * 31 + i * 7 + (side + 1) * 3);
      const half = 24 * bulge * (0.45 + cut * 0.7);
      return { x: w / 2 + side * half, y: h - 6 - along * (h - 14) };
    });
  const left = edge(-1);
  const right = edge(1).reverse();
  ctx.shadowColor = 'white';
  ctx.shadowBlur = 5;
  const fill = ctx.createLinearGradient(0, 0, 0, h);
  fill.addColorStop(0, 'rgba(255,255,255,0.15)');
  fill.addColorStop(0.45, 'rgba(255,255,255,0.8)');
  fill.addColorStop(1, 'rgba(255,255,255,1)');
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 20, h - 6);
  for (const p of left) ctx.lineTo(p.x, p.y);
  ctx.lineTo(w / 2 + (variant - 1.5) * 3, 5);
  for (const p of right) ctx.lineTo(p.x, p.y);
  ctx.lineTo(w / 2 + 20, h - 6);
  ctx.closePath();
  ctx.fill();
  return Texture.from(element);
}

function mix(a: number, b: number, amount: number): number {
  const channel = (shift: number) => {
    const from = (a >> shift) & 255;
    return Math.round(from + (((b >> shift) & 255) - from) * amount) << shift;
  };
  return channel(16) | channel(8) | channel(0);
}

/** One burst of fire per lane, drawn from its age alone. */
export class Fire {
  readonly view = new Container();
  private readonly lanes: Sprite[][];

  constructor(laneCount: number) {
    const dot = dotTexture();
    const tongues = Array.from({ length: TONGUE_VARIANTS }, (_, i) => tongueTexture(i));
    const tongueCount = LAYERS.reduce((sum, layer) => sum + layer.count, 0);
    this.lanes = Array.from({ length: laneCount }, () => {
      const sprites: Sprite[] = [];
      const add = (texture: Texture, anchorY: number) => {
        const sprite = new Sprite({ texture, anchor: { x: 0.5, y: anchorY }, visible: false });
        sprite.blendMode = 'add';
        this.view.addChild(sprite);
        sprites.push(sprite);
      };
      for (let i = 0; i < GLOWS; i++) add(dot, 0.5);
      for (let i = 0; i < tongueCount; i++) add(tongues[i % TONGUE_VARIANTS]!, 1);
            return sprites;
    });
  }

  hide(): void {
    for (const sprites of this.lanes) for (const sprite of sprites) sprite.visible = false;
  }

  /** `age` is the time since the hit in seconds; `r` is the target radius in pixels. `ice` burns blue. */
  draw(lane: number, age: number, x: number, y: number, r: number, color: number, ice = false): void {
    const sprites = this.lanes[lane]!;
    const burning = age >= 0 && age < FIRE_SECONDS;
    let next = 0;
    const put = (px: number, py: number, width: number, height: number, tint: number, alpha: number, rotation = 0) => {
      const sprite = sprites[next++]!;
      sprite.visible = burning && alpha > 0 && width > 0 && height > 0;
      if (!sprite.visible) return;
      sprite.position.set(px, py);
      sprite.setSize(width, height);
      sprite.tint = tint;
      sprite.alpha = Math.min(1, alpha);
      sprite.rotation = rotation;
    };
    const progress = age / FIRE_SECONDS;
        const hot = ice ? 0x00e5ff : 0xff8a1a;

    // Glow on the neck (a touch of the note colour), a white flash at the impact and a bed of embers.
    put(x, y, r * 4.8, r * 1.6, ice ? hot : mix(hot, color, 0.25), (1 - progress) * 0.85);
    put(x, y - r * 0.2, r * 3.2, r * 1.2, ice ? 0xd8ffff : 0xfff0c0, 1 - progress * 4);
    put(x, y - r * 0.1, r * 3.4, r * 1.1, ice ? 0x40d8ff : 0xffa020, Math.sin(Math.PI * Math.min(1, progress * 1.4)) * 0.7);

    let seed = lane * 200;
    for (let l = 0; l < LAYERS.length; l++) {
      const layer = LAYERS[l]!;
      const from = ice ? ICE_LAYERS[l]!.from : layer.from;
      const to = ice ? ICE_LAYERS[l]!.to : layer.to;
      for (let i = 0; i < layer.count; i++, seed++) {
        const life = FIRE_SECONDS * layer.life;
        const t = (age - noise(seed) * (FIRE_SECONDS - life)) / life;
        if (t < 0 || t >= 1) {
          put(0, 0, 0, 0, 0, 0);
          continue;
        }
        const offset = (noise(seed + 0.3) - 0.5) * r * layer.spread;
        const grow = 1 - Math.pow(1 - Math.min(1, t * 3), 2);
        const height = r * layer.height * (0.7 + noise(seed + 0.6) * 0.6) * grow * (1 - t * 0.3) * HEIGHT;
        const width = r * layer.width * (0.55 + noise(seed + 0.8) * 0.45) * (1 - t * 0.5);
        // Tongues lean towards the middle and lick sideways, slowly.
        const lean = Math.sin(t * 3.2 + seed) * 0.1 - (offset / r) * 0.08;
        put(
          x + offset * (1 - t * 0.3),
          y + r * 0.05 - t * r * 0.8 * HEIGHT,
          width,
          height,
          mix(from, to, t),
          Math.sin(Math.PI * Math.pow(t, 0.7)) * layer.alpha,
          lean,
        );
      }
    }

  }
}
