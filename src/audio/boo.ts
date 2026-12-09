import { audioContext, output } from './engine';

const URL = 'sounds/boo.mp3';
/** The recording starts with silence. */
const SKIP = 0.7;
const SECONDS = 4;
const FADE = 1;

let loading: Promise<AudioBuffer | null> | null = null;

/** Call ahead of time so the first boo is not late. A missing file only means no boo. */
export function loadBoo(): Promise<AudioBuffer | null> {
  return (loading ??= fetch(URL)
    .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(response.statusText))))
    .then((data) => audioContext().decodeAudioData(data))
    .catch(() => null));
}

export function boo(): void {
  void loadBoo().then((buffer) => {
    if (!buffer) return;
    const ctx = audioContext();
    const now = ctx.currentTime;
    const source = ctx.createBufferSource();
    const gain = ctx.createGain();
    source.buffer = buffer;
    gain.gain.setValueAtTime(1, now);
    gain.gain.setValueAtTime(1, now + SECONDS - FADE);
    gain.gain.linearRampToValueAtTime(0, now + SECONDS);
    source.connect(gain).connect(output());
    source.onended = () => gain.disconnect();
    source.start(now, SKIP, SECONDS);
  });
}
