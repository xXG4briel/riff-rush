import type { ActionEvent } from '../input/input';
import { connectedPads } from '../input/input';
import {
  ACTION_LABELS,
  ACTIONS,
  copyKeyboardMapping,
  DEFAULT_GAMEPAD_MAPPING,
  DEFAULT_KEYBOARD_MAPPING,
  describeBinding,
  describeKeys,
  detectBinding,
  FRET_ACTIONS,
  isActive,
  rebindKey,
  rebindPad,
  sameBinding,
  type Action,
  type Binding,
  type PadState,
} from '../input/mapping';
import { LANE_COLORS } from '../render/highway';
import { button, h } from './dom';
import type { AppContext, Screen } from './screen';
import { tr } from '../i18n';

const snapshot = (pad: Gamepad): PadState => ({
  buttons: pad.buttons.map((b) => ({ pressed: b.pressed })),
  axes: [...pad.axes],
});

const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

type Device = 'pad' | 'key';

const fretColorNames = () => [tr('Green', 'Verde'), tr('Red', 'Vermelho'), tr('Yellow', 'Amarelo'), tr('Blue', 'Azul'), tr('Orange', 'Laranja')];

/**
 * Shows every action lighting up live and lets the player rebind each one,
 * on the gamepad (click, then press the button) or the keyboard (click, then press the key).
 */
