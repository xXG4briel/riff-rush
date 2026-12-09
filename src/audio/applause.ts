import { audioContext, output } from './engine';

const URL = 'sounds/applause.mp3';
/** The whole recording is 25 seconds; the crowd cheers for this long and then fades out. */
const SECONDS = 8;
const FADE = 2;

let loading: Promise<AudioBuffer | null> | null = null;

/** Call ahead of time so the cheer is not late. A missing file only means no applause. */
export function loadApplause(): Promise<AudioBuffer | null> {
  return (loading ??= fetch(URL)
    .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(new Error(response.statusText))))
    .then((data) => audioContext().decodeAudioData(data))
    .catch(() => null));
}

/** The crowd cheers when the player finishes a song or wins a duel. */
export function applause(): void {
  void loadApplause().then((buffer) => {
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
    source.start(now, 0, SECONDS);
  });
}
