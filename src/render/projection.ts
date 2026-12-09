export const DEPTH = 3;

export interface Layout {
  width: number;
  height: number;
  centerX: number;
  strikeY: number;
  horizonY: number;
  /** Half the highway width at the strike line. */
  halfWidth: number;
}

/** `split`: the highway shares the screen with the opponent's. */
export function layoutFor(width: number, height: number, split = false): Layout {
  return {
    width,
    height,
    centerX: width / 2,
    strikeY: height * 0.84,
    horizonY: height * 0.18,
    halfWidth: split ? Math.min(width * 0.17, height * 0.42) : Math.min(width * 0.42, height * 0.42),
  };
}

/** Perspective scale for depth `z`: 0 = strike line, 1 = far end of the highway. */
export function scaleAt(z: number): number {
  return 1 / (1 + z * DEPTH);
}

export function yAt(layout: Layout, z: number): number {
  return layout.horizonY + (layout.strikeY - layout.horizonY) * scaleAt(z);
}

/** `across` runs from -1 (left edge) to 1 (right edge). */
export function xAt(layout: Layout, across: number, z: number): number {
  return layout.centerX + across * layout.halfWidth * scaleAt(z);
}

export function laneCenter(lane: number): number {
  return -0.8 + lane * 0.4;
}
