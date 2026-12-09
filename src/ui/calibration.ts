import { audioContext, blip, outputLatency, setVolume, unlockAudio } from '../audio/engine';
import { averageOffsetMs, MIN_TAPS, tapError } from '../game/calibration';
import { button, h } from './dom';
import type { AppContext, Screen } from './screen';

const INTERVAL = 0.6; // 100 BPM
const LOOKAHEAD = 0.2;

export function calibrationScreen(app: AppContext): Screen {
  let firstBeat: number | null = null;
  let nextBeat = 0;
  let errors: number[] = [];
  let result: number | null = null;
  let disposed = false;
  const scheduled = new Set<OscillatorNode>();

  const light = h('div', { className: 'metronome' });
  const status = h('p', { role: 'status', textContent: 'Press Start, then tap along with every click.' });
  const current = h('p', { className: 'hint', textContent: `Current offset: ${app.settings.offsetMs} ms` });

  const apply = button('Use this offset', () => {
    if (result === null) return;
    app.settings.offsetMs = result;
    app.save();
    current.textContent = `Current offset: ${result} ms (saved)`;
  });
  apply.disabled = true;

  const start = button('Start', () => {
    void unlockAudio().then(() => {
      if (disposed) return;
      setVolume(app.settings.volume);
      errors = [];
      result = null;
      apply.disabled = true;
      firstBeat = audioContext().currentTime + 0.5;
      nextBeat = 0;
      status.textContent = 'Tap on each click…';
      start.textContent = 'Restart';
      start.blur();
      app.input.capture = true;
    });
  });

  const tap = () => {
    if (firstBeat === null) return;
    const now = audioContext().currentTime - outputLatency();
    if (now < firstBeat) return;
    errors.push(tapError(now, firstBeat, INTERVAL));
    result = averageOffsetMs(errors);
    apply.disabled = result === null;
    status.textContent =
      result === null ? `Taps: ${errors.length} / ${MIN_TAPS}` : `Measured offset: ${result} ms (${errors.length} taps)`;
  };

  const onSpace = (event: KeyboardEvent) => {
    if (event.code !== 'Space' || firstBeat === null) return;
    event.preventDefault();
    if (!event.repeat) tap();
  };
  window.addEventListener('keydown', onSpace);

  const tapButton = button('Tap', () => {});
  tapButton.onpointerdown = tap;

  return {
    element: h(
      'section',
      { className: 'screen panel center' },
      h('h2', { textContent: 'Calibration' }),
      h('p', { textContent: 'Tap with Space, a fret, strum or your controller. Follow what you HEAR.' }),
      light,
      status,
      h('div', { className: 'buttons' }, start, tapButton, apply),
      current,
      button('Back', () => app.go.menu()),
    ),
    frame() {
      if (firstBeat === null) return;
      const now = audioContext().currentTime;
      // Beats missed while the tab was hidden are skipped, not played all at once.
      nextBeat = Math.max(nextBeat, Math.ceil((now - firstBeat) / INTERVAL));
      while (firstBeat + nextBeat * INTERVAL < now + LOOKAHEAD) {
        const osc = blip(firstBeat + nextBeat * INTERVAL, nextBeat % 4 === 0 ? 1320 : 880);
        scheduled.add(osc);
        osc.onended = () => scheduled.delete(osc);
        nextBeat++;
      }
      const heard = now - outputLatency();
      const sinceBeat = (((heard - firstBeat) % INTERVAL) + INTERVAL) % INTERVAL;
      light.classList.toggle('on', heard >= firstBeat && sinceBeat < 0.1);
    },
    action({ action, down }) {
      if (down && action !== 'pause') tap();
    },
    back: () => app.go.menu(),
    dispose() {
      disposed = true;
      window.removeEventListener('keydown', onSpace);
      for (const osc of scheduled) osc.stop();
    },
  };
}
