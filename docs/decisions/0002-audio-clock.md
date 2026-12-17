# 0002. The audio clock is the game clock

- Status: accepted
- Date: 2026-12-09

## Context
A rhythm game is judged in tens of milliseconds. `Date.now()` and summed frame times drift from what the player hears, especially when frames drop or the tab is throttled.

## Decision
Game time always comes from `AudioContext.currentTime`, minus the player's calibration offset. Songs are decoded with `decodeAudioData` and played through an `AudioBufferSourceNode`. Frames only *read* the clock.

## Consequences
- Judgement matches the audio even at low frame rates.
- Pause, practice speed and duels are built on the audio clock too; never introduce a second clock.
