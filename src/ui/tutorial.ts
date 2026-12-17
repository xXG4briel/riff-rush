// First-visit walkthrough: an arrow and a speech bubble point at the next thing to
// click (Play → add an MP3 → pick a difficulty), then a short tip on how to play.
// It reads the screen as it is each frame, so it follows the player wherever they go
// and never needs the screens to know about it.
import { describeKey, describeKeys, FRET_ACTIONS } from '../input/mapping';
import { h } from './dom';
import { isTouchDevice } from './touchpad';
import type { AppContext } from './screen';
import { tr } from '../i18n';

const KEY = 'riff-rush:tutorial-done';
/** How long the how-to-play tip stays up once a song starts, in milliseconds. */
const GAME_TIP_MS = 9000;

interface Step {
  /** What the arrow points at; none shows only the bubble, centred near the top. */
  target: HTMLElement | null;
  text: string;
}

export function tutorialDone(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

function markDone(): void {
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    // Storage blocked: the tutorial shows again next visit.
  }
}

const visible = (element: HTMLElement | null | undefined): element is HTMLElement => !!element && element.getClientRects().length > 0;


export class Tutorial {
  private active = false;
  private gameSince: number | null = null;
  /** Library size when the tutorial began: it moves on once the player has added a song. */
  private songsAtStart = 0;
  private readonly ring = h('div', { className: 'tutor-ring' });
  private readonly arrow = h('div', { className: 'tutor-arrow', textContent: '▼' });
  private readonly text = h('p');
  private readonly skip = h('button', { type: 'button', className: 'subtle', onclick: () => this.finish() });
  private readonly bubble = h(
    'div',
    { className: 'tutor-bubble', role: 'status' },
    h('strong', { textContent: 'Tutorial' }),
    this.text,
  );
  private readonly root = h('div', { className: 'tutor', hidden: true }, this.ring, this.arrow, this.bubble);

  constructor(private readonly app: AppContext) {
    this.bubble.append(this.skip);
    document.body.append(this.root);
  }

  start(): void {
    this.active = true;
    this.gameSince = null;
    this.songsAtStart = this.app.songs.length;
  }

  finish(): void {
    this.active = false;
    this.root.hidden = true;
    markDone();
  }

  /** Called every animation frame. */
  frame(): void {
    if (!this.active) return;
    const step = this.step();
    if (!step) {
      this.root.hidden = true;
      return;
    }
    this.root.hidden = false;
    this.text.textContent = step.text;
    // The language can change on the menu while the tutorial runs.
    this.skip.textContent = tr('Skip tutorial', 'Pular tutorial');
    this.place(step.target);
  }

