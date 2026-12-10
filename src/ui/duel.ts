import { setVolume, unlockAudio } from '../audio/engine';
import { DIFFICULTIES, type Difficulty } from '../chart/types';
import { accuracy, chartHash, Duel, outcome, type Progress, type Rules, type SongRef } from '../net/duel';
import { inviteLink, newRoomId, type Invite } from '../net/invite';
import { connect } from '../net/room';
import { packSong, unpackSong } from '../net/songpack';
import { applause } from '../audio/applause';
import { filesFromInput, loadSongs, receivedSong, type Song } from '../songs/library';
import { addToLibrary } from '../songs/store';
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

/** What a guest must own to play the host's pick. */
export function songRef(song: Song, difficulty: Difficulty): SongRef {
  return {
    name: song.name,
    artist: song.artist,
    hash: chartHash(song.chart.tracks[difficulty] ?? []),
    ...(song.audioFile && { size: song.audioFile.size }),
  };
}

/** The guest's own copy of the song, matched by its notes and not by its name. */
function findSong(app: AppContext, { difficulty, song }: Rules): Song | undefined {
  return app.songs.find((s) => chartHash(s.chart.tracks[difficulty] ?? []) === song.hash);
}

/** Choose song, difficulty and password, then share the link. */
export function duelSetupScreen(app: AppContext): Screen {
  // Hosting needs a song: there is no built-in one.
  if (app.songs.length === 0) {
    return screen(
      app,
      () => null,
      h('h2', { textContent: 'Duel 1x1' }),
      h('p', { textContent: 'Add a song first: you pick the song and your opponent gets it from your browser.' }),
      h('div', { className: 'buttons' }, button('Add music', () => app.go.songSelect())),
    );
  }
  const song = h('select', {}, ...app.songs.map((s, i) => h('option', { value: String(i), textContent: `${s.name} — ${s.artist}` })));
  const difficulty = h('select');
  const chosen = () => app.songs[Number(song.value)] ?? app.songs[0]!;
  // Only the difficulties the chosen song has.
  const fillDifficulties = () => {
    const available = DIFFICULTIES.filter((d) => chosen().chart.tracks[d]?.length);
    difficulty.replaceChildren(...available.map((d) => h('option', { value: d, textContent: d })));
  };
  song.onchange = fillDifficulties;
  fillDifficulties();
  const password = h('input', { type: 'password', placeholder: 'empty = open room', autocomplete: 'off', maxLength: 64 });
  const status = h('p', { className: 'message', role: 'status' });
  let disposed = false;

  const create = button('Create room', () => {
    create.disabled = true;
    status.textContent = 'Connecting…';
    const invite: Invite = { room: newRoomId(), locked: password.value !== '' };
    const level = difficulty.value as Difficulty;
    const rules: Rules = { song: songRef(chosen(), level), difficulty: level, noStrum: app.settings.noStrum };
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
      h('p', { textContent: 'You pick the song. Both play the same difficulty; most notes hit wins.' }),
      h('label', { className: 'row' }, h('span', { textContent: 'Song' }), song),
      h('label', { className: 'row' }, h('span', { textContent: 'Difficulty' }), difficulty),
      h('label', { className: 'row' }, h('span', { textContent: 'Password' }), password),
      h('p', { className: 'hint', textContent: `Your opponent gets the song straight from your browser if they do not have it (nothing goes through a server). Only share music you have the right to share. Your no-strum setting applies to both players. ${PRIVACY}` }),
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
  /** The player's own copy of the host's pick, once they have it. */
  let song: Song | null = null;
  let loaded = false;
  let disposed = false;
  const status = h('p', { className: 'message', role: 'status' });
  const rules = h('p');
  const missing = h('p', { className: 'hint' });
  const loadStatus = h('p', { className: 'hint', role: 'status' });
  const picker = h('input', { type: 'file', multiple: true, hidden: true });
  picker.setAttribute('webkitdirectory', '');
  const audioPicker = h('input', { type: 'file', multiple: true, hidden: true, accept: 'audio/*' });
  const reading = (files: FileList | null) => {
    if (!files?.length) return;
    loadStatus.textContent = 'Reading…';
    loadSongs(filesFromInput(files)).then(
      ({ songs, errors }) => {
        addToLibrary(app.songs, songs);
        loadStatus.textContent = errors.join(' ');
        if (!disposed) refresh();
      },
      (error: unknown) => (loadStatus.textContent = String(error)),
    );
  };
  picker.onchange = () => reading(picker.files);
  audioPicker.onchange = () => reading(audioPicker.files);
  let receiving = false;
  /** Gives up when the host goes quiet, so the button does not stay stuck. */
  let watchdog = 0;
  const watch = () => {
    window.clearTimeout(watchdog);
    watchdog = window.setTimeout(() => {
      if (!receiving || disposed) return;
      receiving = false;
      loadStatus.textContent = 'The host did not send the song. Try again.';
      refresh();
    }, 20_000);
  };
  let sending = false;
  const fetchButton = button('Get song from host', () => {
    receiving = true;
    fetchButton.disabled = true;
    loadStatus.textContent = 'Asking the host…';
    duel.request();
    watch();
    refresh();
  });
  const loadButtons = h(
    'div',
    { className: 'buttons', hidden: true },
    button('Choose MP3', () => audioPicker.click()),
    button('Choose folder', () => picker.click()),
    picker,
    audioPicker,
  );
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

  /** Finds the song among the player's own and starts decoding its audio. */
  function resolveSong(): void {
    if (!duel.rules || song) return;
    const found = findSong(app, duel.rules);
    if (!found) return;
    song = found;
    found.loadAudio().then(
      () => {
        loaded = true;
        if (!disposed) refresh();
      },
      (error: unknown) => (status.textContent = `Could not load the song: ${String(error)}`),
    );
  }

  function refresh(): void {
    resolveSong();
    const pick = duel.rules?.song;
    rules.textContent = pick && duel.rules ? `${pick.name} — ${pick.artist} · ${duel.rules.difficulty}${duel.rules.noStrum ? ' · no-strum' : ''}` : '';
    // Same title but other notes: a different version, which would not be a fair duel.
    const otherVersion = !!pick && app.songs.some((s) => s.name === pick.name);
    const lacking = !!duel.rules && !song;
    loadButtons.hidden = !lacking;
    missing.hidden = !lacking;
    const hostSends = lacking && !duel.host && duel.rules?.song.size !== undefined;
    fetchButton.hidden = !hostSends;
    fetchButton.disabled = receiving || !duel.opponent;
    if (hostSends) fetchButton.textContent = `Get song from host (${(duel.rules!.song.size! / 1024 ** 2).toFixed(1)} MB)`;
    missing.textContent = lacking
      ? otherVersion
        ? 'You have a different version of this song (other chart). Load the host’s exact files so both play the same notes.'
        : hostSends
          ? 'You do not have this song. The host can send it to you directly, or you can load it from your computer.'
          : 'You do not have this song. Load it from your computer (nothing is uploaded) or ask the host for a song you both have.'
      : '';
    ready.disabled = !loaded || !duel.opponent || duel.selfReady;
    if (duel.full) status.textContent = 'This room already has two players.';
    else if (lacking && receiving) status.textContent = 'Downloading the song from the host…';
    else if (lacking && duel.opponent) status.textContent = 'Waiting for you to get the song…';
    else if (!loaded && duel.opponent) status.textContent = 'Preparing the song…';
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
  duel.onStart = (delay) => song && app.go.duel(song, duel, delay);

  // Host: the guest asked for the song.
  duel.onWant = () => {
    if (!song?.audioFile || !duel.rules || sending) return;
    sending = true;
    loadStatus.textContent = 'Sending the song to your opponent… 0%';
    const file = packSong({ name: song.name, artist: song.artist, chart: song.chart }, song.audioFile);
    duel
      .offer(file, (fraction) => (loadStatus.textContent = `Sending the song to your opponent… ${Math.round(fraction * 100)}%`))
      .then(
        () => (loadStatus.textContent = 'Song sent.'),
        () => (loadStatus.textContent = 'Could not send the song.'),
      )
      .finally(() => (sending = false));
  };

  // Guest: the song arrived. It is only used if its notes are exactly the ones the host chose.
  duel.onSongProgress = (fraction) => {
    loadStatus.textContent = `Downloading… ${Math.round(fraction * 100)}%`;
    watch();
  };
  duel.onSong = (bytes) => {
    receiving = false;
    window.clearTimeout(watchdog);
    const rules = duel.rules;
    const packed = unpackSong(bytes);
    if (!rules || !packed || chartHash(packed.chart.tracks[rules.difficulty] ?? []) !== rules.song.hash) {
      loadStatus.textContent = 'The song received was invalid. Try again or load it from your computer.';
      return refresh();
    }
    const id = `duel:${rules.song.hash}`;
    const received = receivedSong(packed, id);
    const index = app.songs.findIndex((s) => s.id === id);
    if (index >= 0) app.songs[index] = received;
    else app.songs.push(received);
    loadStatus.textContent = '';
    refresh();
  };
  refresh();

  return {
    ...screen(
      app,
      () => duel,
      h('h2', { textContent: duel.host ? 'Your room' : 'Duel lobby' }),
      ...(link ? [h('p', { textContent: 'Send this link to your opponent:' }), linkBox, copy] : []),
      rules,
      missing,
      fetchButton,
      loadButtons,
      loadStatus,
      status,
      ready,
    ),
    dispose() {
      disposed = true;
      window.clearTimeout(timeout);
      window.clearTimeout(watchdog);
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

  let cheered = false;

  function refresh(): void {
    const other = duel.remote;
    const over = other.done || duel.abandoned;
    const result = outcome(self, other);
    if (other.done && result === 'win' && !cheered) {
      cheered = true;
      applause();
    }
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
