<div align="center">

<img src="public/guitar.svg" alt="" width="96" height="96" />

# RIFF RUSH

**A free, open-source five-fret guitar rhythm game that runs in your browser.**

Play with a keyboard, a gamepad or a guitar controller · bring your own songs · duel a friend.

[![Deploy](https://github.com/xXG4briel/riff-rush/actions/workflows/deploy.yml/badge.svg)](https://github.com/xXG4briel/riff-rush/actions/workflows/deploy.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-purple.svg)](LICENSE)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](CONTRIBUTING.md)

**[▶ Play now](https://xxg4briel.github.io/riff-rush/)** · [Contributing](CONTRIBUTING.md) · [Decisions](docs/decisions/README.md) · [Report a bug](https://github.com/xXG4briel/riff-rush/issues/new/choose)

<br />

<img src="docs/images/gameplay.jpg" alt="A song in play: the highway with coloured notes, the score at 3x and the band on stage behind" width="820" />

</div>

---

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Quick start](#quick-start)
- [How to play](#how-to-play)
- [Songs](#songs)
- [Duel 1x1](#duel-1x1)
- [Tech stack](#tech-stack)
- [Project layout](#project-layout)
- [Deploy your own](#deploy-your-own)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License and credits](#license-and-credits)

## Features

| | |
| --- | --- |
| **Gameplay** | Five lanes, sustains, chords, Star Power, a rock meter and a 1x→4x multiplier (8x with Star Power) |
| **Tight sync** | The game clock is the audio clock, with a calibration screen for your setup |
| **Your music** | Drop an MP3/OGG and get an automatic chart in four difficulties, or load Clone Hero charts (`notes.chart` or `notes.mid`, as a folder or a `.zip`). Nothing is uploaded |
| **Practice** | Pick a section of the song and slow it down |
| **Duel 1x1** | Send a link, play the same song peer to peer, both highways side by side |
| **The stage** | A 3D band plays behind the highway, the crowd cheers and boos, or a spinning record on lighter devices |
| **Any input** | Keyboard, gamepad, guitar controllers (with remapping) and touch on phones |
| **Your way** | Neck and note styles, Star Power effects, dark or light menus, English or Brazilian Portuguese |

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/images/star-power.jpg" alt="Star Power on: cyan notes, 8x multiplier and the band lit in blue" /></td>
    <td width="50%"><img src="docs/images/settings.png" alt="Settings beside a sample highway that previews the chosen style" /></td>
  </tr>
  <tr>
    <td align="center"><b>Star Power</b>: notes turn cyan and the multiplier doubles</td>
    <td align="center"><b>Settings</b>: a sample highway previews every style</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/menu.png" alt="Main menu with the RIFF RUSH logo" /></td>
    <td width="50%"><img src="docs/images/duel.png" alt="Duel setup: song, difficulty and an optional password" /></td>
  </tr>
  <tr>
    <td align="center"><b>Main menu</b></td>
    <td align="center"><b>Duel 1x1</b>: pick a song, send the link</td>
  </tr>
</table>

## Quick start

Requires Node 22.10+.

```sh
git clone https://github.com/xXG4briel/riff-rush.git
cd riff-rush
npm install
npm run dev        # http://localhost:5173
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server |
| `npm test` | Unit tests (Vitest) |
| `npm run build` | Strict type-check and production build into `dist/` |
| `npm run preview` | Serve the production build |

The game runs fully without any configuration.

## How to play

| Action | Keyboard | Gamepad (default) |
| --- | --- | --- |
| Frets | A S D F G | A, B, Y, X, LB |
| Strum | Enter, ↑, ↓ | D-pad up / down |
| Star Power | Space | RB |
| Pause | Esc | Start |

**Settings** also picks the look: the neck (Classic wood, Synthwave or Midnight) and the notes and fret buttons (Classic; Minimal, with a black border, a coloured border and a black centre; Neon, hollow glowing tubes). On a wide screen a sample highway plays beside the settings to show the choice.

Guitar controllers usually need remapping in **Controller**. Run **Calibration** once if notes feel early or late. In menus a gamepad uses strum to move, green to select and red to go back.

### Rules

- Perfect ±40 ms, Good ±80 ms, otherwise Miss.
- 50 points per gem, times the multiplier (2x at 10 consecutive hits, 3x at 20, 4x at 30).
- Sustains add 25 points per beat held, times the multiplier.
- Single notes allow lower frets to stay held; chords need exactly their frets.
- Strumming without a matching note breaks the combo. An empty rock meter ends the song.
- **Star Power:** completing a phrase of star notes fills a quarter of the bar. With half a bar or more, press Space (at any multiplier: a miss does not stop you): the multiplier doubles (up to 8x) for about 8 seconds at 120 BPM (a full bar lasts 16 beats, so it follows the song's tempo). Phrases completed while it is on give no energy.
- **Lamps:** the four bulbs on the right rail light up on the way to 2x, the four over the rock meter on the way to 4x, and past 4x they turn purple (right side at 40 hits, both sides at 50). A mistake takes 5 hits off the bulbs instead of all of them. While Star Power is on they turn cyan and show its energy, going out as it drains.
- Ten hits in a row turn the coming notes into stars; five mistakes in a row get you booed. A note played too early or too late darkens the neck for a moment.

## Songs

The game ships with no music: add your own. In **Play**, the library is on the left and the picked song with its difficulties on the right (on a phone held upright, one after the other).

**Just an audio file:** drag an MP3 or OGG onto the page, or use **Choose files**. The game detects the beats and generates the four difficulties. It follows the loudest attacks of the whole mix, so it plays less musically than a hand-made chart.

**Hand-made charts:** drag a folder or its `.zip` onto the page, or use **Choose folder** / **Choose files**. Each song needs `notes.chart` or `notes.mid` and its audio; `song.ini` is optional. The audio can be one file (`song.ogg`, `song.mp3`, `song.opus`...) or split into one file per instrument (`guitar`, `rhythm`, `bass`, `drums`, `vocals`...), which are played together. Community charts, such as those on Chorus Encore, usually come this way. A parent folder or a zip with several songs also works. On a phone, where folders cannot be picked, choose the `.zip`, or the chart and audio files together, with **Choose files**.

Everything is read locally. Added songs are kept in this browser (IndexedDB), so they are already there on the next visit; **Remove from library** forgets one. Clearing the site data forgets them all.

Star Power phrases and named sections are read from both chart formats; automatic charts mark their own. Only the lead guitar part is played. Not supported yet: `.sng` packages, open notes and HOPO/tap notes. Open notes are skipped.

## Duel 1x1

**Duel 1x1** creates a room and a link to send to one opponent, with an optional password. The host picks one of their songs and the guest receives it if they do not have it; both play the same difficulty; the screen shows your highway and theirs side by side, and the most notes hit wins (score breaks a tie). If one fails, the other plays on to the end.

The browsers connect directly (WebRTC, through [Trystero](https://github.com/dmotz/trystero)'s public relays), so each player can see the other's IP address. Some networks block direct connections. See [docs/multiplayer.md](docs/multiplayer.md).

## Tech stack

| | |
| --- | --- |
| Language and build | TypeScript (strict), Vite |
| Highway | PixiJS (WebGL) |
| Stage | three.js, built in code |
| Audio and timing | Web Audio API: `AudioContext.currentTime` is the game clock |
| Input | Keyboard, Gamepad API, touch |
| Duel | WebRTC via Trystero |
| Tests | Vitest |
| Hosting | GitHub Pages via GitHub Actions |

Why these: [docs/decisions](docs/decisions/README.md).

## Project layout

| Folder | Contents |
| --- | --- |
| `src/chart` | `.chart` / `song.ini` parsing, tick → seconds, automatic charts |
| `src/game` | Judgement, scoring, session, calibration maths |
| `src/audio` | Audio clock, sound effects |
| `src/net` | Duel protocol, invite links, WebRTC connection |
| `src/input` | Keyboard and Gamepad API |
| `src/render` | PixiJS highway, neck styles and note skins |
| `src/stage` | three.js band behind the highway |
| `src/songs` | Loading songs from files, the saved library |
| `src/ui` | Screens |
| `tests/` | Unit tests |
| `docs/` | Decision records, multiplayer study |

## Deploy your own

1. Fork the repository.
2. **Settings → Pages → Source:** GitHub Actions. Every push to `main` runs `.github/workflows/deploy.yml` (tests, build, deploy).

## Roadmap

- [ ] A built-in song generated in code, so the game is playable with no files
- [x] `.mid` charts, split audio and `.zip` files
- [ ] `.sng` packages, HOPO/tap and open notes
- [ ] Optional online features: sign-in, leaderboards, open rooms list
- [ ] Duels with more than two players

Ideas welcome in [issues](https://github.com/xXG4briel/riff-rush/issues).

## Contributing

RIFF RUSH is made in the open and every kind of help is welcome, big or small:

| You can | How |
| --- | --- |
| Fix a bug | Pick an [open issue](https://github.com/xXG4briel/riff-rush/issues) or one you found, and open a pull request |
| Improve something | Gameplay feel, performance, menus, accessibility, phone support |
| Translate | Every text sits next to its translation (`tr('Play', 'Jogar')`), so a fix is one line |
| Make charts | Test charts in the Clone Hero format and report songs that play badly |
| Suggest an idea | Open a [feature request](https://github.com/xXG4briel/riff-rush/issues/new/choose) |
| Report a problem | Open a [bug report](https://github.com/xXG4briel/riff-rush/issues/new/choose) with your browser and input device |

First time? Read [CONTRIBUTING.md](CONTRIBUTING.md): setup takes a minute (`npm install && npm run dev`). Please follow the [Code of Conduct](CODE_OF_CONDUCT.md). Security issues go to [SECURITY.md](SECURITY.md), not to public issues. For a big change, check the [decision records](docs/decisions/README.md) and open an issue first so we can agree on the approach.

## License and credits

The code is under the [MIT License](LICENSE). These assets are not covered by it:

| Asset | Source | Terms |
| --- | --- | --- |
| Applause (`public/sounds/applause.mp3`) | ["Applause Crowd Cheering sound effect"](https://www.youtube.com/watch?v=barWV7RWkq0) by ParadoxMirror | Used with the author's permission |
| Boo (`public/sounds/boo.mp3`) | ["Crowd Booing with a Boo You Suck! at the End \| Funny"](https://www.youtube.com/watch?v=WVvAASu-moA) by #SeekingTheTruth JoshWhoX | License still to be confirmed |
| Oswald font | [Oswald](https://fonts.google.com/specimen/Oswald) by Vernon Adams and contributors | SIL Open Font License |

RIFF RUSH is an independent project, not affiliated with any commercial rhythm game.
