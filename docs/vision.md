# Vision and scope

RIFF RUSH is a browser-based five-fret guitar rhythm game, open source under the MIT license, inspired by the plastic-guitar games of the 2000s. It must cost nothing to run, ship no copyrighted music and use no brand of a commercial game. The look is a dark rock stage: a lit band behind a 3D highway, with neon touches.

## Original MVP

The first scope of the project, kept here as the reference for how the game must behave.

| # | Area | What it asked for | Status |
| --- | --- | --- | --- |
| 1 | Highway | 5 coloured lanes (green, red, yellow, blue, orange), notes coming toward the player in 3D perspective, a strike line with 5 fret buttons, sustains | Done |
| 2 | Clock and sync | Game time always from `AudioContext.currentTime`; audio decoded with `decodeAudioData` and played through an `AudioBufferSourceNode`; a calibration offset in ms | Done |
| 3 | Judgement | Perfect ±40 ms, Good ±80 ms, otherwise Miss; chords need every fret; a strum with no note is an overstrum and breaks the combo | Done |
| 4 | Scoring | 50 points per note, multiplier 1x to 4x every 10 hits in a row, combo, hit percentage, a rock meter that fails the player when empty | Done, plus Star Power (up to 8x) |
| 5 | Controls | Keyboard (frets A S D F G, strum Enter or ↑/↓), no-strum mode for beginners, Gamepad API polled every frame, a remapping screen, saved mapping | Done, plus touch on phones |
| 6 | Calibration | A visual and audible metronome; the player taps along and the game averages the offset | Done |
| 7 | Songs | A demo song generated in code; loading Clone Hero folders from the player's computer, nothing uploaded | Folders done. The demo song was dropped; an MP3/OGG with an automatic chart replaces it |
| 8 | `.chart` parser | `[Song]` (Resolution, Offset), `[SyncTrack]` (BPM and time signature changes), `[Expert/Hard/Medium/EasySingle]`, ticks to seconds across BPM changes, unknown sections skipped | Done |
| 9 | Screens | Main menu, song select and the rest of the menus | Done |

## Added since

- Practice mode: pick a section and slow it down.
- Duel 1x1 by link, peer to peer, with both highways side by side.
- A 3D band on stage behind the highway (or a spinning record on lighter devices).
- Neck and note styles, Star Power effects, applause and boos from the crowd.
- A first-visit tutorial, English and Brazilian Portuguese, dark and light menus.

## Next

See the roadmap in the [README](../README.md#roadmap). The optional online features (Google sign-in, leaderboard, open rooms) live on the `feature/online` branch.
