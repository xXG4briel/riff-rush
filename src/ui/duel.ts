import { audioContext, blip, setVolume, unlockAudio } from '../audio/engine';
import { DIFFICULTIES, type Difficulty } from '../chart/types';
import { accuracy, chartHash, Duel, outcome, type Progress, type Rules, type SongRef } from '../net/duel';
import { inviteLink, newRoomId, type Invite } from '../net/invite';
import { connect } from '../net/room';
import { packSong, unpackSong } from '../net/songpack';
import { applause } from '../audio/applause';
import { filesFromDrop, filesFromInput, loadSongs, receivedSong, type Song, type SongFile } from '../songs/library';
import { addToLibrary } from '../songs/store';
import { difficultyName, tr } from '../i18n';
import { button, h } from './dom';
import type { AppContext, Screen } from './screen';

const SEARCH_TIMEOUT = 25_000;
const privacy = () =>
  tr(
    'Players connect directly to each other, so each one can see the other’s IP address.',
    'Os jogadores se conectam diretamente, então cada um pode ver o endereço IP do outro.',
  );

const errorText = (error: unknown) => `${tr('Could not connect', 'Não foi possível conectar')}: ${error instanceof Error ? error.message : String(error)}`;
const megabytes = (bytes: number) => `${(bytes / 1024 ** 2).toFixed(1)} MB`;

function screen(app: AppContext, duel: () => Duel | null, ...children: (HTMLElement | null)[]): Screen & { leave(): void } {
  const leave = () => {
    duel()?.leave();
    history.replaceState(null, '', location.pathname + location.search);
    app.go.play();
  };
  return {
    element: h('section', { className: 'screen panel center duel' }, ...children, button(tr('Leave', 'Sair'), leave, 'back')),
    back: leave,
    leave,
  };
}

/** A progress bar with a caption, for songs going back and forth. */
function progressBar() {
  const fill = h('div');
  const caption = h('span');
  const element = h('div', { className: 'duel-progress', hidden: true }, caption, h('div', { className: 'load-bar' }, fill));
  return {
    element,
    show(text: string, fraction: number) {
      element.hidden = false;
      caption.textContent = `${text} ${Math.round(fraction * 100)}%`;
      fill.style.width = `${fraction * 100}%`;
    },
    hide() {
      element.hidden = true;
    },
  };
}

/**
 * A box to add songs from this computer: buttons for files and folders, and the whole
 * screen takes a dropped file or folder while it is open. Nothing is uploaded.
 */
function songDrop(app: AppContext, onAdded: (songs: Song[]) => void, title = tr('Add music', 'Adicionar música')) {
  const status = h('p', { className: 'hint', role: 'status' });
  const bar = progressBar();
  let busy = false;
  const read = async (files: Promise<SongFile[]> | SongFile[]) => {
    if (busy) return;
    busy = true;
    element.classList.add('busy');
    status.textContent = '';
    try {
      const { songs, errors } = await loadSongs(await files, (fraction) => bar.show(tr('Reading your music…', 'Lendo a sua música…'), fraction));
      addToLibrary(app.songs, songs);
      status.textContent = errors.join(' ');
      if (songs.length > 0) onAdded(songs);
    } catch (error) {
      status.textContent = `${tr('Could not read those files', 'Não foi possível ler esses arquivos')}: ${error instanceof Error ? error.message : String(error)}`;
    } finally {
      busy = false;
      element.classList.remove('busy');
      bar.hide();
    }
  };
  const files = h('input', { type: 'file', multiple: true, hidden: true });
  files.onchange = () => files.files?.length && void read(filesFromInput(files.files));
  const folder = h('input', { type: 'file', multiple: true, hidden: true });
  folder.setAttribute('webkitdirectory', '');
  folder.onchange = () => folder.files?.length && void read(filesFromInput(folder.files));

  const element = h(
    'div',
    { className: 'drop duel-drop' },
    h('strong', { textContent: title }),
    h(
      'div',
      { className: 'buttons' },
      button(tr('Choose MP3', 'Escolher MP3'), () => files.click()),
      button(tr('Choose folder', 'Escolher pasta'), () => folder.click()),
    ),
    h('p', { className: 'hint', textContent: tr('…or drop an MP3, a song folder or a .zip anywhere on this screen.', '…ou solte um MP3, a pasta de uma música ou um .zip em qualquer lugar desta tela.') }),
    bar.element,
    status,
    files,
    folder,
  );

  // The app ignores drops during a duel; this box takes them while it is on screen.
  const onDragOver = (event: DragEvent) => {
    if (!element.isConnected || element.offsetParent === null) return;
    event.preventDefault();
    element.classList.add('over');
  };
  const onDragLeave = (event: DragEvent) => {
    if (!event.relatedTarget) element.classList.remove('over');
  };
  const onDrop = (event: DragEvent) => {
    element.classList.remove('over');
    if (!element.isConnected || element.offsetParent === null || !event.dataTransfer) return;
    event.preventDefault();
    void read(filesFromDrop(event.dataTransfer));
  };
  window.addEventListener('dragover', onDragOver);
  window.addEventListener('dragleave', onDragLeave);
  window.addEventListener('drop', onDrop);
  return {
    element,
    dispose() {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    },
  };
}

