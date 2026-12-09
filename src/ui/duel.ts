import { setVolume, unlockAudio } from '../audio/engine';
import { DIFFICULTIES, type Difficulty } from '../chart/types';
import { accuracy, Duel, outcome, type Progress, type Rules } from '../net/duel';
import { inviteLink, newRoomId, type Invite } from '../net/invite';
import { connect } from '../net/room';
import { button, h } from './dom';
import type { AppContext, Screen } from './screen';

const SEARCH_TIMEOUT = 25_000;
const PRIVACY = 'Players connect directly to each other, so each one can see the other’s IP address.';

const errorText = (error: unknown) => `Could not connect: ${error instanceof Error ? error.message : String(error)}`;

function screen(app: AppContext, duel: () => Duel | null, ...children: HTMLElement[]): Screen & { leave(): void } {
  const leave = () => {
    duel()?.leave();
    history.replaceState(null, '', location.pathname + location.search);
    app.go.menu();
  };
  return {
    element: h('section', { className: 'screen panel center duel' }, ...children, button('Leave', leave)),
    back: leave,
    leave,
  };
}

/** Choose difficulty and password, then share the link. */
export function duelSetupScreen(app: AppContext): Screen {
  const difficulty = h('select', {}, ...DIFFICULTIES.map((d) => h('option', { value: d, textContent: d })));
  const password = h('input', { type: 'password', placeholder: 'empty = open room', autocomplete: 'off', maxLength: 64 });
  const status = h('p', { className: 'message', role: 'status' });
  let disposed = false;

  const create = button('Create room', () => {
    create.disabled = true;
    status.textContent = 'Connecting…';
    const invite: Invite = { room: newRoomId(), locked: password.value !== '' };
    const rules: Rules = { difficulty: difficulty.value as Difficulty, noStrum: app.settings.noStrum };
    connect(invite.room, password.value).then(
      (transport) => {
        if (disposed) return transport.leave();
        app.show(lobbyScreen(app, new Duel(transport, true, rules), inviteLink(location.href, invite)));
      },
      (error: unknown) => {
        create.disabled = false;
        status.textContent = errorText(error);
      },
    );
  });

  return {
    ...screen(
      app,
      () => null,
      h('h2', { textContent: 'Duel 1x1' }),
      h('p', { textContent: 'Demo song. Both play the same difficulty; most notes hit wins.' }),
      h('label', { className: 'row' }, h('span', { textContent: 'Difficulty' }), difficulty),
      h('label', { className: 'row' }, h('span', { textContent: 'Password' }), password),
      h('p', { className: 'hint', textContent: `Your no-strum setting applies to both players. ${PRIVACY}` }),
      create,
      status,
    ),
    dispose: () => (disposed = true),
  };
}

/** Opened from an invite link. */
export function duelJoinScreen(app: AppContext, invite: Invite): Screen {
  const password = h('input', { type: 'password', autocomplete: 'off', maxLength: 64 });
  const status = h('p', { className: 'message', role: 'status' });
  let disposed = false;

  const join = button('Join', () => {
    if (invite.locked && !password.value) {
      status.textContent = 'This room needs a password.';
      return;
    }
    join.disabled = true;
    status.textContent = 'Connecting…';
    connect(invite.room, password.value).then(
      (transport) => {
        if (disposed) return transport.leave();
        app.show(lobbyScreen(app, new Duel(transport, false)));
      },
      (error: unknown) => {
        join.disabled = false;
        status.textContent = errorText(error);
      },
    );
  });

  return {
    ...screen(
      app,
      () => null,
      h('h2', { textContent: 'Join duel' }),
      h('label', { className: 'row', hidden: !invite.locked }, h('span', { textContent: 'Password' }), password),
      h('p', { className: 'hint', textContent: PRIVACY }),
      join,
      status,
    ),
    dispose: () => (disposed = true),
  };
}

