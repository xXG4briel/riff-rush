import '@fontsource/oswald/latin-400.css';
import '@fontsource/oswald/latin-500.css';
import '@fontsource/oswald/latin-700.css';
import { Application } from 'pixi.js';
import './style.css';
import { Input, type ActionEvent } from './input/input';
import { FRET_ACTIONS } from './input/mapping';
import { Highway } from './render/highway';
import { loadSettings, saveSettings } from './settings';
import { setLanguage, tr } from './i18n';
import { parseInvite } from './net/invite';
import { filesFromDrop } from './songs/library';
import { loadStoredSongs } from './songs/store';
import { calibrationScreen } from './ui/calibration';
import { controllerScreen } from './ui/controller';
import { h } from './ui/dom';
import { duelJoinScreen, duelSetupScreen } from './ui/duel';
import { gameScreen } from './ui/game';
import { autoplayRequested } from './game/autoplay';
import { Tutorial, tutorialDone } from './ui/tutorial';
import { addSongs, applyStyles, menuScreen, playScreen, settingsScreen, songSelectScreen } from './ui/menus';
import { header } from './ui/header';
import type { Theme } from './settings';
import type { AppContext, Screen } from './ui/screen';

async function main(): Promise<void> {
  const stage = document.getElementById('stage')!;
  const ui = document.getElementById('ui')!;

  const pixi = new Application();
  await pixi.init({
    preference: 'webgl',
    resizeTo: window,
    antialias: true,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio, 2),
    // See-through, so the band on stage (#backdrop) shows behind the highway; the page itself is dark.
    backgroundAlpha: 0,
  });
  stage.append(pixi.canvas);
  const settings = loadSettings();
  setLanguage(settings.language);
  applyTheme(settings.theme);
  // Shown by CSS only on a phone held upright.
  const rotateText = () => tr('Turn your phone sideways to play', 'Vire o celular de lado para jogar');
  const rotate = h('p', { textContent: rotateText() });
  document.body.append(h('div', { className: 'rotate', role: 'status' }, h('div', { className: 'rotate-icon', textContent: '⟳' }), rotate));
  const input = new Input(() => settings.gamepad, () => settings.keyboard);
  const held = new Set<string>();
  let screen: Screen | null = null;
  /** Builds the screen on display again (menus only), so a language change shows at once. */
  let rebuild: (() => void) | null = null;
  let nextRebuild: (() => void) | null = null;
  /** Opens a menu screen and remembers how to build it again. */
  const route = (open: () => void) => {
    nextRebuild = open;
    open();
  };
  let inGame = false;
  const highway = new Highway(pixi);
  const rival = new Highway(pixi);
  rival.visible = false;

  const app: AppContext = {
    settings,
    save: () => saveSettings(settings),
    input,
    highway,
    rival,
    // Songs saved on earlier visits; files the player adds join them.
    songs: await loadStoredSongs(),
    navigate: (event) => navigate(event),
    setLanguage: (language) => {
      settings.language = language;
      saveSettings(settings);
      setLanguage(language);
      rotate.textContent = rotateText();
      top.refresh();
      // Duels and songs keep going: their texts change on the next screen.
      rebuild?.();
    },
    setTheme: (theme) => {
      settings.theme = theme;
      saveSettings(settings);
      applyTheme(theme);
    },
    startTutorial: () => {
      tutorial.start();
      app.go.menu();
    },
    heldFrets: () => FRET_ACTIONS.reduce((mask, action, lane) => (held.has(action) ? mask | (1 << lane) : mask), 0),
    show(next) {
      screen?.dispose?.();
      screen = next;
      rebuild = nextRebuild;
      nextRebuild = null;
      inGame = next.element.classList.contains('game');
      // The rotate prompt is only needed while playing: menus work upright.
      document.body.classList.toggle('playing', inGame);
      // Screens that capture keys turn this on themselves.
      if (!inGame) input.capture = false;
      ui.replaceChildren(next.element);
    },
    go: {
      menu: () => route(() => app.show(menuScreen(app))),
      play: () => route(() => app.show(playScreen(app))),
      songSelect: (message, practice) => route(() => app.show(songSelectScreen(app, message, practice))),
      settings: () => route(() => app.show(settingsScreen(app))),
      calibration: () => route(() => app.show(calibrationScreen(app))),
      controller: () => route(() => app.show(controllerScreen(app))),
      game: (song, difficulty, practice) => app.show(gameScreen(app, song, difficulty, undefined, practice)),
      duelSetup: () => app.show(duelSetupScreen(app)),
      duel: (song, duel, leadIn) => app.show(gameScreen(app, song, duel.rules!.difficulty, { duel, leadIn })),
    },
  };

  /** Lets a gamepad or guitar drive the menus: strum moves, green selects, red goes back. */
  function navigate({ action, down, source }: ActionEvent): void {
    if (!down || source !== 'pad') return;
    // Only buttons on screen: narrow layouts hide one of the song select panes.
    const buttons = [...ui.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')].filter((b) => b.getClientRects().length > 0);
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (action === 'strumDown') buttons[(index + 1) % buttons.length]?.focus();
    else if (action === 'strumUp') buttons[index <= 0 ? buttons.length - 1 : index - 1]?.focus();
    else if (action === 'green') buttons[index]?.click();
    else if (action === 'red') screen?.back?.();
  }

  input.subscribe((event) => {
    if (event.down) held.add(event.action);
    else held.delete(event.action);

    if (event.action === 'pause' && event.down && event.source === 'key' && !inGame) screen?.back?.();
    else if (screen?.action) {
      // During a game, Escape only reaches back() while the song is still loading.
      if (inGame && event.action === 'pause' && event.down) screen.back?.();
      screen.action(event);
    } else navigate(event);
  });

  window.addEventListener('dragover', (event) => event.preventDefault());
  window.addEventListener('drop', (event) => {
    event.preventDefault();
    // Not during a duel, which would be left hanging.
    if (!inGame && !ui.querySelector('.duel') && event.dataTransfer) void addSongs(app, filesFromDrop(event.dataTransfer));
  });

  const openInvite = () => {
    const invite = parseInvite(location.hash);
    if (invite && !inGame && !ui.querySelector('.duel')) app.show(duelJoinScreen(app, invite));
  };
  window.addEventListener('hashchange', openInvite);
  applyStyles(app);
  const top = header(app);
  document.body.prepend(top.element);
  const tutorial = new Tutorial(app);
  app.go.menu();
  openInvite();
  // First visit with an empty library: walk the player to their first song.
  if (!tutorialDone() && app.songs.length === 0 && !parseInvite(location.hash)) tutorial.start();

  // Frame-rate readout in the top-left corner: average FPS and the slowest frame of the last half second.
  // Shown while playing, and on every screen in test mode (`?test`, or the `?autoplay` bot).
  const testMode = new URLSearchParams(location.search).has('test') || autoplayRequested();
  const fps = h('div', { className: 'fps', ariaHidden: 'true', hidden: true });
  document.body.append(fps);
  let fpsFrames = 0;
  let fpsSince = performance.now();
  let fpsLast = fpsSince;
  let fpsWorst = 0;

  pixi.ticker.add(() => {
    const now = performance.now();
    fpsWorst = Math.max(fpsWorst, now - fpsLast);
    fpsLast = now;
    fpsFrames++;
    const showFps = inGame || testMode;
    if (fps.hidden === showFps) fps.hidden = !showFps;
    if (now - fpsSince >= 500) {
      const rate = (fpsFrames * 1000) / (now - fpsSince);
      fps.textContent = `${Math.round(rate)} FPS · max ${fpsWorst.toFixed(1)} ms`;
      fps.dataset.level = rate >= 55 ? 'good' : rate >= 30 ? 'ok' : 'bad';
      fpsFrames = 0;
      fpsSince = now;
      fpsWorst = 0;
    }
    input.poll();
    if (!inGame) app.highway.draw(null);
    screen?.frame?.();
    tutorial.frame();
  });
}

/** Dark or light menus; read by the CSS from <html data-theme>. */
function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f4f1fa' : '#0b0414');
}

main().catch((error: unknown) => {
  console.error(error);
  document.getElementById('ui')!.replaceChildren(
    h('p', { className: 'screen panel', textContent: tr(`RIFF RUSH could not start. WebGL is required. (${String(error)})`, `O RIFF RUSH não conseguiu iniciar. É preciso WebGL. (${String(error)})`) }),
  );
});
