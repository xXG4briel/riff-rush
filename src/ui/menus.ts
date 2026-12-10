import { unlockAudio, setVolume } from '../audio/engine';
import { DIFFICULTIES, type Difficulty } from '../chart/types';
import { filesFromInput, loadSongs, type SongFile } from '../songs/library';
import { addToLibrary, forgetSong } from '../songs/store';
import { HighwayPreview } from '../render/preview';
import { NECK_STYLE_NAMES, NECK_STYLES, NOTE_STYLE_NAMES, NOTE_STYLES } from '../render/styles';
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
      h(
        'div',
        { className: 'menu-buttons' },
        button('Play', () => app.go.songSelect()),
        button('Duel 1x1', () => app.go.duelSetup()),
        button('Settings', () => app.go.settings()),
        button('Calibration', () => app.go.calibration()),
        button('Controller', () => app.go.controller()),
        ...(isTouchDevice() && document.fullscreenEnabled ? [button('Fullscreen', () => void goLandscape())] : []),
      ),
      h('p', { className: 'hint keys', textContent: 'Frets A S D F G · Strum Enter / ↑ ↓ · Pause Esc' }),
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
/** The song picked in the list, kept while the player visits other screens. */
let selectedId: string | null = null;

export async function addSongs(app: AppContext, files: Promise<SongFile[]> | SongFile[]): Promise<void> {
  try {
    uploading = true;
    app.go.songSelect();
    const { songs, errors } = await loadSongs(await files, (fraction) => reportUpload?.(fraction));
    uploading = false;
    addToLibrary(app.songs, songs);
    if (songs[0]) selectedId = songs[0].id;
    const added = songs.length > 0 ? [`Loaded ${songs.length} song(s). They stay in this browser for next time.`] : [];
    app.go.songSelect([...added, ...errors].join(' '));
  } catch (error) {
    uploading = false;
    app.go.songSelect(`Could not read those files: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Easiest first, the way the buttons are read top to bottom. */
const LEVELS = [...DIFFICULTIES].reverse();
/** One letter per difficulty in the list; X for Expert, so it does not read as Easy. */
const SHORT: Record<Difficulty, string> = { Easy: 'E', Medium: 'M', Hard: 'H', Expert: 'X' };

/** Library on one side, the picked song and its difficulties on the other. Phones upright show one side at a time. */
export function songSelectScreen(app: AppContext, message = ''): Screen {
  const touch = isTouchDevice();
  const loadFill = h('div');
  const loadText = h('span', { textContent: 'Reading your music… 0%' });
  const loading = h('div', { className: 'loading', hidden: !uploading }, loadText, h('div', { className: 'load-bar' }, loadFill));
  const report = (fraction: number) => {
    const percent = Math.round(fraction * 100);
    loadFill.style.width = `${percent}%`;
    loadText.textContent = `Reading your music… ${percent}%`;
  };
  reportUpload = report;

  // Phones cannot pick folders, but picking song.ogg + notes.chart together works the same.
  const filePicker = h('input', { type: 'file', multiple: true, hidden: true });
  filePicker.onchange = () => {
    if (filePicker.files?.length) void addSongs(app, filesFromInput(filePicker.files));
  };
  const folderPicker = h('input', { type: 'file', multiple: true, hidden: true });
  folderPicker.setAttribute('webkitdirectory', '');
  folderPicker.onchange = () => {
    if (folderPicker.files?.length) void addSongs(app, filesFromInput(folderPicker.files));
  };
  const addMusic = h(
    'div',
    { className: 'drop' },
    h('strong', { textContent: 'Add music' }),
    h('div', { className: 'buttons' }, button('Choose files', () => filePicker.click()), ...(touch ? [] : [button('Choose folder', () => folderPicker.click())])),
    h('p', {
      className: 'hint',
      textContent: touch
        ? 'An MP3/OGG gets an automatic chart. For a chart, pick song.ogg + notes.chart (+ song.ini) together. Files stay on your device.'
        : 'Or drag an MP3 or a song folder onto this page. An MP3/OGG gets an automatic chart; folders need song.ogg / song.mp3 + notes.chart. Files stay on your computer.',
    }),
    filePicker,
    folderPicker,
  );

  const list = h('ul', { className: 'songs' });
  const detail = h('div', { className: 'pane detail', role: 'region' });
  const root = h('section', { className: 'screen panel song-select' });
  const selected = () => app.songs.find((s) => s.id === selectedId);
  if (!selected()) selectedId = app.songs[0]?.id ?? null;

  function renderList(): void {
    list.replaceChildren(
      ...app.songs.map((song) => {
        const levels = LEVELS.filter((d) => song.chart.tracks[d]?.length).map((d) => SHORT[d]).join(' ');
        const row = button('', () => select(song.id), 'song-row');
        row.setAttribute('aria-pressed', String(song.id === selectedId));
        row.replaceChildren(h('strong', { textContent: song.name }), h('span', { textContent: song.artist }), h('span', { className: 'levels', textContent: levels, title: 'Difficulties: E Easy · M Medium · H Hard · X Expert' }));
        return h('li', {}, row);
      }),
    );
    if (app.songs.length === 0) list.replaceChildren(h('li', { className: 'empty', textContent: 'No songs yet. Add an MP3 to start playing.' }));
  }

  function renderDetail(): void {
    const song = selected();
    if (!song) {
      detail.replaceChildren(
        h('h3', { textContent: 'How it works' }),
        h('p', { textContent: 'Add any MP3 or OGG from your device: RIFF RUSH listens to it and builds the notes for you.' }),
        h('p', { textContent: 'Have charts in Clone Hero format? Add the folder (song.ogg + notes.chart) for hand-made notes.' }),
        h('p', { className: 'hint', textContent: 'Your songs are kept in this browser, so next time they are already here.' }),
      );
      return;
    }
    const start = (difficulty: Difficulty) => () => {
      // Inside the click: browsers only allow audio to start from a user gesture.
      void unlockAudio().then(() => {
        setVolume(app.settings.volume);
        app.go.game(song, difficulty);
      });
    };
    let confirming = false;
    const remove = button('Remove from library', () => {
      if (!confirming) {
        confirming = true;
        remove.textContent = 'Tap again to remove';
        return;
      }
      const index = app.songs.indexOf(song);
      if (index >= 0) app.songs.splice(index, 1);
      void forgetSong(song.id);
      selectedId = app.songs[Math.min(index, app.songs.length - 1)]?.id ?? null;
      root.classList.remove('show-detail');
      render();
    }, 'subtle');
    remove.onblur = () => {
      confirming = false;
      remove.textContent = 'Remove from library';
    };
    detail.replaceChildren(
      button('‹ Songs', () => showList(), 'to-list'),
      h('h3', { textContent: song.name }),
      h('p', { className: 'artist', textContent: song.artist }),
      h(
        'div',
        { className: 'levels-pick' },
        ...LEVELS.map((difficulty) => {
          const notes = song.chart.tracks[difficulty]?.length ?? 0;
          const pick = button('', start(difficulty), 'level');
          pick.replaceChildren(h('span', { textContent: difficulty }), h('small', { textContent: notes ? `${notes} notes` : '—' }));
          pick.disabled = notes === 0;
          return pick;
        }),
      ),
      remove,
    );
  }

  function render(): void {
    renderList();
    renderDetail();
  }

  function select(id: string): void {
    selectedId = id;
    render();
    root.classList.add('show-detail');
    detail.querySelector<HTMLButtonElement>('.level:not(:disabled)')?.focus({ preventScroll: true });
  }

  function showList(): void {
    root.classList.remove('show-detail');
    list.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
  }

  render();
  root.append(
    h('h2', { textContent: 'Select a song' }),
    h('div', { className: 'split-panes' }, h('div', { className: 'pane library' }, list, addMusic), detail),
    loading,
    h('p', { className: 'message', textContent: message, role: 'status' }),
    button('Back', () => app.go.menu(), 'back'),
  );

  return {
    element: root,
    // On a narrow screen, Back first returns from the song to the list.
    back: () => (root.classList.contains('show-detail') && window.matchMedia('(max-width: 599px)').matches ? showList() : app.go.menu()),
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

  /** One button per option, so a gamepad or a finger can pick it as easily as a mouse. */
  const choice = <T extends string>(label: string, options: readonly T[], names: Record<T, string>, value: T, apply: (v: T) => void) => {
    const buttons = options.map((option) => {
      const element = button(names[option], () => {
        apply(option);
        applyStyles(app);
        app.save();
        buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i] === option)));
      }, 'choice');
      element.setAttribute('aria-pressed', String(option === value));
      return element;
    });
    const group = h('div', { className: 'choices', role: 'group' }, ...buttons);
    group.setAttribute('aria-label', label);
    return h('div', { className: 'row' }, h('span', { textContent: label }), group);
  };

  // On wide screens a sample highway plays beside the panel, so style changes show at once.
  const wide = window.matchMedia('(min-width: 900px)');
  const preview = new HighwayPreview();
  const element = h(
    'section',
    { className: 'screen panel settings' },
    h('h2', { textContent: 'Settings' }),
    choice('Neck', NECK_STYLES, NECK_STYLE_NAMES, settings.neckStyle, (v) => (settings.neckStyle = v)),
    choice('Notes', NOTE_STYLES, NOTE_STYLE_NAMES, settings.noteStyle, (v) => (settings.noteStyle = v)),
    h('label', { className: 'row' }, h('span', { textContent: 'No-strum mode (beginner)' }), noStrum),
    // Shown as a speed: moving right makes notes travel faster.
    slider('Note speed', 1, 10, 1, Math.round((2.4 - settings.travelTime) / 0.18), String, (v) => (settings.travelTime = 2.4 - v * 0.18)),
    slider('Audio offset', -300, 500, 1, settings.offsetMs, (v) => `${v} ms`, (v) => (settings.offsetMs = v)),
    slider('Volume', 0, 1, 0.05, settings.volume, (v) => `${Math.round(v * 100)}%`, (v) => (settings.volume = v)),
    button('Back', () => app.go.menu()),
  );

  return {
    element,
    frame() {
      element.classList.toggle('with-preview', wide.matches);
      app.highway.place(wide.matches ? 1 : 0);
      if (wide.matches) preview.draw(app.highway, settings.travelTime);
    },
    back: () => app.go.menu(),
    dispose: () => app.highway.place(0),
  };
}

/** Gives both highways (yours and a duel opponent's) the styles from the settings. */
export function applyStyles(app: AppContext): void {
  for (const highway of [app.highway, app.rival]) {
    highway.neckStyle = app.settings.neckStyle;
    highway.noteStyle = app.settings.noteStyle;
  }
}