function lobbyScreen(app: AppContext, duel: Duel, link = ''): Screen {
  const demo = app.songs[0]!;
  let loaded = false;
  let disposed = false;
  const status = h('p', { className: 'message', role: 'status' });
  const rules = h('p');
  const linkBox = h('input', { type: 'text', readOnly: true, value: link, className: 'link' });
  const copy = button('Copy link', () => {
    linkBox.select();
    navigator.clipboard.writeText(link).then(
      () => (copy.textContent = 'Copied!'),
      () => (copy.textContent = 'Press Ctrl+C'),
    );
  });

  const ready = button('Ready', () => {
    // Inside the click: browsers only allow audio to start from a user gesture.
    void unlockAudio().then(() => {
      setVolume(app.settings.volume);
      duel.ready();
    });
  });

  let timedOut = false;
  const timeout = window.setTimeout(() => {
    timedOut = true;
    refresh();
  }, SEARCH_TIMEOUT);

  function refresh(): void {
    rules.textContent = duel.rules ? `${demo.name} · ${duel.rules.difficulty}${duel.rules.noStrum ? ' · no-strum' : ''}` : '';
    ready.disabled = !loaded || !duel.opponent || duel.selfReady;
    if (duel.full) status.textContent = 'This room already has two players.';
    else if (!loaded) status.textContent = 'Preparing the song…';
    else if (!duel.opponent) {
      if (duel.host) status.textContent = duel.abandoned ? 'Opponent left. Waiting for another…' : 'Waiting for your opponent…';
      else if (duel.abandoned) status.textContent = 'The host left the room.';
      else
        status.textContent = timedOut
          ? 'Host not found. Check the password and that the host is still waiting. Some networks block direct connections.'
          : 'Looking for the host…';
    } else if (duel.selfReady) status.textContent = duel.opponentReady ? 'Starting…' : 'Waiting for the opponent to be ready…';
    else status.textContent = duel.opponentReady ? 'Opponent is ready!' : 'Opponent connected. Press Ready.';
  }

  duel.onChange = refresh;
  duel.onStart = (delay) => app.go.duel(demo, duel, delay);
  demo.loadAudio().then(
    () => {
      loaded = true;
      if (!disposed) refresh();
    },
    (error: unknown) => (status.textContent = `Could not create the song: ${String(error)}`),
  );
  refresh();

  return {
    ...screen(
      app,
      () => duel,
      h('h2', { textContent: duel.host ? 'Your room' : 'Duel lobby' }),
      ...(link ? [h('p', { textContent: 'Send this link to your opponent:' }), linkBox, copy] : []),
      rules,
      status,
      ready,
    ),
    dispose() {
      disposed = true;
      window.clearTimeout(timeout);
    },
  };
}

/** Waits for the opponent to finish, then shows who won. */
export function duelResultScreen(app: AppContext, duel: Duel, self: Progress): Screen {
  const title = h('h2');
  const table = h('div', { className: 'stats' });
  const row = (label: string, mine: string, theirs: string) =>
    h('div', { className: 'row' }, h('strong', { textContent: mine }), h('span', { textContent: label }), h('strong', { textContent: theirs }));
  const failed = (p: Progress) => (p.failed ? 'failed' : p.done ? 'finished' : 'playing');

  function refresh(): void {
    const other = duel.remote;
    const over = other.done || duel.abandoned;
    const result = outcome(self, other);
    title.textContent = !over
      ? 'Opponent still playing…'
      : !other.done
        ? 'Opponent left'
        : result === 'win'
          ? 'You win!'
          : result === 'lose'
            ? 'You lose'
            : 'Draw';
    title.className = other.done && result === 'lose' ? 'failed' : '';
    table.replaceChildren(
      row('', 'YOU', 'THEM'),
      row('Notes hit', String(self.hits), String(other.hits)),
      row('Accuracy', `${accuracy(self).toFixed(1)}%`, `${accuracy(other).toFixed(1)}%`),
      row('Score', String(self.score), String(other.score)),
      row('Perfect', String(self.perfect), String(other.perfect)),
      row('Good', String(self.good), String(other.good)),
      row('Miss', String(self.missed), String(other.missed)),
      row('Overstrums', String(self.overstrums), String(other.overstrums)),
      row('Best combo', String(self.maxCombo), String(other.maxCombo)),
      row('Status', failed(self), failed(other)),
    );
  }

  duel.onChange = refresh;
  refresh();
  return screen(app, () => duel, title, table);
}
