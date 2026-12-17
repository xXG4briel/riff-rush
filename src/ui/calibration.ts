import { audioContext, blip, heardTime, setVolume, unlockAudio } from '../audio/engine';
import { averageOffsetMs, MIN_TAPS, tapError } from '../game/calibration';
import { button, h } from './dom';
import type { AppContext, Screen } from './screen';
import { tr } from '../i18n';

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
  const status = h('p', { role: 'status', textContent: tr('Press Start, then tap along with every click.', 'Aperte Começar e toque junto com cada clique.') });
  const current = h('p', { className: 'hint', textContent: `${tr('Current offset', 'Atraso atual')}: ${app.settings.offsetMs} ms` });

  const apply = button(tr('Use this offset', 'Usar este atraso'), () => {
    if (result === null) return;
    app.settings.offsetMs = result;
    app.save();
    current.textContent = `${tr('Current offset', 'Atraso atual')}: ${result} ms (${tr('saved', 'salvo')})`;
  });
  apply.disabled = true;

  const start = button(tr('Start', 'Começar'), () => {
    void unlockAudio().then(() => {
      if (disposed) return;
      setVolume(app.settings.volume);
      errors = [];
      result = null;
      apply.disabled = true;
      firstBeat = audioContext().currentTime + 0.5;
      nextBeat = 0;
      status.textContent = tr('Tap on each click…', 'Toque em cada clique…');
      start.textContent = tr('Restart', 'Recomeçar');
      start.blur();
      app.input.capture = true;
    });
  });

  const tap = () => {
    if (firstBeat === null) return;
    const now = heardTime();
    if (now < firstBeat) return;
    errors.push(tapError(now, firstBeat, INTERVAL));
    result = averageOffsetMs(errors);
    apply.disabled = result === null;
    status.textContent =
      result === null
        ? `${tr('Taps', 'Toques')}: ${errors.length} / ${MIN_TAPS}`
        : `${tr('Measured offset', 'Atraso medido')}: ${result} ms (${errors.length} ${tr('taps', 'toques')})`;
  };

  const onSpace = (event: KeyboardEvent) => {
    if (event.code !== 'Space' || firstBeat === null) return;
    event.preventDefault();
    if (!event.repeat) tap();
  };
  window.addEventListener('keydown', onSpace);

  const tapButton = button(tr('Tap', 'Toque'), () => {});
  tapButton.onpointerdown = tap;

  return {
    element: h(
      'section',
      { className: 'screen panel center' },
      h('h2', { textContent: tr('Calibration', 'Calibração') }),
      h('p', { textContent: tr('Tap with Space, a fret, strum or your controller. Follow what you HEAR.', 'Toque com Espaço, um traste, a palhetada ou o seu controle. Siga o que você OUVE.') }),
      light,
      status,
      h('div', { className: 'buttons' }, start, tapButton, apply),
      current,
      button(tr('Back', 'Voltar'), () => app.go.settings(), 'back'),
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
      const heard = heardTime();
      const sinceBeat = (((heard - firstBeat) % INTERVAL) + INTERVAL) % INTERVAL;
      light.classList.toggle('on', heard >= firstBeat && sinceBeat < 0.1);
    },
    action({ action, down }) {
      if (down && action !== 'pause') tap();
    },
    back: () => app.go.settings(),
    dispose() {
      disposed = true;
      window.removeEventListener('keydown', onSpace);
      for (const osc of scheduled) osc.stop();
    },
  };
}
