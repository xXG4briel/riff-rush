# RIFF RUSH

## Overview

A free, open-source (MIT) five-fret guitar rhythm game that runs in the browser, inspired by the plastic-guitar games of the 2000s. Players bring their own songs (MP3/OGG with an automatic chart, or Clone Hero folders), play with keyboard, gamepad, guitar controller or touch, and can duel a friend peer to peer. Vision and scope: @docs/vision.md

## Stack

- Vite + TypeScript (strict), no UI framework
- PixiJS (WebGL) for the highway, three.js for the band stage behind it
- Web Audio API for audio and the game clock
- Gamepad API, keyboard and touch for input
- Trystero (WebRTC) for the 1x1 duel
- Vitest for tests
- GitHub Pages, deployed by GitHub Actions on every push to `main`

## Commands

```bash
npm install                      # install dependencies (Node 22.10+)
npm run dev                      # dev server on http://localhost:5173 (add ?autoplay for the bot)
npm test                         # all unit tests
npx vitest run tests/judge.test.ts   # a single test file
npm run build                    # strict type-check + production build into dist/
npm run preview                  # serve the production build
```

## Project structure

```
src/chart/    # .chart and song.ini parsing, tick -> seconds, automatic charts
src/game/     # judgement, scoring, session, Star Power, practice, autoplay bot
src/audio/    # audio clock, sound effects (applause, boo)
src/input/    # keyboard and Gamepad API, mappings
src/net/      # duel protocol, invite links, WebRTC room, song transfer
src/render/   # PixiJS highway, neck styles, note skins
src/stage/    # three.js band behind the highway
src/songs/    # loading songs from files, the IndexedDB library
src/ui/       # screens, built with h() from src/ui/dom.ts
tests/        # Vitest unit tests
docs/         # vision, decision records, runbooks, multiplayer study
specs/        # specs for large features
```

## Product rules

- **IMPORTANT: game time always comes from `AudioContext.currentTime`.** Never `Date.now()`, `performance.now()` or summed frame deltas. See `docs/decisions/0002-audio-clock.md`.
- **IMPORTANT: no copyrighted music, artwork or brand names.** Never use the name, logo or art of "Guitar Hero" or any other commercial game. No songs bundled in the repository. Sound effects only with a credited source in the README.
- Zero cost: a static site with no server of our own (`docs/decisions/0001-static-site.md`).
- Must work on desktop Chrome, Firefox and Edge, and on phones in landscape.
- Hit windows: Perfect ±40 ms, Good ±80 ms, otherwise Miss. Chords need exactly their frets. A strum with no note is an overstrum and breaks the combo.
- Songs never leave the player's device, except when a duel host sends one peer to peer.

## Code style

- No linter or formatter: `tsc` strict is the gate. No `any`. Small modules, named exports.
- Follow the pattern of the code nearby. Comments explain *why*, in plain sentences.
- Screens are plain DOM built with `h()` (`src/ui/dom.ts`); never insert HTML strings.
- Every on-screen text is written in both languages in place: `tr('Play', 'Jogar')`.
- Code, comments and docs in English.
- In user-facing text and docs, use plain hyphens, colons or `|`, never em or en dashes.
- Tests: required for game logic (`src/game`, `src/chart`, `src/net`, `src/songs`, `src/input`). Screens are checked by playing in the browser.

## Git

- Commit messages in English, entirely lowercase (subject, body and trailers), free form. E.g. `fix missed notes when playing fast`.
- Work on a branch: `feature/<slug>` or `fix/<slug>`.
- When a task is finished: `npm test` and `npm run build` pass, then merge into `main` and push. A push to `main` deploys the site.
- Never force-push or rewrite published history.
- `feature/online` (Google sign-in, leaderboard, Supabase) stays apart from `main`. Merge it only when the user says so.

## Docs

- Docs live in `docs/`, indexed in `docs/README.md`. Update docs in the same change that affects them.
- README: open source style, in English, with screenshots in `docs/images/` and tables. Keep icons to a minimum. Update it when features, controls, commands or setup change, and retake a screenshot when its screen changes.
- Changelog: add a line under `## [Unreleased]` in `CHANGELOG.md` for every change a player would notice (Added / Changed / Fixed / Removed). Date-based: on merge to `main`, move `Unreleased` under a `## YYYY-MM-DD` heading.
- Decisions: architecture decisions and new dependencies get a record in `docs/decisions/NNNN-title.md`, listed in `docs/decisions/README.md`. Never edit an old record to change it: write a new one that replaces it. Propose the record; write it after approval. Numbers 0007-0009 are taken on `feature/online`.
- Runbooks: operational procedures live in `docs/runbooks/` (template `_template.md`). When a manual operation is done twice, propose a runbook. Commands in them must be copy-pasteable and verified.

## Specs

- Large features need a spec in `specs/` before any code: a new screen, a new game mode, a change to the duel protocol or to saved data (settings, library). Workflow in `specs/README.md`.
- Bug fixes and visual tweaks need no spec.
- Do not start implementing a spec until it is `approved`.

## Working agreements

- **Always ask before deciding.** Architecture decisions, new dependencies, convention changes, changes to the duel protocol or saved data, or deleting files: present the options with the recommended one first and wait for the answer.
- Read the related code before proposing a change.
- Keep changes small and focused. Do not refactor what was not requested; suggest it instead.
- Before saying you are done: `npm test` and `npm run build` pass, and any screen you touched was checked in the browser.

## Maintaining this file

- At the end of a task, if you learned something **durable** about the project (a command, an agreed convention, a pitfall, an architecture decision), propose the exact line and the section of this file where it goes. Edit only after approval.
- If something here is outdated, propose removing or fixing it.
- Never record secrets, personal data or details of a single task.
- Personal preferences go in `CLAUDE.local.md` (not versioned).
- Keep this file lean; long details go in `docs/` and are imported with `@`.
