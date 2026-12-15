import type { Difficulty, Note } from '../chart/types';
import { stretchBuffer } from '../audio/stretch';
import { practiceRange, SPEED_NAMES, type PracticeOptions } from '../game/practice';
import { Session } from '../game/session';
import { createBeatConverter } from '../chart/tempo';
import type { JudgeEvent } from '../game/judge';
import { StarPowerManager } from '../game/starpower';
import { Director } from '../stage/director';
import { openBackdrop, showBackdrop } from '../stage/backdrop';
import type { StageScene } from '../stage/types';
import { AutoPlayer, autoplayRequested } from '../game/autoplay';
import type { ActionEvent } from '../input/input';
import { DEFAULT_GAMEPAD_MAPPING, describeBinding, describeKey, FRET_ACTIONS } from '../input/mapping';
import type { Duel, Progress } from '../net/duel';
import { Mirror, MIRROR_DELAY } from '../net/mirror';
import type { Song } from '../songs/library';
import { button, h } from './dom';
import { duelResultScreen } from './duel';
import { createTouchpad, isTouchDevice } from './touchpad';
import { gauge } from './gauge';
import { applause } from '../audio/applause';
import { INTRO_END } from '../render/highway';
import { layoutFor } from '../render/projection';
import { LampCharge, lamps, lampsLit, levelsFor, starLevels } from './lamps';
import type { AppContext, Screen } from './screen';
import { difficultyName, tr } from '../i18n';

const NONE = [0, 0, 0, 0];
/** How long the Star Power banner stays big before it shrinks to the top of the screen. */
const READY_BANNER_MS = 2500;

/** The last practice audio, so Retry and Restart do not stretch the same part again. */
let practiceCache: { song: Song; key: string; buffer: AudioBuffer; notes: Note[] } | null = null;

/** Cuts and slows down the chosen part; the notes move onto the new timeline. */
async function preparePractice(song: Song, difficulty: Difficulty, practice: PracticeOptions): Promise<{ buffer: AudioBuffer; notes: Note[] }> {
  const key = [difficulty, practice.start, practice.end, practice.speed].join('|');
  if (practiceCache?.song === song && practiceCache.key === key) return practiceCache;
  const range = practiceRange(song.chart.tracks[difficulty]!, practice);
  const buffer = await stretchBuffer(await song.loadAudio(), range.audioStart, range.audioEnd, practice.speed);
  practiceCache = { song, key, buffer, notes: range.notes };
  return practiceCache;
}

const practiceTitle = (practice: PracticeOptions) => `${tr('Practice', 'Treino')} · ${practice.label} · ${SPEED_NAMES[practice.speed]} (${practice.speed * 100}%)`;

function resultScreen(app: AppContext, song: Song, difficulty: Difficulty, session: Session, practice?: PracticeOptions): Screen {
  const { judge } = session;
  if (!judge.failed && !practice) applause();
  const stat = (label: string, value: string) => h('div', { className: 'row' }, h('span', { textContent: label }), h('strong', { textContent: value }));
  return {
    element: h(
      'section',
      { className: 'screen panel center' },
      h('h2', { textContent: practice ? tr('Practice done', 'Treino concluído') : judge.failed ? tr('You failed', 'Você falhou') : tr('Song complete', 'Música concluída'), className: judge.failed ? 'failed' : '' }),
      h('p', { textContent: `${song.name} · ${difficultyName(difficulty)}` }),
      practice ? h('p', { className: 'hint', textContent: practiceTitle(practice) }) : null,
      h('p', { className: 'big', textContent: String(judge.totalScore) }),
      h(
        'div',
        { className: 'stats' },
        stat(tr('Accuracy', 'Precisão'), `${judge.accuracy.toFixed(1)}%`),
        stat(tr('Notes hit', 'Notas acertadas'), `${judge.perfect + judge.good} / ${judge.notes.length}`),
        stat(tr('Perfect', 'Perfeito'), String(judge.perfect)),
        stat(tr('Good', 'Bom'), String(judge.good)),
        stat(tr('Miss', 'Erro'), String(judge.missed)),
        stat(tr('Overstrums', 'Palhetadas erradas'), String(judge.overstrums)),
        stat(tr('Best combo', 'Melhor sequência'), String(judge.maxCombo)),
      ),
      h(
        'div',
        { className: 'buttons' },
        button(practice ? tr('Again', 'De novo') : tr('Retry', 'Tentar de novo'), () => app.go.game(song, difficulty, practice)),
        button(practice ? tr('Change part', 'Trocar trecho') : tr('Songs', 'Músicas'), () => app.go.songSelect()),
        button('Menu', () => app.go.menu()),
      ),
    ),
    back: () => app.go.songSelect(),
  };
}

