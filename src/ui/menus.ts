import { describeKey, describeKeys, FRET_ACTIONS, type KeyboardMapping } from '../input/mapping';
import { unlockAudio, setVolume } from '../audio/engine';
import { DIFFICULTIES, type Difficulty } from '../chart/types';
import { PRACTICE_TAIL, practiceSections, SPEED_NAMES, SPEEDS, type PracticeSection, type Speed } from '../game/practice';
import type { Song } from '../songs/library';
import { filesFromInput, loadSongs, type SongFile } from '../songs/library';
import { addToLibrary, forgetSong } from '../songs/store';
import { HighwayPreview } from '../render/preview';
import { NECK_STYLE_NAMES, NECK_STYLES, NOTE_STYLE_NAMES, NOTE_STYLES, POWER_EFFECT_NAMES, POWER_EFFECTS } from '../render/styles';
import { BACKDROP_NAMES, BACKDROPS, STAGE_QUALITIES, STAGE_QUALITY_NAMES } from '../stage/types';
import { button, h } from './dom';
import { isTouchDevice } from './touchpad';
import { difficultyName, tr } from '../i18n';
import type { AppContext, Screen } from './screen';

export function menuScreen(app: AppContext): Screen {
  return {
    element: h(
      'section',
      { className: 'screen menu' },
      h('img', { className: 'guitar', src: `${import.meta.env.BASE_URL}guitar.svg`, alt: '', width: 72, height: 72 }),
      h('h1', { className: 'logo', textContent: 'RIFF RUSH' }),
      h('p', { className: 'tagline', textContent: tr('a five-fret rhythm game', 'um jogo de ritmo de cinco trastes') }),
      h(
        'div',
        { className: 'menu-buttons' },
        button(tr('Play', 'Jogar'), () => app.go.play(), 'play'),
        button(tr('Settings', 'Configurações'), () => app.go.settings()),
        button('Tutorial', () => app.startTutorial()),
        ...(isTouchDevice() && document.fullscreenEnabled ? [button(tr('Fullscreen', 'Tela cheia'), () => void goLandscape())] : []),
      ),
      h('p', { className: 'hint keys', textContent: keyHint(app.settings.keyboard) }),
      h(
        'p',
        { className: 'hint' },
        h('a', { href: 'https://github.com/xXG4briel/riff-rush', target: '_blank', rel: 'noopener noreferrer', textContent: tr('Open source (MIT)', 'Código aberto (MIT)') + ' · github.com/xXG4briel/riff-rush' }),
      ),
    ),
  };
}

