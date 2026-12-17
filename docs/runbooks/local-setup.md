# Runbook: run the game locally

- When to use: first time working on the project, or after a fresh clone.
- Last verified: 2026-12-17

## Prerequisites
- Node 22.10 or newer and npm.
- Chrome, Firefox or Edge.
- A song to test with: any MP3/OGG you have the right to use, or a Clone Hero chart (a folder or `.zip` with `notes.chart` or `notes.mid` and its audio). The repository ships no music.

## Steps
1. Install the dependencies:
   ```sh
   npm install
   ```
2. Start the dev server:
   ```sh
   npm run dev
   ```
3. Open http://localhost:5173/ and add a song in **Play → Solo** (drag the file onto the page, or **Choose files**).
4. Optional, to watch a song played without touching the keys: open http://localhost:5173/?autoplay (dev server only).
5. Optional, to try it on a phone on the same network:
   ```sh
   npm run dev -- --host
   ```
   Then open the `Network` address Vite prints, with the phone held sideways.

## Verify
- The main menu shows the guitar logo and the Play, Settings and Tutorial buttons.
- `npm test` and `npm run build` pass.

## Rollback
- Nothing to undo: stop the server with Ctrl+C. Added songs live in the browser (IndexedDB); clearing the site data forgets them.
