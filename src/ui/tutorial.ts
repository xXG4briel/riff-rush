// First-visit walkthrough: an arrow and a speech bubble point at the next thing to
// click (Play → add an MP3 → pick a difficulty), then a short tip on how to play.
// It reads the screen as it is each frame, so it follows the player wherever they go
// and never needs the screens to know about it.
import { describeKey, describeKeys, FRET_ACTIONS } from '../input/mapping';
import { h } from './dom';
import { isTouchDevice } from './touchpad';
import type { AppContext } from './screen';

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

const byText = (root: ParentNode, selector: string, text: string) =>
  [...root.querySelectorAll<HTMLElement>(selector)].find((b) => b.textContent?.trim().toLowerCase() === text.toLowerCase());

export class Tutorial {
  private active = false;
  private gameSince: number | null = null;
  /** Library size when the tutorial began: it moves on once the player has added a song. */
  private songsAtStart = 0;
  private readonly ring = h('div', { className: 'tutor-ring' });
  private readonly arrow = h('div', { className: 'tutor-arrow', textContent: '▼' });
  private readonly text = h('p');
  private readonly bubble = h(
    'div',
    { className: 'tutor-bubble', role: 'status' },
    h('strong', { textContent: 'Tutorial' }),
    this.text,
  );
  private readonly root = h('div', { className: 'tutor', hidden: true }, this.ring, this.arrow, this.bubble);

  constructor(private readonly app: AppContext) {
    const skip = h('button', { type: 'button', className: 'subtle', textContent: 'Pular tutorial', onclick: () => this.finish() });
    this.bubble.append(skip);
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
      const strum = this.app.settings.noStrum ? '' : touch ? ' e toque em STRUM' : ` e palhete com ${describeKeys([...keys.strumDown, ...keys.strumUp])}`;
      const frets = touch ? 'toque no botão da mesma cor' : `aperte a tecla da mesma cor (${FRET_ACTIONS.map((a) => describeKey(keys[a][0]!)).join(' ')})`;
      return { target: null, text: `As notas descem pelo braço da guitarra. Quando uma chegar na linha lá embaixo, ${frets}${strum}. Segure as notas longas até o rastro acabar. Esc pausa.` };
    }
    // Back from a song before the tip ran out: that counts as done.
    if (this.gameSince !== null) {
      this.finish();
      return null;
    }

    if (ui.querySelector('.menu')) {
      return { target: byText(ui, '.menu-buttons button', 'Play') ?? null, text: 'Bem-vindo ao RIFF RUSH! Clique em PLAY para escolher uma música.' };
    }

    const select = ui.querySelector<HTMLElement>('.song-select');
    if (select) {
      const loading = select.querySelector<HTMLElement>('.loading');
      if (loading && !loading.hidden) return { target: loading, text: 'Lendo a sua música e criando as notas… leva alguns segundos.' };
      if (this.app.songs.length <= this.songsAtStart) {
        const choose = byText(select, '.drop button', 'Choose files');
        const where = touch ? 'aparelho' : 'computador';
        const drag = touch ? '' : ' (ou arraste o arquivo para esta página)';
        return { target: choose ?? null, text: `Clique em CHOOSE FILES e escolha um MP3 do seu ${where}${drag}. As notas são criadas automaticamente, e nada sai do seu ${where}.` };
      }
      const level = select.querySelector<HTMLButtonElement>('.detail .level:not(:disabled)');
      if (visible(level)) return { target: level, text: `Sua música está pronta! Escolha uma dificuldade para começar. ${level.textContent?.startsWith('Easy') ? 'EASY (fácil) é ótimo para a primeira vez.' : ''}`.trim() };
      const row = select.querySelector<HTMLElement>('.song-row[aria-pressed="true"]') ?? select.querySelector<HTMLElement>('.song-row');
      return { target: visible(row) ? row : null, text: 'Clique na sua música para abri-la.' };
    }

    // Settings, calibration and the like: lead the way back.
    const back = byText(ui, 'button', 'Back');
    return { target: visible(back) ? back : null, text: 'Volte ao menu (BACK) para continuar o tutorial.' };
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