/** Progress is sent to the opponent this often, in seconds of song. */
const REPORT_EVERY = 0.25;

/** `match` turns the game into a duel: no pausing, and the opponent sees the progress. */
/** `practice` plays only part of the song, maybe slowed down, and the player cannot fail. */
export function gameScreen(app: AppContext, song: Song, difficulty: Difficulty, match?: { duel: Duel; leadIn: number }, practice?: PracticeOptions): Screen {
  let session: Session | null = null;
  let disposed = false;
  let reportedAt = -Infinity;
  let reportedDone = false;
  /** The duel continues on the result screen; leaving by any other way closes it. */
  let finished = false;

  const score = h('div', { className: 'score', textContent: '0' });
  const multiplier = h('div', { className: 'multiplier' });
  const combo = h('div');
  const powerHint = h('div', { className: 'power-hint' });
  // Star Power ready: a big banner over the highway that names the button to press, then a small reminder.
  const powerKey = h('span');
  const powerReady = h('div', { className: 'power-ready', hidden: true, role: 'status' }, h('strong', { textContent: tr('★ Star Power ready ★', '★ Star Power pronto ★') }), powerKey);
  let readySince: number | null = null;
  const bulbs = lamps('row');
  const railBulbs = lamps('rail');
  const charge = new LampCharge();
  /** Star Power energy when it was switched on: the bulbs start full and empty as it drains from there. */
  let energyAtStart = 1;
  let wasPowered = false;
  const accuracy = h('div');
  const meter = gauge();
  const progressFill = h('div');
  const center = h('div', { className: 'countdown', textContent: tr('Loading…', 'Carregando…') });
  const versus = h('div', { className: 'versus', hidden: !match });
  /** The "Blue glow" Star Power effect: a gradient flash over the screen, then glowing edges. */
  const glow = h('div', { className: 'power-glow' });
  // Play mode only: the song name over a spinning record above the far end of the neck; it stops while paused or after a fail.
  const nowPlaying = match || practice ? null : h(
    'div',
    { className: 'hud now-playing' },
    h('div', { className: 'np-title', textContent: song.name, title: song.name }),
    h('div', { className: 'np-artist', textContent: song.artist }),
    h('div', { className: 'vinyl', ariaHidden: 'true' }, h('div', { className: 'vinyl-label' })),
  );
  glow.dataset.effect = app.settings.powerEffect;

  const pauseMenu = h(
    'div',
    { className: 'panel center pause', hidden: true },
    h('h2', { textContent: match ? tr('The duel goes on!', 'O duelo continua!') : tr('Paused', 'Pausado') }),
    button(tr('Resume', 'Continuar'), () => togglePause()),
    ...(match
      ? [button(tr('Leave duel', 'Sair do duelo'), () => app.go.menu())]
      : [button(tr('Restart', 'Recomeçar'), () => app.go.game(song, difficulty, practice)), button(tr('Quit', 'Sair'), () => app.go.songSelect())]),
  );

  const element = h(
    'section',
    // Starts in intro: the HUD stays hidden while the song loads and until the neck has opened.
    { className: match ? 'screen game split intro' : 'screen game intro' },
    glow,
    h('div', { className: 'progress' }, progressFill),
    h(
      'div',
      { className: 'hud left' },
      h('div', { className: 'dial' }, bulbs.element, meter.element),
      h('div', { className: 'panel-score' }, score, h('div', { className: 'row' }, multiplier, accuracy)),
      h('div', { className: 'panel-streak' }, h('span', { textContent: tr('Streak', 'Sequência') }), combo),
      powerHint,
    ),
    railBulbs.element,
    nowPlaying,
    center,
    powerReady,
    versus,
    pauseMenu,
  );
  // Practice shows only the neck, always the same one: beige with classic notes.
  const playerLook = { neck: app.highway.neckStyle, notes: app.highway.noteStyle };
  if (practice) {
    element.classList.add('practicing');
    app.highway.neckStyle = 'practice';
    app.highway.noteStyle = 'classic';
  }
  // The rail bulbs follow the perspective of the neck, so they are placed again whenever the screen changes size.
  new ResizeObserver(() => railBulbs.place(layoutFor(element.clientWidth, element.clientHeight))).observe(element);
  // Phones and tablets: on-screen frets, with the HUD moved out of their way.
  const touchpad = isTouchDevice() ? createTouchpad(app.input, { strum: !(match?.duel.rules?.noStrum ?? app.settings.noStrum) }) : null;
  if (touchpad) {
    element.classList.add('touch');
    element.append(touchpad.element);
  }

  const heldFrets = () => app.heldFrets();
  /** The banner names the button of whatever the player last used. */
  let lastSource: ActionEvent['source'] = touchpad ? 'touch' : 'key';
  const activationPrompt = (): string => {
    if (lastSource === 'touch') return tr('Tap ★', 'Toque em ★');
    if (lastSource === 'key') return `${tr('Press', 'Aperte')} ${describeKey(app.settings.keyboard.power[0]!)}`;
    const binding = app.settings.gamepad.power;
    const isDefault = binding.type === 'button' && DEFAULT_GAMEPAD_MAPPING.power.type === 'button' && binding.index === DEFAULT_GAMEPAD_MAPPING.power.index;
    return `${tr('Press', 'Aperte')} ${isDefault ? 'RB' : describeBinding(binding)}`;
  };

  function togglePause(): void {
    if (!session) return;
    // In a duel the song cannot stop: the menu opens over the running game.
    if (!match) {
      if (session.paused) session.resume(heldFrets());
      else {
        session.pause();
        // Nothing stays frozen mid-hit while paused: no flames, sustains or bot fingers on the frets.
        bot?.release();
        session.judge.resync(0);
        app.highway.reset();
      }
    }
    const open = match ? pauseMenu.hidden : session.paused;
    pauseMenu.hidden = !open;
    if (open) touchpad?.release();
    app.input.capture = !open;
    if (open) pauseMenu.querySelector('button')?.focus();
    else (document.activeElement as HTMLElement | null)?.blur();
  }

  // Dev-only demo bot (`?autoplay`): plays every note, and keeps playing when the window loses focus.
  const bot = !match && autoplayRequested()
    ? new AutoPlayer(() => notes, (action, down) => app.input.press(action, down, 'key'), !(app.settings.noStrum))
    : null;
  const autoPause = () => {
    if (bot) return;
    if (!match && session && !session.paused) togglePause();
  };
  const onVisibility = () => {
    if (document.hidden) autoPause();
  };
  window.addEventListener('blur', autoPause);
  window.addEventListener('gamepaddisconnected', autoPause);
  document.addEventListener('visibilitychange', onVisibility);

  /** In practice, replaced by the notes of the chosen part once it is ready. */
  let notes = song.chart.tracks[difficulty]!;
  const openedAt = performance.now();

  // Star Power follows the music: its energy drains in beats, not seconds.
  // Practice leaves Star Power out: its phrases belong to the whole song at full speed.
  const phrases = practice ? [] : (song.chart.phrases?.[difficulty] ?? []);
  const toBeats = createBeatConverter(song.chart.tempos, song.chart.resolution, song.chart.offset);
  const starPower = new StarPowerManager(phrases, toBeats);

  // Play mode only (like the record): the band on stage behind the highway, cut by a camera director.
  let stage: StageScene | null = null;
  let director: Director | null = null;
  let stagePowered = false;
  let stageShown = false;
  if (!match && !practice && app.settings.backdrop === 'band') {
    element.classList.add('band');
    void openBackdrop(app.settings.stageQuality).then((scene) => {
      if (disposed) return;
      // No 3D here: the record comes back.
      if (!scene) return element.classList.remove('band');
      scene.reset();
      stage = scene;
    });
  }

  const mirror = match ? new Mirror(notes, new StarPowerManager(phrases, toBeats)) : null;
  let sentHeld = 0;
  if (match && mirror) {
    match.duel.onChange = () => {};
    match.duel.onFrame = (frame) => mirror.apply(frame);
    app.highway.place(-1);
    app.rival.place(1);
    app.rival.reset();
    app.rival.visible = true;
  }

  /** Tells the opponent what happened on this highway, as soon as it happens. */
  function share(events: JudgeEvent[]): void {
    const hit = events.flatMap((e) => (e.type === 'hit' ? [e.index] : []));
    const missed = events.flatMap((e) => (e.type === 'miss' ? [e.index] : []));
    const held = heldFrets();
    const wrong = events.some((e) => e.type === 'offbeat');
    const power = events.some((e) => e.type === 'powerOn');
    if (!wrong && !power && hit.length === 0 && missed.length === 0 && held === sentHeld) return;
    sentHeld = held;
    match!.duel.show({ held, hit, missed, wrong, power });
  }
  if (practice) center.textContent = tr('Preparing practice…', 'Preparando o treino…');
  const loaded = practice ? preparePractice(song, difficulty, practice) : song.loadAudio().then((buffer) => ({ buffer, notes }));
  loaded.then(
    ({ buffer, notes: playing }) => {
      if (disposed) return;
      notes = playing;
      app.highway.reset();
      if (!match && !practice) director = new Director(notes, song.chart.sections);
      session = new Session(buffer, notes, match?.duel.rules?.noStrum ?? app.settings.noStrum, app.settings.offsetMs / 1000, starPower);
      session.judge.noFail = !!practice;
      session.crowdReacts = !practice;
      session.judge.resync(heldFrets());
      // Time spent getting here comes out of the countdown, to stay in step with the opponent.
      session.start(match ? Math.max(0, match.leadIn - (performance.now() - openedAt) / 1000) : undefined);
    },
    (error: unknown) => {
      if (!disposed) app.go.songSelect(`${tr('Could not decode the audio of', 'Não foi possível decodificar o áudio de')} "${song.name}": ${String(error)}`);
    },
  );

  const setText = (node: HTMLElement, text: string) => {
    if (node.textContent !== text) node.textContent = text;
  };

  /** Hits and off-time notes are shown on the highway itself, without messages. */
  function show(event: JudgeEvent): void {
    if (event.type === 'hit') app.highway.flash(notes[event.index]!.mask, session!.time);
    // Practice keeps quiet about mistakes: the neck does not shake.
    else if (event.type === 'offbeat' && !practice) app.highway.mistake(session!.time);
    else if (event.type === 'powerOn') {
      app.highway.surge(session!.time);
      // Restarts the flash animation.
      glow.classList.remove('flash');
      void glow.offsetWidth;
      glow.classList.add('flash');
    }
  }

  app.input.capture = true;
  (document.activeElement as HTMLElement | null)?.blur();

  return {
    element,
    frame() {
      if (!session) return;
      if (bot && !session.paused) bot.update(session.time, session.judge.canActivatePower);
      const events = session.update();
      events.forEach(show);
      for (const e of events) {
        if (e.type === 'hit') charge.hit();
        else if (e.type === 'miss' || e.type === 'overstrum') charge.mistake();
      }
      const { judge, time } = session;
      // Paused: the band freezes on its last frame.
      if (stage && director && !session.paused) {
        for (const e of events) if (e.type === 'hit') stage.hit(time, notes[e.index]!.mask);
        if (starPower.active !== stagePowered) {
          stagePowered = starPower.active;
          stage.power(stagePowered, time);
        }
        const beat = toBeats(time);
        stage.update(time, beat, director.shotAt(time, beat, stagePowered));
        if (!stageShown) showBackdrop((stageShown = true));
      }

      // The opening animation takes the whole lead-in, so the song starts when it ends.
      const intro = (at: number) => (at < 0 && session!.leadIn > 0 ? Math.min(1, Math.max(0, (at + session!.leadIn) / session!.leadIn)) : undefined);
      const powered = starPower.active;
      // The lamps and the panel on the left wait until the neck has opened and the wave over the fret buttons is done.
      const waiting = intro(time);
      element.classList.toggle('intro', waiting !== undefined && waiting < INTRO_END);
      app.highway.draw({
        judge,
        time,
        travelTime: app.settings.travelTime,
        // Paused: the fret buttons rest, whatever is held.
        held: session.paused ? 0 : heldFrets(),
        power: powered,
        isStar: starPower.visuals.isStarNote,
        intro: intro(time),
      });
      element.classList.toggle('powered', powered);
      element.classList.toggle('stopped', session.paused || judge.failed || time < 0);
      const lit = lampsLit(charge.value);
      // Star Power on: the bulbs turn cyan and show its energy, going out as it drains. Off: they show the streak, purple past 4x.
      if (powered && !wasPowered) energyAtStart = Math.max(starPower.energy.value, 0.01);
      wasPowered = powered;
      if (powered) {
        const star = starLevels(starPower.energy.value / energyAtStart);
        bulbs.set(star.row, NONE, true);
        railBulbs.set(star.rail, NONE, true);
      } else {
        bulbs.set(levelsFor('row', lit.row), lit.rowViolet, false);
        railBulbs.set(levelsFor('rail', lit.rail), lit.railViolet, false);
      }
      setText(powerHint, powered ? 'Star Power!' : judge.canActivatePower ? '' : starPower.energy.value > 0 ? `Star Power ${Math.round(starPower.energy.value * 100)}%` : '');
      const ready = !powered && !judge.failed && !session.paused && judge.canActivatePower;
      if (!ready) readySince = null;
      else readySince ??= performance.now();
      powerReady.hidden = !ready;
      powerReady.classList.toggle('compact', readySince !== null && performance.now() - readySince > READY_BANNER_MS);
      element.classList.toggle('power-ready-on', ready);
      if (ready) setText(powerKey, activationPrompt());
      setText(score, String(judge.totalScore));
      // Nothing is shown until the first bonus: 1x is just the base score.
      setText(multiplier, judge.multiplier >= 2 ? `${judge.multiplier}x` : '');
      setText(combo, String(judge.combo));
      setText(accuracy, `${judge.accuracy.toFixed(0)}%`);
      setText(center, !practice && !session.paused && session.countdown > 0 ? String(session.countdown) : '');
      meter.set(judge.meter);
      progressFill.style.width = `${session.progress * 100}%`;

      const over = judge.failed || session.finished;
      if (match && mirror) {
        share(events);
        const past = time - MIRROR_DELAY;
        for (const note of mirror.advance(past)) app.rival.flash(note.mask, past);
        for (const event of mirror.starPower.drainEvents()) if (event.type === 'activated') app.rival.surge(past);
        app.highway.dim(judge.failed);
        app.rival.dim(match.duel.remote.failed);
        mirror.combo = match.duel.remote.combo;
        if (mirror.takeMistake()) app.rival.mistake(past);
        app.rival.draw({ judge: mirror, time: past, travelTime: app.settings.travelTime, held: mirror.held, intro: intro(past), power: mirror.starPower.active, isStar: mirror.starPower.visuals.isStarNote });
        if (judge.failed) setText(center, tr('FAILED', 'FALHOU'));
        const mine: Progress = {
          hits: judge.perfect + judge.good,
          score: judge.totalScore,
          combo: judge.combo,
          perfect: judge.perfect,
          good: judge.good,
          missed: judge.missed,
          overstrums: judge.overstrums,
          maxCombo: judge.maxCombo,
          failed: judge.failed,
          done: over,
        };
        // The final report goes once, even if this player stays watching.
        if (over ? !reportedDone : time >= reportedAt + REPORT_EVERY) {
          match.duel.report(mine);
          reportedAt = time;
          reportedDone = over;
        }
        const other = match.duel.remote;
        setText(
          versus,
          match.duel.abandoned
            ? tr('Opponent left', 'O oponente saiu')
            : `${tr('Opponent', 'Oponente')} · ${other.hits} ${tr('hits', 'acertos')} · ${other.score} pts${other.failed ? ` · ${tr('FAILED', 'FALHOU')}` : ` · combo ${other.combo}`}`,
        );
        // A failed player stays and watches until the opponent is done too.
        if (session.finished || (judge.failed && (other.done || match.duel.abandoned))) {
          finished = true;
          app.show(duelResultScreen(app, match.duel, mine));
        }
      } else if (over) app.show(resultScreen(app, song, difficulty, session, practice));
    },
    action({ action, down, source, at }) {
      if (down) lastSource = source;
      if (action === 'pause') {
        if (down) togglePause();
      } else if (FRET_ACTIONS.includes(action) || action === 'power' || action === 'strumUp' || action === 'strumDown') {
        session?.handle(action, down, at);
      }
    },
    // While loading there is nothing to pause: Escape leaves.
    back() {
      if (!session) app.go.songSelect();
    },
    dispose() {
      disposed = true;
      bot?.release();
      if (stageShown) showBackdrop(false);
      app.highway.neckStyle = playerLook.neck;
      app.highway.noteStyle = playerLook.notes;
      session?.stop();
      if (!finished) match?.duel.leave();
      if (match) {
        match.duel.onFrame = () => {};
        app.highway.place(0);
        app.highway.dim(false);
        app.rival.visible = false;
      }
      window.removeEventListener('blur', autoPause);
      window.removeEventListener('gamepaddisconnected', autoPause);
      document.removeEventListener('visibilitychange', onVisibility);
    },
  };
}