/** What a guest must own to play the host's pick. */
export function songRef(song: Song, difficulty: Difficulty): SongRef {
  return {
    name: song.name,
    artist: song.artist,
    hash: chartHash(song.chart.tracks[difficulty] ?? []),
    ...(song.audioFiles?.length && { size: song.audioFiles.reduce((total, file) => total + file.size, 0) }),
  };
}

/** The guest's own copy of the song, matched by its notes and not by its name. */
function findSong(app: AppContext, { difficulty, song }: Rules): Song | undefined {
  return app.songs.find((s) => chartHash(s.chart.tracks[difficulty] ?? []) === song.hash);
}

/** The song picked last for a duel, kept when the screen is rebuilt after adding music. */
let lastPick: string | null = null;

/** Choose song, difficulty and password, then share the link. */
export function duelSetupScreen(app: AppContext): Screen {
  const title = h('h2', { textContent: tr('Duel 1x1', 'Duelo 1x1') });
  // Hosting needs a song: there is no built-in one. It can be added right here.
  if (app.songs.length === 0) {
    const drop = songDrop(app, (songs) => {
      lastPick = songs[0]!.id;
      app.go.duelSetup();
    }, tr('Add a song to start', 'Adicione uma música para começar'));
    return {
      ...screen(
        app,
        () => null,
        title,
        h('p', { textContent: tr('You pick the song and your opponent gets it straight from your browser.', 'Você escolhe a música e o seu oponente recebe direto do seu navegador.') }),
        drop.element,
      ),
      dispose: drop.dispose,
    };
  }

  const song = h('select', {}, ...app.songs.map((s) => h('option', { value: s.id, textContent: `${s.name} - ${s.artist}` })));
  if (lastPick && app.songs.some((s) => s.id === lastPick)) song.value = lastPick;
  const difficulty = h('select');
  const chosen = () => app.songs.find((s) => s.id === song.value) ?? app.songs[0]!;
  // Only the difficulties the chosen song has, hardest last, Expert picked when there.
  const fillDifficulties = () => {
    lastPick = chosen().id;
    const available = DIFFICULTIES.filter((d) => chosen().chart.tracks[d]?.length);
    const previous = difficulty.value;
    difficulty.replaceChildren(...available.map((d) => h('option', { value: d, textContent: difficultyName(d) })));
    if (available.includes(previous as Difficulty)) difficulty.value = previous;
  };
  song.onchange = fillDifficulties;
  fillDifficulties();
  const password = h('input', { type: 'password', placeholder: tr('empty = open room', 'vazio = sala aberta'), autocomplete: 'off', maxLength: 64 });
  const status = h('p', { className: 'message', role: 'status' });
  let disposed = false;

  const create = button(tr('Create room', 'Criar sala'), () => {
    create.disabled = true;
    status.textContent = tr('Connecting…', 'Conectando…');
    const level = difficulty.value as Difficulty;
    const invite: Invite = { room: newRoomId(), locked: password.value !== '', song: chosen().name, difficulty: level };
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
  }, 'cta');

  const drop = songDrop(app, (songs) => {
    lastPick = songs[0]!.id;
    app.go.duelSetup();
  }, tr('Another song?', 'Outra música?'));
  drop.element.classList.add('compact');

  return {
    ...screen(
      app,
      () => null,
      title,
      h('p', { textContent: tr('You pick the song. Both play the same difficulty; most notes hit wins.', 'Você escolhe a música. Os dois jogam na mesma dificuldade; vence quem acertar mais notas.') }),
      h('label', { className: 'row' }, h('span', { textContent: tr('Song', 'Música') }), song),
      h('label', { className: 'row' }, h('span', { textContent: tr('Difficulty', 'Dificuldade') }), difficulty),
      h('label', { className: 'row' }, h('span', { textContent: tr('Password', 'Senha') }), password),
      create,
      status,
      drop.element,
      h('p', {
        className: 'hint',
        textContent: `${tr(
          'Your opponent gets the song straight from your browser if they do not have it (nothing goes through a server). Only share music you have the right to share. Your no-strum setting applies to both players.',
          'Se o oponente não tiver a música, ele a recebe direto do seu navegador (nada passa por um servidor). Só compartilhe músicas que você tem o direito de compartilhar. A sua opção sem palhetada vale para os dois.',
        )} ${privacy()}`,
      }),
    ),
    dispose: () => {
      disposed = true;
      drop.dispose();
    },
  };
}

