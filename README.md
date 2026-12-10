# RIFF RUSH

A browser-based, five-fret rhythm game with a dark look. 100% static: no backend, no uploads, no bundled copyrighted music.

## Run

Requires Node 22.10+.

```sh
npm install
npm run dev      # local development
npm test         # unit tests
npm run build    # type-check and build into dist/
```

## Play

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

## Duel 1x1

**Duel 1x1** creates a room and a link to send to one opponent, with an optional password. The host picks one of their songs and the guest receives it if they do not have it; both play the same difficulty; the screen shows your highway and theirs side by side, and the most notes hit wins (score breaks a tie). If one fails, the other plays on to the end.

The browsers connect directly (WebRTC, through [Trystero](https://github.com/dmotz/trystero)'s public relays), so each player can see the other's IP address. Some networks block direct connections. Scores are reported by each browser: this is for playing with friends, not for rankings. See [docs/multiplayer.md](docs/multiplayer.md).

## Songs

The game ships with no music: add your own. In **Play**, the library is on the left and the picked song with its difficulties on the right (on a phone held upright, one after the other).

**Just an audio file:** drag an MP3 or OGG onto the page, or use **Choose files**. The game detects the beats and generates the four difficulties. It follows the loudest attacks of the whole mix, so it plays less musically than a hand-made chart.

**Hand-made charts:** drag a folder onto the page, or use **Choose folder**. Each folder needs `notes.chart` and `song.ogg` or `song.mp3`; `song.ini` is optional. A parent folder with several songs also works. On a phone, where folders cannot be picked, choose `song.ogg` + `notes.chart` (+ `song.ini`) together with **Choose files**.

Everything is read locally. Added songs are kept in this browser (IndexedDB), so they are already there on the next visit; **Remove from library** forgets one. Clearing the site data forgets them all.

Star Power phrases (`S 2` events) are read from `notes.chart`; automatic charts mark their own. Not supported yet: `.mid` charts, separate audio stems, open notes and HOPO/tap notes. Open notes are skipped.

## Deploy

Pushing to `main` runs `.github/workflows/deploy.yml`. In the repository, set **Settings → Pages → Source** to **GitHub Actions**.

## Layout

| Folder | Contents |
| --- | --- |
| `src/chart` | `.chart` / `song.ini` parsing, tick → seconds, automatic charts |
| `src/game` | Judgement, scoring, session, calibration maths |
| `src/audio` | Audio clock, sound effects |
| `src/net` | 1x1 duel: protocol, invite link, connection |
| `src/input` | Keyboard and Gamepad API |
| `src/render` | PixiJS highway, neck styles and note skins |
| `src/songs` | Loading songs from files, the saved library |
| `src/ui` | Screens |

## License

[MIT](LICENSE). The license of the boo recording (`public/sounds/boo.mp3`) still has to be confirmed. The applause (`public/sounds/applause.mp3`) is ["Applause Crowd Cheering sound effect"](https://www.youtube.com/watch?v=barWV7RWkq0) by ParadoxMirror, used with the author's permission; it is not covered by the MIT license. The Oswald font is under the SIL Open Font License.
