# Contributing to RIFF RUSH

Thanks for wanting to help! Bug reports, charts of the game's behaviour, translations, code and ideas are all welcome.

## Ground rules

- **No copyrighted music, artwork or brand names** in the repository or in pull requests: no songs, no logos, no names of commercial rhythm games. Test with your own audio or generated sounds.
- Keep the game a **static site with no server of our own** ([decision 0001](docs/decisions/0001-static-site.md)).
- Game time comes from the **audio clock only** ([decision 0002](docs/decisions/0002-audio-clock.md)).
- Be kind: see the [Code of Conduct](CODE_OF_CONDUCT.md).

## Getting started

Requires Node 22.10+.

```sh
git clone https://github.com/xXG4briel/riff-rush.git
cd riff-rush
npm install
npm run dev        # http://localhost:5173
```

## Before opening a pull request

```sh
npm test           # unit tests (Vitest)
npm run build      # strict type-check + production build
```

Then play a song in Chrome and Firefox (Edge if you can) with the change.

- One topic per pull request; explain the *why* in the description.
- Add or update tests for game logic (`src/game`, `src/chart`, `src/net`).
- Every text on screen is written in both languages in place: `tr('Play', 'Jogar')`.
- If you change a decision recorded in [docs/decisions](docs/decisions/README.md), add a new record.

## Code style

- TypeScript strict, no `any`. Small modules, named exports.
- Comments explain *why*, in plain sentences.
- Screens are plain DOM built with `h()` (`src/ui/dom.ts`); never insert HTML strings.
- Commit messages are written entirely in lowercase (subject, body and trailers), e.g. `fix sustains ending early after a pause`.

## Project layout

See the [layout table in the README](README.md#project-layout).

## Reporting bugs and security issues

- Bugs and ideas: [open an issue](https://github.com/xXG4briel/riff-rush/issues/new/choose).
- Security problems: please follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
