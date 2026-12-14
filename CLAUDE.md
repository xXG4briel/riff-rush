I want to build a browser-based guitar rhythm game, open source (MIT license), inspired by the plastic-guitar games of the 2000s, with an 80s retro look (neon, synthwave, perspective grid, pixel/chrome fonts). Do NOT use the name, logo or artwork of "Guitar Hero" or any other brand. Working title: "RIFF RUSH".

## Constraints
- Zero cost: 100% static site, no backend, hosted on GitHub Pages.
- No copyrighted music bundled in the repository.
- Must work on desktop Chrome, Firefox and Edge.

## Stack
- Vite + TypeScript (strict)
- PixiJS (WebGL) to render the highway
- Web Audio API for audio and the game clock
- Gamepad API + keyboard for input
- Vitest for tests
- GitHub Actions to deploy to GitHub Pages

## MVP scope
1. **Highway:** 5 colored lanes (green, red, yellow, blue, orange), notes scrolling toward the player in 3D perspective, a strike line with the 5 fret buttons, and long notes (sustains).
2. **Clock and sync:** game time ALWAYS comes from AudioContext.currentTime (never Date.now or accumulated frame deltas). Decode audio with decodeAudioData and play it through an AudioBufferSourceNode. Apply a configurable calibration offset (ms).
3. **Judgement:** hit windows Perfect ±40ms, Good ±80ms, anything outside is a Miss. Chords (several simultaneous notes) require all frets held. Strumming with no note = overstrum, which breaks the combo.
4. **Scoring:** 50 points per note, multiplier 1x→2x→3x→4x every 10 consecutive hits, combo counter, hit percentage, and a performance meter (rock meter) that fails the player when it empties.
5. **Controls:**
   - Default keyboard: frets A S D F G; strum with Enter or the ↑/↓ arrow keys.
   - A "no-strum mode" option (pressing the fret alone counts) for beginners.
   - Gamepad/guitar: detect via the Gamepad API (poll every frame) and provide a remapping screen (click an action → press the button). Persist the mapping.
6. **Calibration:** a screen with a visual + audible metronome; the player taps along and the game computes the average audio offset.
7. **Songs:**
   - One DEMO song generated in code (a Web Audio synth: drums, bass and a synthwave lead, ~60s, 120 BPM) with a matching chart, so the game works without any external files.
   - Load a song from the player's computer: select or drag-and-drop a folder in Clone Hero format (song.ogg/mp3 + notes.chart + song.ini). Nothing is uploaded to any server.
8. **.chart parser:** read [Song] (Resolution, Offset), [SyncTrack] (BPM and time-signature changes) and [ExpertSingle]/[HardSingle]/[MediumSingle]/[EasySingle]. Convert ticks → seconds, accounting for BPM changes. Skip unknown sections without breaking.
9. **Screens:** main menu, song and


## Git
- Commit messages are written entirely in lowercase: subject, body and trailers.
