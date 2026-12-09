import { connectedPads } from '../input/input';
import {
  ACTION_LABELS,
  ACTIONS,
  DEFAULT_GAMEPAD_MAPPING,
  describeBinding,
  detectBinding,
  sameBinding,
  type Action,
  type Binding,
  type PadState,
} from '../input/mapping';
import { button, h } from './dom';
import type { AppContext, Screen } from './screen';

const snapshot = (pad: Gamepad): PadState => ({
  buttons: pad.buttons.map((b) => ({ pressed: b.pressed })),
  axes: [...pad.axes],
});

export function controllerScreen(app: AppContext): Screen {
  let waiting: Action | null = null;
  let baselines = new Map<number, PadState>();
  let candidate: Binding | null = null;

  const status = h('p', { role: 'status' });
  const cells = new Map<Action, HTMLButtonElement>();

  const refresh = () => {
    for (const [action, cell] of cells) {
      cell.textContent = action === waiting ? 'Press a button…' : describeBinding(app.settings.gamepad[action]);
    }
  };

  const listen = (action: Action) => {
    waiting = action;
    candidate = null;
    baselines = new Map(connectedPads().map((pad) => [pad.index, snapshot(pad)]));
    refresh();
  };

  const assign = (action: Action, binding: Binding) => {
    const mapping = app.settings.gamepad;
    // A control drives one action only: swap with whoever had it.
    for (const other of ACTIONS) if (other !== action && sameBinding(mapping[other], binding)) mapping[other] = mapping[action];
    mapping[action] = binding;
    app.save();
  };

  const rows = ACTIONS.map((action) => {
    const cell = button('', () => listen(action));
    cells.set(action, cell);
    return h('div', { className: 'row' }, h('span', { textContent: ACTION_LABELS[action] }), cell);
  });
  refresh();

  return {
    element: h(
      'section',
      { className: 'screen panel' },
      h('h2', { textContent: 'Controller' }),
      status,
      h('p', { className: 'hint', textContent: 'Click an action, then press the button on your gamepad or guitar. Esc cancels.' }),
      ...rows,
      h(
        'div',
        { className: 'buttons' },
        button('Reset defaults', () => {
          app.settings.gamepad = { ...DEFAULT_GAMEPAD_MAPPING };
          app.save();
          waiting = null;
          refresh();
        }),
        button('Back', () => app.go.menu()),
      ),
    ),
    frame() {
      const pads = connectedPads();
      const text = pads.length > 0 ? `Detected: ${pads.map((p) => p.id).join(', ')}` : 'No controller detected. Press any button on it.';
      if (status.textContent !== text) status.textContent = text;
      if (!waiting) return;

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
          assign(waiting, binding);
          waiting = null;
          refresh();
        }
        candidate = binding;
        return;
      }
    },
    action() {},
    back() {
      if (!waiting) return app.go.menu();
      waiting = null;
      refresh();
    },
  };
}
