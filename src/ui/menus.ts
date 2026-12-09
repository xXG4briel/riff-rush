import { unlockAudio, setVolume } from '../audio/engine';
import { DIFFICULTIES } from '../chart/types';
import { filesFromInput, loadSongs, type SongFile } from '../songs/library';
import { button, h } from './dom';
import { isTouchDevice } from './touchpad';
import type { AppContext, Screen } from './screen';

export function menuScreen(app: AppContext): Screen {
  return {
    element: h(
      'section',
      { className: 'screen menu' },
      h('img', { className: 'guitar', src: `${import.meta.env.BASE_URL}guitar.svg`, alt: '', width: 72, height: 72 }),
      h('h1', { className: 'logo', textContent: 'RIFF RUSH' }),
      h('p', { className: 'tagline', textContent: 'a five-fret rhythm game' }),
      button('Play', () => app.go.songSelect()),
      button('Duel 1x1', () => app.go.duelSetup()),
      button('Settings', () => app.go.settings()),
      button('Calibration', () => app.go.calibration()),
      button('Controller', () => app.go.controller()),
      ...(isTouchDevice() && document.fullscreenEnabled ? [button('Fullscreen', () => void goLandscape())] : []),
      h('p', { className: 'hint', textContent: 'Frets A S D F G · Strum Enter / ↑ ↓ · Pause Esc' }),
      h(
        'p',
        { className: 'hint' },
        h('a', { href: 'https://github.com/xXG4briel/riff-rush', target: '_blank', rel: 'noopener noreferrer', textContent: 'Open source (MIT) · github.com/xXG4briel/riff-rush' }),
      ),
    ),
  };
}

/** Fullscreen hides the browser bars; on Android it also lets us lock the screen on its side. */
async function goLandscape(): Promise<void> {
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape');
  } catch {
    // Not supported (iOS Safari): rotating the phone by hand still works.
  }
}

/** While songs are being read, the song list shows this progress bar. */
let uploading = false;
let reportUpload: ((fraction: number) => void) | null = null;

export async function addSongs(app: AppContext, files: Promise<SongFile[]> | SongFile[]): Promise<void> {
  try {
    uploading = true;
    app.go.songSelect();
    const { songs, errors } = await loadSongs(await files, (fraction) => reportUpload?.(fraction));
    uploading = false;
    for (const song of songs) {
      const existing = app.songs.findIndex((s) => s.id === song.id);
      if (existing >= 0) app.songs[existing] = song;
      else app.songs.push(song);
    }
    const added = songs.length > 0 ? [`Loaded ${songs.length} song(s).`] : [];
    app.go.songSelect([...added, ...errors].join(' '));
  } catch (error) {
    uploading = false;
    app.go.songSelect(`Could not read those files: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function songSelectScreen(app: AppContext, message = ''): Screen {
  const loadFill = h('div');
  const loadText = h('span', { textContent: 'Reading your music… 0%' });
  const loading = h('div', { className: 'loading', hidden: !uploading }, loadText, h('div', { className: 'load-bar' }, loadFill));
  const report = (fraction: number) => {
    const percent = Math.round(fraction * 100);
    loadFill.style.width = `${percent}%`;
    loadText.textContent = `Reading your music… ${percent}%`;
  };
  reportUpload = report;

  const picker = h('input', { type: 'file', multiple: true, hidden: true });
  picker.setAttribute('webkitdirectory', '');
  picker.onchange = () => {
    if (picker.files?.length) void addSongs(app, filesFromInput(picker.files));
  };

  const audioPicker = h('input', { type: 'file', multiple: true, hidden: true, accept: 'audio/*' });
  audioPicker.onchange = () => {
    if (audioPicker.files?.length) void addSongs(app, filesFromInput(audioPicker.files));
  };

  const rows = app.songs.map((song) =>
    h(
      'li',
      {},
      h('div', { className: 'song-name' }, h('strong', { textContent: song.name }), h('span', { textContent: song.artist })),
      h(
        'div',
        { className: 'difficulties' },
        ...[...DIFFICULTIES].reverse().map((difficulty) => {
          const notes = song.chart.tracks[difficulty];
          const start = () => {
            // Inside the click: browsers only allow audio to start from a user gesture.
            void unlockAudio().then(() => {
              setVolume(app.settings.volume);
              app.go.game(song, difficulty);
            });
          };
          const element = button(difficulty, start);
          element.disabled = !notes;
          return element;
        }),
      ),
    ),
  );

  return {
    element: h(
      'section',
      { className: 'screen panel' },
      h('h2', { textContent: 'Select a song' }),
      h('ul', { className: 'songs' }, ...rows),
      h(
        'div',
        { className: 'drop' },
        h('p', { textContent: 'Drag an MP3 or a song folder anywhere on this page, or' }),
        h('div', { className: 'buttons' }, button('Choose MP3', () => audioPicker.click()), button('Choose folder', () => picker.click())),
        h('p', { className: 'hint', textContent: 'An MP3/OGG alone gets an automatic chart. Folders: song.ogg / song.mp3 + notes.chart. Files stay on your computer.' }),
        picker,
        audioPicker,
      ),
      loading,
      h('p', { className: 'message', textContent: message, role: 'status' }),
      button('Back', () => app.go.menu()),
    ),
    back: () => app.go.menu(),
    dispose: () => {
      // The next song list is built before this one is disposed, so only clear our own.
      if (reportUpload === report) reportUpload = null;
    },
  };
}

export function settingsScreen(app: AppContext): Screen {
  const { settings } = app;

  const noStrum = h('input', { type: 'checkbox', checked: settings.noStrum });
  noStrum.onchange = () => {
    settings.noStrum = noStrum.checked;
    app.save();
  };

  const slider = (label: string, min: number, max: number, step: number, value: number, format: (v: number) => string, apply: (v: number) => void) => {
    const output = h('output', { textContent: format(value) });
    const input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(value) });
    input.oninput = () => {
      apply(input.valueAsNumber);
      output.textContent = format(input.valueAsNumber);
      app.save();
    };
    return h('label', { className: 'row' }, h('span', { textContent: label }), input, output);
  };

  return {
    element: h(
      'section',
      { className: 'screen panel' },
      h('h2', { textContent: 'Settings' }),
      h('label', { className: 'row' }, h('span', { textContent: 'No-strum mode (beginner)' }), noStrum),
      // Shown as a speed: moving right makes notes travel faster.
      slider('Note speed', 1, 10, 1, Math.round((2.4 - settings.travelTime) / 0.18), String, (v) => (settings.travelTime = 2.4 - v * 0.18)),
      slider('Audio offset', -300, 500, 1, settings.offsetMs, (v) => `${v} ms`, (v) => (settings.offsetMs = v)),
      slider('Volume', 0, 1, 0.05, settings.volume, (v) => `${Math.round(v * 100)}%`, (v) => (settings.volume = v)),
      button('Back', () => app.go.menu()),
    ),
    back: () => app.go.menu(),
  };
}