export function controllerScreen(app: AppContext): Screen {
  let waiting: { action: Action; device: Device } | null = null;
  let baselines = new Map<number, PadState>();
  let candidate: Binding | null = null;
  /** A control just bound stays ignored until released, so it does not also press the focused button. */
  let settling: Binding | null = null;
  const held = new Set<Action>();
  /** Each pad's resting axes, so triggers resting at -1 are not listed as pressed. */
  const rest = new Map<number, number[]>();

  const status = h('p', { role: 'status', className: 'pad-status' });
  const raw = h('p', { className: 'pad-raw' });
  const lights = new Map<Action, HTMLElement>();
  const rows = new Map<Action, HTMLElement>();
  const padCells = new Map<Action, HTMLButtonElement>();
  const keyCells = new Map<Action, HTMLButtonElement>();

  const standard = () => connectedPads().some((pad) => pad.mapping === 'standard');

  const refresh = () => {
    const named = standard();
    for (const action of ACTIONS) {
      const listening = waiting?.action === action;
      const pad = padCells.get(action)!;
      const key = keyCells.get(action)!;
      pad.textContent = listening && waiting!.device === 'pad' ? tr('Press a button…', 'Aperte um botão…') : describeBinding(app.settings.gamepad[action], named);
      key.textContent = listening && waiting!.device === 'key' ? tr('Press a key…', 'Aperte uma tecla…') : describeKeys(app.settings.keyboard[action]);
      pad.classList.toggle('listening', listening && waiting!.device === 'pad');
      key.classList.toggle('listening', listening && waiting!.device === 'key');
    }
  };

  const listen = (action: Action, device: Device) => {
    waiting = { action, device };
    candidate = null;
    baselines = new Map(connectedPads().map((pad) => [pad.index, snapshot(pad)]));
    refresh();
  };

  const stopListening = () => {
    waiting = null;
    refresh();
  };

  // Keys are caught before the game's input sees them, so the key being bound does not also navigate.
  const onKey = (event: KeyboardEvent) => {
    if (waiting?.device !== 'key') return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat) return;
    if (event.code !== 'Escape') {
      app.settings.keyboard = rebindKey(app.settings.keyboard, waiting.action, event.code);
      app.save();
    }
    stopListening();
  };
  window.addEventListener('keydown', onKey, true);

  // Live preview: the five frets, then strum, Star Power and pause.
  const light = (action: Action, label: string, color?: number) => {
    const element = h('div', { className: `pad-light${color === undefined ? ' small' : ''}` }, h('span', { textContent: label }));
    if (color !== undefined) element.style.setProperty('--lane', css(color));
    lights.set(action, element);
    return element;
  };
  const preview = h(
    'div',
    { className: 'pad-preview' },
    h('div', { className: 'pad-frets' }, ...FRET_ACTIONS.map((action, lane) => light(action, fretColorNames()[lane]!, LANE_COLORS[lane]))),
    h('div', { className: 'pad-extras' }, light('strumUp', tr('Strum ↑', 'Palheta ↑')), light('strumDown', tr('Strum ↓', 'Palheta ↓')), light('power', 'Star Power'), light('pause', tr('Pause', 'Pausa'))),
  );

  const table = h(
    'div',
    { className: 'pad-table' },
    h('div', { className: 'pad-row head' }, h('span', { textContent: tr('Action', 'Ação') }), h('span', { textContent: tr('Controller', 'Controle') }), h('span', { textContent: tr('Keyboard', 'Teclado') })),
    ...ACTIONS.map((action) => {
      const pad = button('', () => listen(action, 'pad'));
      const key = button('', () => listen(action, 'key'));
      padCells.set(action, pad);
      keyCells.set(action, key);
      const lane = FRET_ACTIONS.indexOf(action);
      const dot = h('i', { className: 'pad-dot' });
      if (lane >= 0) dot.style.background = css(LANE_COLORS[lane]!);
      const row = h('div', { className: 'pad-row' }, h('span', {}, dot, ACTION_LABELS[action]), pad, key);
      rows.set(action, row);
      return row;
    }),
  );
  refresh();

  const describeRaw = (pads: Gamepad[]): string => {
    const parts: string[] = [];
    for (const pad of pads) {
      if (!rest.has(pad.index)) rest.set(pad.index, [...pad.axes]);
      const resting = rest.get(pad.index)!;
      pad.buttons.forEach((b, i) => {
        if (b.pressed) parts.push(describeBinding({ type: 'button', index: i }, pad.mapping === 'standard'));
      });
      pad.axes.forEach((value, i) => {
        if (Math.abs(value - (resting[i] ?? 0)) > 0.3) parts.push(`${tr('Axis', 'Eixo')} ${i} (${value > 0 ? '+' : ''}${value.toFixed(2)})`);
      });
    }
    return parts.length > 0 ? `${tr('Pressed', 'Apertado')}: ${parts.join(' · ')}` : tr('Press anything on the controller to see it here.', 'Aperte qualquer coisa no controle para ver aqui.');
  };

  let lastNamed = standard();

  return {
    element: h(
      'section',
      { className: 'screen panel controller' },
      h('h2', { textContent: tr('Controller', 'Controle') }),
      status,
      preview,
      raw,
      h('p', { className: 'hint', textContent: tr(
        'Click a cell (or move to it with strum and press Start), then press the button or key for that action. Esc cancels. Frets here only light up, they never navigate.',
        'Clique numa célula (ou vá até ela com a palhetada e aperte Start) e depois aperte o botão ou a tecla dessa ação. Esc cancela. Aqui os trastes só acendem, não navegam.',
      ) }),
      table,
      h(
        'div',
        { className: 'buttons' },
        button(tr('Reset controller', 'Restaurar controle'), () => {
          app.settings.gamepad = { ...DEFAULT_GAMEPAD_MAPPING };
          app.save();
          stopListening();
        }),
        button(tr('Reset keyboard', 'Restaurar teclado'), () => {
          app.settings.keyboard = copyKeyboardMapping(DEFAULT_KEYBOARD_MAPPING);
          app.save();
          stopListening();
        }),
        button(tr('Back', 'Voltar'), () => app.go.settings(), 'back'),
      ),
    ),
    frame() {
      const pads = connectedPads();
      const text = pads.length > 0 ? `${tr('Detected', 'Detectado')}: ${pads.map((p) => p.id).join(', ')}` : tr('No controller detected. Press any button on it to wake it up.', 'Nenhum controle detectado. Aperte qualquer botão nele para acordá-lo.');
      if (status.textContent !== text) status.textContent = text;
      const rawText = describeRaw(pads);
      if (raw.textContent !== rawText) raw.textContent = rawText;
      // Names appear once a standard-layout pad shows up.
      const named = standard();
      if (named !== lastNamed) {
        lastNamed = named;
        refresh();
      }

      for (const action of ACTIONS) {
        const on = held.has(action);
        lights.get(action)!.classList.toggle('on', on);
        rows.get(action)!.classList.toggle('on', on);
      }

      if (settling && !pads.some((pad) => isActive(settling!, pad))) settling = null;
      if (waiting?.device !== 'pad') return;

      for (const pad of pads) {
        const baseline = baselines.get(pad.index);
        if (!baseline) {
          baselines.set(pad.index, { buttons: [], axes: [...pad.axes] });
          continue;
        }
        const binding = detectBinding(baseline, snapshot(pad));
        if (!binding) continue;
        // Wait for two equal readings so analog axes are not captured mid-travel.
        if (candidate && sameBinding(candidate, binding)) {
          app.settings.gamepad = rebindPad(app.settings.gamepad, waiting.action, binding);
          app.save();
          settling = binding;
          stopListening();
        }
        candidate = binding;
        return;
      }
    },
    action(event: ActionEvent) {
      if (event.down) held.add(event.action);
      else held.delete(event.action);
      // While binding, or until the control just bound is let go, presses only light the preview.
      if (waiting || (settling && event.source === 'pad')) return;
      if (event.source !== 'pad' || !event.down) return;
      // Frets are being tested here, so they never navigate: strum moves the focus and Start picks.
      if (event.action === 'strumUp' || event.action === 'strumDown') app.navigate(event);
      else if (event.action === 'pause') {
        const focused = document.activeElement;
        if (focused instanceof HTMLButtonElement && focused.closest('.controller')) focused.click();
      }
    },
    back() {
      if (!waiting) return app.go.settings();
      stopListening();
    },
    dispose() {
      window.removeEventListener('keydown', onKey, true);
    },
  };
}