  /** Works out from the screen on display what the player should do next. */
  private step(): Step | null {
    const ui = document.getElementById('ui')!;
    const touch = isTouchDevice();

    const game = ui.querySelector<HTMLElement>('.game');
    if (game) {
      // A duel is not the place for a walkthrough.
      if (game.classList.contains('split')) return null;
      this.gameSince ??= performance.now();
      if (performance.now() - this.gameSince > GAME_TIP_MS) {
        this.finish();
        return null;
      }
      if (visible(game.querySelector<HTMLElement>('.pause'))) return null;
      const keys = this.app.settings.keyboard;
      const strumKeys = describeKeys([...keys.strumDown, ...keys.strumUp]);
      const strum = this.app.settings.noStrum ? '' : touch ? tr(' and tap STRUM', ' e toque em STRUM') : tr(` and strum with ${strumKeys}`, ` e palhete com ${strumKeys}`);
      const fretKeys = FRET_ACTIONS.map((a) => describeKey(keys[a][0]!)).join(' ');
      const frets = touch ? tr('tap the button of the same colour', 'toque no botão da mesma cor') : tr(`press the key of the same colour (${fretKeys})`, `aperte a tecla da mesma cor (${fretKeys})`);
      return {
        target: null,
        text: tr(
          `Notes come down the guitar neck. When one reaches the line at the bottom, ${frets}${strum}. Hold long notes until their trail ends. Esc pauses.`,
          `As notas descem pelo braço da guitarra. Quando uma chegar na linha lá embaixo, ${frets}${strum}. Segure as notas longas até o rastro acabar. Esc pausa.`,
        ),
      };
    }
    // Back from a song before the tip ran out: that counts as done.
    if (this.gameSince !== null) {
      this.finish();
      return null;
    }

    if (ui.querySelector('.menu')) {
      return {
        target: ui.querySelector<HTMLElement>('.menu-buttons .play'),
        text: tr('Welcome to RIFF RUSH! Click PLAY to pick a song.', 'Bem-vindo ao RIFF RUSH! Clique em JOGAR para escolher uma música.'),
      };
    }

    if (ui.querySelector('.play-menu')) {
      return {
        target: ui.querySelector<HTMLElement>('.mode-buttons .solo'),
        text: tr('Click SOLO to pick a song and play it.', 'Clique em SOLO para escolher uma música e tocar.'),
      };
    }

    const select = ui.querySelector<HTMLElement>('.song-select');
    if (select) {
      const loading = select.querySelector<HTMLElement>('.loading');
      if (loading && !loading.hidden) return { target: loading, text: tr('Reading your music and building the notes… it takes a few seconds.', 'Lendo a sua música e criando as notas… leva alguns segundos.') };
      if (this.app.songs.length <= this.songsAtStart) {
        const choose = select.querySelector<HTMLElement>('.drop .choose-files');
        const text = touch
          ? tr(
              'Tap CHOOSE FILES and pick an MP3 from your device. The notes are made automatically, and nothing leaves your device.',
              'Toque em ESCOLHER ARQUIVOS e escolha um MP3 do seu aparelho. As notas são criadas automaticamente, e nada sai do seu aparelho.',
            )
          : tr(
              'Click CHOOSE FILES and pick an MP3 from your computer (or drag the file onto this page). The notes are made automatically, and nothing leaves your computer.',
              'Clique em ESCOLHER ARQUIVOS e escolha um MP3 do seu computador (ou arraste o arquivo para esta página). As notas são criadas automaticamente, e nada sai do seu computador.',
            );
        return { target: choose, text };
      }
      const level = select.querySelector<HTMLButtonElement>('.detail .level:not(:disabled)');
      if (visible(level)) {
        const easy = level.dataset.difficulty === 'Easy' ? tr(' EASY is great for a first time.', ' FÁCIL é ótimo para a primeira vez.') : '';
        return { target: level, text: tr('Your song is ready! Pick a difficulty to start.', 'Sua música está pronta! Escolha uma dificuldade para começar.') + easy };
      }
      const row = select.querySelector<HTMLElement>('.song-row[aria-pressed="true"]') ?? select.querySelector<HTMLElement>('.song-row');
      return { target: visible(row) ? row : null, text: tr('Click your song to open it.', 'Clique na sua música para abri-la.') };
    }

    // Settings, calibration and the like: lead the way back.
    const back = ui.querySelector<HTMLElement>('button.back');
    return { target: visible(back) ? back : null, text: tr('Go back to the menu (BACK) to continue the tutorial.', 'Volte ao menu (VOLTAR) para continuar o tutorial.') };
  }

  /** Rings the target and puts the bubble beside it (right, left, above, then below), with the arrow between. */
  private place(target: HTMLElement | null): void {
    const show = visible(target);
    this.ring.hidden = !show;
    this.arrow.hidden = !show;
    const b = this.bubble.getBoundingClientRect();
    const margin = 12;
    const arrow = 36;
    const gap = 8;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const clamp = (v: number, max: number) => Math.min(max - margin, Math.max(margin, v));
    if (!show) {
      this.bubble.style.left = `${Math.max(margin, (W - b.width) / 2)}px`;
      this.bubble.style.top = `${margin + 24}px`;
      return;
    }
    const r = target.getBoundingClientRect();
    Object.assign(this.ring.style, { left: `${r.left - 6}px`, top: `${r.top - 6}px`, width: `${r.width + 12}px`, height: `${r.height + 12}px` });
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const reach = arrow + gap * 2;

    // Each side: whether the bubble fits there, and where the arrow and bubble go.
    const sides = [
      { dir: 'left', fits: W - r.right - reach - b.width > margin, ax: r.right + gap, ay: cy - arrow / 2, bx: r.right + reach, by: cy - b.height / 2 },
      { dir: 'right', fits: r.left - reach - b.width > margin, ax: r.left - gap - arrow, ay: cy - arrow / 2, bx: r.left - reach - b.width, by: cy - b.height / 2 },
      { dir: 'down', fits: r.top - reach - b.height > margin, ax: cx - arrow / 2, ay: r.top - gap - arrow, bx: cx - b.width / 2, by: r.top - reach - b.height },
      { dir: 'up', fits: true, ax: cx - arrow / 2, ay: r.bottom + gap, bx: cx - b.width / 2, by: r.bottom + reach },
    ];
    const side = sides.find((s) => s.fits)!;
    this.arrow.dataset.dir = side.dir;
    this.arrow.style.left = `${side.ax}px`;
    this.arrow.style.top = `${side.ay}px`;
    this.bubble.style.left = `${clamp(side.bx, W - b.width)}px`;
    this.bubble.style.top = `${clamp(side.by, H - b.height)}px`;
  }
}
