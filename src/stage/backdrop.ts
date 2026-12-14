// The band behind the highway: three.js is loaded only when the player wants it, and the
// stage is built once and kept between songs (building it takes a moment and a WebGL context).
import type { StageQuality, StageScene } from './types';

let current: { quality: StageQuality; scene: Promise<StageScene | null> } | null = null;
/** WebGL 3D failed once: the game stays on the record for the rest of the visit. */
let unavailable = false;

/** The element the stage canvas lives in, behind the highway canvas. */
export const backdropHost = (): HTMLElement => document.getElementById('backdrop')!;

/** The stage at this quality, or null when 3D cannot run here. The host stays hidden until `showBackdrop`. */
export function openBackdrop(quality: StageQuality): Promise<StageScene | null> {
  if (unavailable) return Promise.resolve(null);
  if (current && current.quality !== quality) {
    const old = current.scene;
    void old.then((scene) => scene?.dispose());
    current = null;
  }
  if (!current) {
    const host = backdropHost();
    const scene = import('./three/stage').then(
      ({ ThreeStage }) => new ThreeStage(host, quality) as StageScene,
    ).catch((error: unknown) => {
      console.warn('Stage backdrop unavailable, using the record instead:', error);
      unavailable = true;
      current = null;
      return null;
    });
    current = { quality, scene };
  }
  return current.scene;
}

export function showBackdrop(visible: boolean): void {
  backdropHost().hidden = !visible;
}