/** The ways to play, each with a line on what it is. */
export function playScreen(app: AppContext): Screen {
  const mode = (title: string, about: string, onclick: () => void, className: string) => {
    const b = button('', onclick, `mode ${className}`);
    b.append(h('strong', { textContent: title }), h('small', { textContent: about }));
    return b;
  };
  return {
    element: h(
      'section',
      { className: 'screen panel play-menu' },
      h('h2', { textContent: tr('Play', 'Jogar') }),
      h(
        'div',
        { className: 'mode-buttons' },
        mode(tr('Solo', 'Solo'), tr('Pick a song and play it through', 'Escolha uma música e toque do começo ao fim'), () => app.go.songSelect(undefined, false), 'solo'),
        mode(tr('Practice', 'Treino'), tr('Loop a part, slow it down', 'Repita um trecho, em velocidade menor'), () => app.go.songSelect(undefined, true), 'practice'),
        mode(tr('Duel 1x1', 'Duelo 1x1'), tr('Challenge a friend online', 'Desafie um amigo online'), () => app.go.duelSetup(), 'duel-mode'),
      ),
      button(tr('Back', 'Voltar'), () => app.go.menu(), 'back'),
    ),
    back: () => app.go.menu(),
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
/** Whether the song list starts practice sessions instead of full songs. */
let practiceMode = false;
/** The last practice choices, in seconds of audio: the speed stays for every song, the part only for its song. */
const practicePick: { songId: string | null; speed: Speed; start: number; end: number } = { songId: null, speed: 1, start: 0, end: 0 };

export async function addSongs(app: AppContext, files: Promise<SongFile[]> | SongFile[]): Promise<void> {
  try {
    uploading = true;
    app.go.songSelect();
    const { songs, errors } = await loadSongs(await files, (fraction) => reportUpload?.(fraction));
    uploading = false;
    addToLibrary(app.songs, songs);
    if (songs[0]) selectedId = songs[0].id;
    const added = songs.length > 0 ? [tr(`Loaded ${songs.length} song(s). They stay in this browser for next time.`, `${songs.length} música(s) carregada(s). Elas ficam neste navegador para a próxima vez.`)] : [];
    app.go.songSelect([...added, ...errors].join(' '));
  } catch (error) {
    uploading = false;
    app.go.songSelect(`${tr('Could not read those files', 'Não foi possível ler esses arquivos')}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Easiest first, the way the buttons are read top to bottom. */
const LEVELS = [...DIFFICULTIES].reverse();
/** One letter per difficulty in the list; X for Expert, so it does not read as Easy. */
const short = (difficulty: Difficulty): string => (difficulty === 'Expert' ? 'X' : difficultyName(difficulty)[0]!);

/** Library on one side, the picked song and its difficulties on the other. Phones upright show one side at a time. */
export function songSelectScreen(app: AppContext, message = '', practice?: boolean): Screen {
  if (practice !== undefined) practiceMode = practice;
  const touch = isTouchDevice();
  const loadFill = h('div');
  const reading = tr('Reading your music…', 'Lendo a sua música…');
  const loadText = h('span', { textContent: `${reading} 0%` });
  const loading = h('div', { className: 'loading', hidden: !uploading }, loadText, h('div', { className: 'load-bar' }, loadFill));
  const report = (fraction: number) => {
    const percent = Math.round(fraction * 100);
    loadFill.style.width = `${percent}%`;
    loadText.textContent = `${reading} ${percent}%`;
  };
  reportUpload = report;

  // Phones cannot pick folders, but picking a .zip, or the chart and audio files together, works the same.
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
    h('strong', { textContent: tr('Add music', 'Adicionar música') }),
    h('div', { className: 'buttons' }, button(tr('Choose files', 'Escolher arquivos'), () => filePicker.click(), 'choose-files'), ...(touch ? [] : [button(tr('Choose folder', 'Escolher pasta'), () => folderPicker.click())])),
    h('p', {
      className: 'hint',
      textContent: touch
        ? tr(
            'An MP3/OGG gets an automatic chart. For a chart, pick its .zip, or notes.chart or notes.mid with its audio (+ song.ini) together. Files stay on your device.',
            'Um MP3/OGG ganha notas automáticas. Para usar um chart, escolha o .zip dele, ou o notes.chart ou notes.mid com o áudio (+ song.ini) juntos. Os arquivos ficam no seu aparelho.',
          )
        : tr(
            'Or drag an MP3, a song folder or its .zip onto this page. An MP3/OGG gets an automatic chart; chart folders need notes.chart or notes.mid and their audio. Files stay on your computer.',
            'Ou arraste um MP3, a pasta de uma música ou o .zip dela para esta página. Um MP3/OGG ganha notas automáticas; pastas de chart precisam do notes.chart ou notes.mid e do áudio. Os arquivos ficam no seu computador.',
          ),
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
        const levels = LEVELS.filter((d) => song.chart.tracks[d]?.length).map(short).join(' ');
        const row = button('', () => select(song.id), 'song-row');
        row.setAttribute('aria-pressed', String(song.id === selectedId));
        row.replaceChildren(h('strong', { textContent: song.name }), h('span', { textContent: song.artist }), h('span', { className: 'levels', textContent: levels, title: `${tr('Difficulties', 'Dificuldades')}: ${LEVELS.map((d) => `${short(d)} ${difficultyName(d)}`).join(' · ')}` }));
        return h('li', {}, row);
      }),
    );
    if (app.songs.length === 0) list.replaceChildren(h('li', { className: 'empty', textContent: tr('No songs yet. Add an MP3 to start playing.', 'Nenhuma música ainda. Adicione um MP3 para começar a jogar.') }));
  }

  function renderDetail(): void {
    const song = selected();
    if (!song) {
      detail.replaceChildren(
        h('h3', { textContent: tr('How it works', 'Como funciona') }),
        h('p', { textContent: tr('Add any MP3 or OGG from your device: RIFF RUSH listens to it and builds the notes for you.', 'Adicione qualquer MP3 ou OGG do seu aparelho: o RIFF RUSH escuta a música e cria as notas para você.') }),
        h('p', { textContent: tr('Have charts in Clone Hero format? Add the folder or its .zip (notes.chart or notes.mid) for hand-made notes.', 'Tem charts no formato Clone Hero? Adicione a pasta ou o .zip (notes.chart ou notes.mid) para usar notas feitas à mão.') }),
        h('p', { className: 'hint', textContent: tr('Your songs are kept in this browser, so next time they are already here.', 'Suas músicas ficam guardadas neste navegador, então na próxima vez elas já estarão aqui.') }),
      );
      return;
    }
    const practiceControls = practiceMode ? practicePanel(song) : null;
    const start = (difficulty: Difficulty) => () => {
      const options = practiceControls?.options();
      // Inside the click: browsers only allow audio to start from a user gesture.
      void unlockAudio().then(() => {
        setVolume(app.settings.volume);
        app.go.game(song, difficulty, options);
      });
    };
    let confirming = false;
    const removeLabel = tr('Remove from library', 'Remover da biblioteca');
    const remove = button(removeLabel, () => {
      if (!confirming) {
        confirming = true;
        remove.textContent = tr('Tap again to remove', 'Toque de novo para remover');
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
      remove.textContent = removeLabel;
    };
    detail.replaceChildren(
      button(tr('‹ Songs', '‹ Músicas'), () => showList(), 'to-list'),
      h('h3', { textContent: song.name }),
      h('p', { className: 'artist', textContent: song.artist }),
      ...(practiceControls ? [practiceControls.element] : []),
      h(
        'div',
        { className: 'levels-pick' },
        ...LEVELS.map((difficulty) => {
          const pick = button('', start(difficulty), 'level');
          const count = h('small');
          pick.dataset.difficulty = difficulty;
          pick.replaceChildren(h('span', { textContent: difficultyName(difficulty) }), count);
          const refresh = () => {
            const notes = song.chart.tracks[difficulty] ?? [];
            const range = practiceControls?.range();
            const inRange = range ? notes.filter((n) => n.time >= range.start && n.time < range.end).length : notes.length;
            count.textContent = inRange ? `${inRange} ${tr('notes', 'notas')}` : '-';
            pick.disabled = inRange === 0;
          };
          refresh();
          practiceControls?.onChange.push(refresh);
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
    h('h2', { textContent: practiceMode ? tr('Practice', 'Treino') : tr('Select a song', 'Escolha uma música') }),
    h('div', { className: 'split-panes' }, h('div', { className: 'pane library' }, list, addMusic), detail),
    loading,
    h('p', { className: 'message', textContent: message, role: 'status' }),
    button(tr('Back', 'Voltar'), () => app.go.play(), 'back'),
  );

  return {
    element: root,
    // On a narrow screen, Back first returns from the song to the list.
    back: () => (root.classList.contains('show-detail') && window.matchMedia('(max-width: 599px)').matches ? showList() : app.go.play()),
    dispose: () => {
      // The next song list is built before this one is disposed, so only clear our own.
      if (reportUpload === report) reportUpload = null;
    },
  };
}

const clock = (seconds: number) => {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

/** Columns in the note-density picture of the song. */
const TIMELINE_BINS = 120;
/** Shortest part that can be picked, in seconds. */
const MIN_PART = 2;
/** A handle let go this close to a section boundary jumps onto it, in seconds. */
const SNAP = 0.6;

/**
 * Speed and the part to play for practice. The song is drawn as a timeline (how
 * many notes fall in each moment, with its sections marked) under a slider with
 * two handles: the player drags them to where the practice starts and ends.
 * Tapping a section below the timeline picks it whole.
 */
function practicePanel(song: Song) {
  // The timeline uses the hardest track: the easier ones fall inside the same moments.
  const track = DIFFICULTIES.map((d) => song.chart.tracks[d]).find((notes) => notes?.length) ?? [];
  const parts: PracticeSection[] = practiceSections(song.chart, track);
  const last = track[track.length - 1];
  const length = last ? last.time + last.duration + PRACTICE_TAIL : 0;
  if (practicePick.songId !== song.id || practicePick.end > length) {
    Object.assign(practicePick, { songId: song.id, start: parts[0]?.start ?? 0, end: parts[0]?.end ?? length });
  }
  const onChange: (() => void)[] = [];
  const changed = () => onChange.forEach((f) => f());

  const speeds = SPEEDS.map((speed) => {
    const b = button(`${SPEED_NAMES[speed]} ${speed * 100}%`, () => {
      practicePick.speed = speed;
      changed();
    }, 'choice');
    onChange.push(() => b.setAttribute('aria-pressed', String(practicePick.speed === speed)));
    return b;
  });
  const speedGroup = h('div', { className: 'choices', role: 'group' }, ...speeds);
  speedGroup.setAttribute('aria-label', tr('Speed', 'Velocidade'));

  // Note density: taller bars where there are more notes.
  const counts = new Array<number>(TIMELINE_BINS).fill(0);
  for (const n of track) counts[Math.min(TIMELINE_BINS - 1, Math.floor((n.time / length) * TIMELINE_BINS))]!++;
  const peak = Math.max(1, ...counts);
  const pct = (seconds: number) => `${(seconds / length) * 100}%`;
  const bars = h('div', { className: 'density' }, ...counts.map((c) => {
    const bar = h('i');
    bar.style.height = `${c === 0 ? 0 : 12 + (c / peak) * 88}%`;
    return bar;
  }));
  const marks = parts.slice(1).map((p) => {
    const mark = h('i', { className: 'mark' });
    mark.style.left = pct(p.start);
    return mark;
  });
  const shade = h('div', { className: 'pick' });

  const handle = (label: string) => {
    const input = h('input', { type: 'range', min: '0', max: String(length), step: '0.1' });
    input.setAttribute('aria-label', label);
    return input;
  };
  const startHandle = handle(tr('Practice start', 'Início do treino'));
  const endHandle = handle(tr('Practice end', 'Fim do treino'));
  const snap = (value: number) => {
    let best = value;
    for (const t of [0, length, ...parts.map((p) => p.start), ...parts.map((p) => p.end)]) if (Math.abs(t - value) < Math.abs(best - value)) best = t;
    return Math.abs(best - value) <= SNAP ? best : value;
  };
  startHandle.oninput = () => {
    practicePick.start = Math.min(startHandle.valueAsNumber, practicePick.end - MIN_PART);
    changed();
  };
  endHandle.oninput = () => {
    practicePick.end = Math.max(endHandle.valueAsNumber, practicePick.start + MIN_PART);
    changed();
  };
  startHandle.onchange = () => {
    practicePick.start = Math.max(0, Math.min(snap(practicePick.start), practicePick.end - MIN_PART));
    changed();
  };
  endHandle.onchange = () => {
    practicePick.end = Math.min(length, Math.max(snap(practicePick.end), practicePick.start + MIN_PART));
    changed();
  };
  onChange.push(() => {
    startHandle.value = String(practicePick.start);
    endHandle.value = String(practicePick.end);
    shade.style.left = pct(practicePick.start);
    shade.style.width = pct(practicePick.end - practicePick.start);
  });
  const timeline = h('div', { className: 'timeline' }, bars, ...marks, shade, startHandle, endHandle);

  // One button per section: picks it whole. Also how a guitar picks a part.
  const sectionButtons = parts.map((p) => {
    const b = button(p.name, () => {
      Object.assign(practicePick, { start: p.start, end: p.end });
      changed();
    }, 'section');
    b.title = `${p.name} · ${clock(p.start)}-${clock(p.end)}`;
    b.style.flexGrow = String(p.end - p.start);
    onChange.push(() => b.classList.toggle('in', p.end > practicePick.start + 0.01 && p.start < practicePick.end - 0.01));
    return b;
  });

  /** Names the part by its sections, when the chart names them. */
  const label = () => {
    const at = (t: number) => parts.find((p) => t >= p.start - 0.01 && t < p.end - 0.01)?.name;
    const times = `${clock(practicePick.start)}-${clock(practicePick.end)}`;
    if (!song.chart.sections?.length) return times;
    const from = at(practicePick.start);
    const to = at(practicePick.end - 0.02);
    return from && to ? `${from === to ? from : `${from} → ${to}`} (${times})` : times;
  };
  const summary = h('p', { className: 'hint' });
  onChange.push(() => {
    summary.textContent = `${label()} · ${tr('plays for', 'dura')} ${clock((practicePick.end - practicePick.start) / practicePick.speed)}`;
  });

  const element = h(
    'div',
    { className: 'practice' },
    h('div', { className: 'row' }, h('span', { textContent: tr('Speed', 'Velocidade') }), speedGroup),
    timeline,
    h('div', { className: 'sections' }, ...sectionButtons),
    summary,
  );
  changed();

  const range = () => (length > 0 ? { start: practicePick.start, end: practicePick.end } : null);
  return {
    element,
    onChange,
    range,
    options: () => {
      const r = range();
      return r ? { ...r, speed: practicePick.speed, label: label() } : undefined;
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
    h('h2', { textContent: tr('Settings', 'Configurações') }),
    h('div', { className: 'buttons settings-links' }, button(tr('Calibration', 'Calibração'), () => app.go.calibration(), 'calibrate'), button(tr('Controller', 'Controle'), () => app.go.controller(), 'controls')),
    h('p', { className: 'hint settings-links-hint', textContent: tr('Calibration fixes audio delay; Controller remaps the keyboard or a guitar.', 'A calibração corrige o atraso do áudio; o controle muda as teclas do teclado ou da guitarra.') }),
    choice(tr('Neck', 'Braço'), NECK_STYLES, NECK_STYLE_NAMES, settings.neckStyle, (v) => (settings.neckStyle = v)),
    choice(tr('Notes', 'Notas'), NOTE_STYLES, NOTE_STYLE_NAMES, settings.noteStyle, (v) => (settings.noteStyle = v)),
    choice(tr('Star Power effect', 'Efeito do Star Power'), POWER_EFFECTS, POWER_EFFECT_NAMES, settings.powerEffect, (v) => (settings.powerEffect = v)),
    choice(tr('Background', 'Fundo'), BACKDROPS, BACKDROP_NAMES, settings.backdrop, (v) => (settings.backdrop = v)),
    choice(tr('Stage quality', 'Qualidade do palco'), STAGE_QUALITIES, STAGE_QUALITY_NAMES, settings.stageQuality, (v) => (settings.stageQuality = v)),
    h('label', { className: 'row' }, h('span', { textContent: tr('No-strum mode (beginner)', 'Modo sem palhetada (iniciante)') }), noStrum),
    // Shown as a speed: moving right makes notes travel faster.
    slider(tr('Note speed', 'Velocidade das notas'), 1, 10, 1, Math.round((2.4 - settings.travelTime) / 0.18), String, (v) => (settings.travelTime = 2.4 - v * 0.18)),
    slider(tr('Audio offset', 'Atraso do áudio'), -300, 500, 1, settings.offsetMs, (v) => `${v} ms`, (v) => (settings.offsetMs = v)),
    slider(tr('Volume', 'Volume'), 0, 1, 0.05, settings.volume, (v) => `${Math.round(v * 100)}%`, (v) => (settings.volume = v)),
    button(tr('Back', 'Voltar'), () => app.go.menu(), 'back'),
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
    highway.powerEffect = app.settings.powerEffect;
  }
}

function keyHint(keys: KeyboardMapping): string {
  const frets = FRET_ACTIONS.map((action) => describeKey(keys[action][0]!)).join(' ');
  return `${tr('Frets', 'Trastes')} ${frets} · ${tr('Strum', 'Palhetada')} ${describeKeys([...keys.strumDown, ...keys.strumUp])} · ${tr('Pause', 'Pausa')} Esc`;
}