/** Opened from an invite link: a challenge to accept. */
export function duelJoinScreen(app: AppContext, invite: Invite): Screen {
  const password = h('input', { type: 'password', autocomplete: 'off', maxLength: 64, placeholder: tr('the host gave it to you', 'o anfitrião te passou') });
  const status = h('p', { className: 'message', role: 'status' });
  let disposed = false;

  const join = button(tr('Accept challenge', 'Aceitar desafio'), () => {
    if (invite.locked && !password.value) {
      status.textContent = tr('This room needs a password.', 'Esta sala precisa de senha.');
      password.focus();
      return;
    }
    join.disabled = true;
    status.textContent = tr('Connecting…', 'Conectando…');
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
  }, 'ready-button armed');
  password.onkeydown = (event) => {
    if (event.key === 'Enter') join.click();
  };

  // What the host picked, from the link: only shown here, the room itself sends the real rules.
  const stake = invite.song
    ? h(
        'div',
        { className: 'challenge-stake' },
        h('span', { textContent: tr('The song', 'A música') }),
        h('strong', { textContent: invite.song }),
        invite.difficulty ? h('em', { textContent: difficultyName(invite.difficulty) }) : null,
      )
    : null;

  const base = screen(
    app,
    () => null,
    h('img', { className: 'guitar', src: `${import.meta.env.BASE_URL}guitar.svg`, alt: '', width: 72, height: 72 }),
    h('p', { className: 'challenge-kicker', textContent: 'RIFF RUSH · 1x1' }),
    h('h2', { className: 'challenge-title', textContent: tr('Duel!', 'Duelo!') }),
    h('p', { className: 'challenge-sub', textContent: tr('You’ve been challenged', 'Você foi desafiado') }),
    h('p', { textContent: tr('A friend wants to see who hits more notes. Accept and play right here in your browser.', 'Um amigo quer ver quem acerta mais notas. Aceite e jogue aqui mesmo no navegador.') }),
    stake,
    h('label', { className: 'row', hidden: !invite.locked }, h('span', { textContent: tr('Password', 'Senha') }), password),
    join,
    status,
    h('p', { className: 'hint', textContent: privacy() }),
  );
  base.element.classList.add('challenge');
  return { ...base, dispose: () => (disposed = true) };
}

type StepState = 'done' | 'now' | 'todo';

/** One line of the lobby checklist: a mark and a sentence. */
function step() {
  const text = h('span');
  const element = h('li', { className: 'step' }, h('i', { ariaHidden: 'true' }), text);
  return {
    element,
    set(state: StepState, label: string) {
      element.dataset.state = state;
      if (text.textContent !== label) text.textContent = label;
    },
  };
}

/** A short two-note chime, so a player looking elsewhere notices the lobby changed. */
function chime(high = false): void {
  try {
    const ctx = audioContext();
    if (ctx.state !== 'running') return;
    const now = ctx.currentTime;
    blip(now, high ? 880 : 660, 0.12, 'triangle', 0.18);
    blip(now + 0.12, high ? 1320 : 990, 0.18, 'triangle', 0.18);
  } catch {
    // No audio: the screen still shows it.
  }
}

function lobbyScreen(app: AppContext, duel: Duel, link = ''): Screen {
  /** The player's own copy of the host's pick, once they have it. */
  let song: Song | null = null;
  let loaded = false;
  let disposed = false;
  const status = h('p', { className: 'message', role: 'status' });
  const rules = h('p', { className: 'duel-rules' });
  const missing = h('p', { className: 'hint' });
  const transfer = progressBar();
  const transferStatus = h('p', { className: 'hint', role: 'status' });

  const opponentStep = step();
  const songStep = step();
  const readyStep = step();
  const steps = h('ol', { className: 'duel-steps' }, opponentStep.element, songStep.element, readyStep.element);

  let receiving = false;
  /** Gives up when the host goes quiet, so the button does not stay stuck. */
  let watchdog = 0;
  const watch = () => {
    window.clearTimeout(watchdog);
    watchdog = window.setTimeout(() => {
      if (!receiving || disposed) return;
      receiving = false;
      transfer.hide();
      transferStatus.textContent = tr('The host did not send the song. Try again.', 'O anfitrião não enviou a música. Tente de novo.');
      refresh();
    }, 20_000);
  };
  let sending = false;
  const fetchButton = button(tr('Get song from host', 'Receber música do anfitrião'), () => {
    receiving = true;
    fetchButton.disabled = true;
    transferStatus.textContent = '';
    transfer.show(tr('Asking the host…', 'Pedindo ao anfitrião…'), 0);
    duel.request();
    watch();
    refresh();
  }, 'cta');
  const drop = songDrop(app, () => !disposed && refresh(), tr('Or load it from your computer', 'Ou carregue do seu computador'));
  const getSong = h('div', { className: 'duel-get', hidden: true }, missing, fetchButton, drop.element);

  const linkBox = h('input', { type: 'text', readOnly: true, value: link, className: 'link' });
  linkBox.onfocus = () => linkBox.select();
  const copy = button(tr('Copy link', 'Copiar link'), () => {
    linkBox.select();
    navigator.clipboard.writeText(link).then(
      () => (copy.textContent = tr('Copied!', 'Copiado!')),
      () => (copy.textContent = tr('Press Ctrl+C', 'Aperte Ctrl+C')),
    );
  });
  const shareData = { title: 'RIFF RUSH', text: tr('Duel me on RIFF RUSH!', 'Duele comigo no RIFF RUSH!'), url: link };
  const share = typeof navigator.share === 'function' && navigator.canShare?.(shareData) ? button(tr('Share', 'Compartilhar'), () => void navigator.share(shareData).catch(() => {})) : null;
  const invite = link
    ? h(
        'div',
        { className: 'duel-invite' },
        h('p', { textContent: tr('Send this link to your opponent:', 'Envie este link para o seu oponente:') }),
        linkBox,
        h('div', { className: 'buttons' }, copy, share),
      )
    : null;

  // The big button of the lobby: purple and white, glowing once it can be pressed.
  const ready = button(tr('Ready', 'Pronto'), () => {
    // Inside the click: browsers only allow audio to start from a user gesture.
    void unlockAudio().then(() => {
      setVolume(app.settings.volume);
      duel.ready();
    });
  }, 'ready-button');
  const alertBox = h('div', { className: 'duel-alert', role: 'alert', hidden: true });

  let timedOut = false;
  const timeout = window.setTimeout(() => {
    timedOut = true;
    refresh();
  }, SEARCH_TIMEOUT);

  // In another tab the title blinks a dot when something needs the player.
  const baseTitle = document.title;
  const attention = (on: boolean) => {
    const title = on && document.hidden ? `● ${baseTitle}` : baseTitle;
    if (document.title !== title) document.title = title;
  };
  const onVisibility = () => attention(false);
  document.addEventListener('visibilitychange', onVisibility);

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
      (error: unknown) => (status.textContent = `${tr('Could not load the song', 'Não foi possível carregar a música')}: ${String(error)}`),
    );
  }

  let hadOpponent = false;
  let opponentWasReady = false;
  let wasReady = false;

  function refresh(): void {
    resolveSong();
    const pick = duel.rules?.song;
    rules.textContent =
      pick && duel.rules
        ? `${pick.name} - ${pick.artist} · ${difficultyName(duel.rules.difficulty)}${duel.rules.noStrum ? ` · ${tr('no-strum', 'sem palhetada')}` : ''}`
        : '';
    // Same title but other notes: a different version, which would not be a fair duel.
    const otherVersion = !!pick && app.songs.some((s) => s.name === pick.name);
    const lacking = !!duel.rules && !song;
    getSong.hidden = !lacking;
    const hostSends = lacking && !duel.host && duel.rules?.song.size !== undefined;
    fetchButton.hidden = !hostSends;
    fetchButton.disabled = receiving || !duel.opponent;
    if (hostSends) fetchButton.textContent = `${tr('Get song from host', 'Receber música do anfitrião')} (${megabytes(duel.rules!.song.size!)})`;
    missing.textContent = lacking
      ? otherVersion
        ? tr(
            'You have a different version of this song (other chart). Load the host’s exact files so both play the same notes.',
            'Você tem outra versão desta música (outro chart). Carregue os arquivos exatos do anfitrião para os dois jogarem as mesmas notas.',
          )
        : hostSends
          ? tr('You do not have this song yet. The host can send it to you directly:', 'Você ainda não tem esta música. O anfitrião pode enviá-la direto para você:')
          : tr(
              'You do not have this song. Load it from your computer (nothing is uploaded) or ask the host for a song you both have.',
              'Você não tem esta música. Carregue do seu computador (nada é enviado) ou peça ao anfitrião uma música que os dois tenham.',
            )
      : '';
    // Only the song to receive: picking files is a second choice under it.
    drop.element.classList.toggle('compact', hostSends);

    const canReady = loaded && !!duel.opponent && !duel.selfReady;
    ready.disabled = !canReady;
    ready.classList.toggle('armed', canReady);
    ready.classList.toggle('done', duel.selfReady);
    ready.textContent = duel.selfReady ? tr('✓ Ready', '✓ Pronto') : tr('Ready', 'Pronto');

    // The checklist: opponent, song, then both ready.
    opponentStep.set(
      duel.opponent ? 'done' : 'now',
      duel.opponent
        ? tr('Opponent connected', 'Oponente conectado')
        : duel.host
          ? tr('Waiting for your opponent to open the link…', 'Esperando o oponente abrir o link…')
          : tr('Looking for the host…', 'Procurando o anfitrião…'),
    );
    songStep.set(
      loaded ? 'done' : duel.rules ? 'now' : 'todo',
      loaded
        ? tr('Song ready', 'Música pronta')
        : lacking
          ? receiving
            ? tr('Downloading the song…', 'Baixando a música…')
            : tr('Get the song (below)', 'Pegue a música (abaixo)')
          : tr('Preparing the song…', 'Preparando a música…'),
    );
    readyStep.set(
      duel.selfReady && duel.opponentReady ? 'done' : loaded && duel.opponent ? 'now' : 'todo',
      duel.selfReady
        ? duel.opponentReady
          ? tr('Both ready: starting!', 'Os dois prontos: começando!')
          : tr('You are ready. Waiting for the opponent…', 'Você está pronto. Esperando o oponente…')
        : duel.opponentReady
          ? tr('Opponent is ready. Your turn!', 'O oponente está pronto. Sua vez!')
          : tr('Both press READY', 'Os dois apertam PRONTO'),
    );

    // Problems only: the checklist tells the rest.
    let problem = '';
    if (duel.full) problem = tr('This room already has two players.', 'Esta sala já tem dois jogadores.');
    else if (!duel.opponent && duel.abandoned)
      problem = duel.host ? tr('Opponent left. Waiting for another…', 'O oponente saiu. Esperando outro…') : tr('The host left the room.', 'O anfitrião saiu da sala.');
    else if (!duel.opponent && !duel.host && timedOut)
      problem = tr(
        'Host not found. Check the password and that the host is still waiting. Some networks block direct connections.',
        'Anfitrião não encontrado. Confira a senha e se o anfitrião ainda está esperando. Algumas redes bloqueiam conexões diretas.',
      );
    status.textContent = problem;

    // A loud nudge when everything waits on this player.
    const yourTurn = canReady && duel.opponentReady;
    alertBox.hidden = !yourTurn;
    alertBox.textContent = yourTurn ? tr('Your opponent is ready! Press READY to start.', 'Seu oponente está pronto! Aperte PRONTO para começar.') : '';
    if (duel.opponent && !hadOpponent) chime();
    if (duel.opponentReady && !opponentWasReady) chime(true);
    if (canReady && !wasReady) ready.focus({ preventScroll: true });
    hadOpponent = !!duel.opponent;
    opponentWasReady = duel.opponentReady;
    wasReady = canReady;
    attention(canReady);
  }

  duel.onChange = refresh;
  duel.onStart = (delay) => song && app.go.duel(song, duel, delay);

  // Host: the guest asked for the song.
  duel.onWant = () => {
    if (!song?.audioFiles?.length || !duel.rules || sending) return;
    sending = true;
    const label = tr('Sending the song to your opponent…', 'Enviando a música para o oponente…');
    transferStatus.textContent = '';
    transfer.show(label, 0);
    const file = packSong({ name: song.name, artist: song.artist, chart: song.chart }, song.audioFiles);
    duel
      .offer(file, (fraction) => transfer.show(label, fraction))
      .then(
        () => (transferStatus.textContent = tr('Song sent.', 'Música enviada.')),
        () => (transferStatus.textContent = tr('Could not send the song.', 'Não foi possível enviar a música.')),
      )
      .finally(() => {
        sending = false;
        transfer.hide();
      });
  };

  // Guest: the song arrived. It is only used if its notes are exactly the ones the host chose.
  duel.onSongProgress = (fraction) => {
    transfer.show(tr('Downloading…', 'Baixando…'), fraction);
    watch();
  };
  duel.onSong = (bytes) => {
    receiving = false;
    window.clearTimeout(watchdog);
    transfer.hide();
    const rules = duel.rules;
    const packed = unpackSong(bytes);
    if (!rules || !packed || chartHash(packed.chart.tracks[rules.difficulty] ?? []) !== rules.song.hash) {
      transferStatus.textContent = tr(
        'The song received was invalid. Try again or load it from your computer.',
        'A música recebida era inválida. Tente de novo ou carregue do seu computador.',
      );
      return refresh();
    }
    const id = `duel:${rules.song.hash}`;
    const received = receivedSong(packed, id);
    const index = app.songs.findIndex((s) => s.id === id);
    if (index >= 0) app.songs[index] = received;
    else app.songs.push(received);
    transferStatus.textContent = '';
    refresh();
  };
  refresh();

  return {
    ...screen(
      app,
      () => duel,
      h('h2', { textContent: duel.host ? tr('Your room', 'Sua sala') : tr('Duel lobby', 'Sala do duelo') }),
      rules,
      invite,
      steps,
      alertBox,
      ready,
      getSong,
      transfer.element,
      transferStatus,
      status,
    ),
    dispose() {
      disposed = true;
      drop.dispose();
      window.clearTimeout(timeout);
      window.clearTimeout(watchdog);
      document.removeEventListener('visibilitychange', onVisibility);
      document.title = baseTitle;
    },
  };
}

/** Waits for the opponent to finish, then shows who won. */
export function duelResultScreen(app: AppContext, duel: Duel, self: Progress): Screen {
  const title = h('h2');
  const table = h('div', { className: 'stats' });
  const row = (label: string, mine: string, theirs: string) =>
    h('div', { className: 'row' }, h('strong', { textContent: mine }), h('span', { textContent: label }), h('strong', { textContent: theirs }));
  const failed = (p: Progress) => (p.failed ? tr('failed', 'falhou') : p.done ? tr('finished', 'terminou') : tr('playing', 'jogando'));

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
      ? tr('Opponent still playing…', 'O oponente ainda está jogando…')
      : !other.done
        ? tr('Opponent left', 'O oponente saiu')
        : result === 'win'
          ? tr('You win!', 'Você venceu!')
          : result === 'lose'
            ? tr('You lose', 'Você perdeu')
            : tr('Draw', 'Empate');
    title.className = other.done && result === 'lose' ? 'failed' : '';
    table.replaceChildren(
      row('', tr('YOU', 'VOCÊ'), tr('THEM', 'OPONENTE')),
      row(tr('Notes hit', 'Notas acertadas'), String(self.hits), String(other.hits)),
      row(tr('Accuracy', 'Precisão'), `${accuracy(self).toFixed(1)}%`, `${accuracy(other).toFixed(1)}%`),
      row(tr('Score', 'Pontos'), String(self.score), String(other.score)),
      row(tr('Perfect', 'Perfeito'), String(self.perfect), String(other.perfect)),
      row(tr('Good', 'Bom'), String(self.good), String(other.good)),
      row(tr('Miss', 'Erro'), String(self.missed), String(other.missed)),
      row(tr('Overstrums', 'Palhetadas erradas'), String(self.overstrums), String(other.overstrums)),
      row(tr('Best combo', 'Melhor sequência'), String(self.maxCombo), String(other.maxCombo)),
      row('Status', failed(self), failed(other)),
    );
  }

  duel.onChange = refresh;
  refresh();
  return screen(app, () => duel, title, table);
}
