---
title: Load notes.mid charts, split audio and zip files
status: in-progress
created: 2026-12-17
author: project owner
---

# Load notes.mid charts, split audio and zip files

## Context

Most charts shared by the community today (Chorus Encore, RhythmVerse) come as a `.zip` holding a `notes.mid` and the audio split into one file per instrument (`song.opus`, `guitar.opus`, `rhythm.opus`, `drums_1.opus`, `vocals.opus`...). RIFF RUSH reads only `notes.chart` with a single `song.ogg` or `song.mp3`, so these folders fail with "notes.mid charts are not supported". A hand-made chart is far better than the automatic one: a Beat It chart converted by hand had 815 Expert notes within 6 ms (median) of the guitar.

## Goal

A player drops a community chart folder or its `.zip` on the song screen and it plays, with the full mix, the four guitar difficulties, Star Power and named sections, the same as a `notes.chart` song.

## Requirements

- [x] `notes.mid` is read: the tempo map, time signatures, `PART GUITAR` (Easy, Medium, Hard, Expert), Star Power (note 116) and `[section ...]` / `[prc_...]` events.
- [x] Sustains shorter than a third of a beat become plain notes, as in other games that read these files (`sustain_cutoff_threshold` in `song.ini` overrides it).
- [x] When a folder has both `notes.chart` and `notes.mid`, `notes.chart` wins.
- [x] Split audio: every known stem in the folder (`song`, `guitar`, `rhythm`, `bass`, `keys`, `drums`, `drums_1`..`drums_4`, `vocals`, `vocals_1`, `vocals_2`) is played together. `crowd` is left out: the game has its own crowd.
- [x] `.opus` files are accepted, as stems and as bare songs for the automatic chart.
- [x] A `.zip` dropped or picked is opened in the browser and read like a folder; a zip may hold several song folders.
- [x] Songs saved in the library keep their split audio and play the same after a reload. Songs saved before this change keep working.
- [x] A duel host can send a split-audio song; the guest hears the full mix.
- [x] Nothing is uploaded: files are read only on the player's device.
- [ ] Load time and frame rate do not get worse for `notes.chart` songs; Chrome, Firefox and Edge on desktop, and phones.

## Out of scope

- `.sng` packages (a later spec if wanted).
- Instruments other than lead guitar (bass, drums, keys, vocals, pro guitar).
- Hammer-ons, pull-offs, taps and open notes: the game has none, so forced/tap markers and open notes are ignored, as in `.chart` today.
- Muting the guitar stem when the player misses.
- Album art, preview start and other `song.ini` fields not used today.

## Technical approach

- **`src/chart/midi.ts`** (new): a small Standard MIDI File reader (format 0 and 1, running status, meta and sysex events) that returns the same `Chart` as `parseChart`. Tracks are found by name (`PART GUITAR`, `EVENTS`). Section names go through the parser's existing section handling. No dependency.
- **`src/songs/zip.ts`** (new): reads the zip central directory and inflates entries with the browser's `DecompressionStream('deflate-raw')` (Chrome 80+, Firefox 113+, Safari 16.4+). Stored and deflated entries only; anything else (encryption, zip64) gives a clear error. No dependency.
- **`src/songs/library.ts`**: a chart folder is one holding `notes.chart` or `notes.mid`; audio is the list of stems found; `.zip` files in the input are expanded into `SongFile`s before grouping. `Song` gets `audioFiles: Blob[]` in place of the single `audioFile` (one entry for normal songs). `loadAudio` decodes every stem and sums them into one `AudioBuffer`, scaled down only when the summed peak passes 1 so the mix never clips.
- **`src/songs/store.ts`** (saved data change): the stored entry keeps `audio: Blob` for one file and adds `stems?: Blob[]` for split audio. Old entries read unchanged; no IndexedDB version bump.
- **`src/net/songpack.ts`** (duel protocol change): the JSON header gains `parts: number[]`, the byte size of each audio file, followed by the files back to back. A header without `parts` is one audio file, as today. The total stays under `MAX_SONG_BYTES` (60 MB); split audio of a 5 minute song is about 20 MB of Opus.
- **UI**: the file pickers also accept `.zip`; the error for `notes.mid` goes away. Texts through `tr()`.
- **Risks**: decoding 8 stems at once on a phone uses more memory (about 8 x 50 MB of PCM for a 5 minute song while mixing); stems are decoded one at a time and added into the result to keep only two buffers alive. Opus in `decodeAudioData` on older Safari is not supported; such songs show an error there.

## Acceptance criteria

- [x] Given the Beat It folder from Chorus Encore (`notes.mid` + 8 `.opus` stems), when it is dropped on the song screen, then it is listed and plays with the full mix, 815 Expert notes and 8 Star Power phrases.
- [x] Given the same `.zip` without unpacking, when it is dropped or picked, then the result is the same.
- [x] Given that song saved in the library, when the page is reloaded, then it still plays with every stem.
- [ ] Given a duel where the host picks that song, when the guest receives it, then both hear the full mix in sync.
- [x] Given a folder with `notes.chart` and `song.ogg`, then nothing changes.
- [x] Tests: MIDI reader (tempo changes, running status, note on with velocity 0, the four difficulties, Star Power, sections, sustain cutoff), zip reader (stored and deflated entries, folders), library grouping with stems and zips, stored entries with and without stems, song pack with and without `parts`.
- [x] On-screen texts in English and Portuguese (`tr()`).

## Tasks

- [x] MIDI reader and `notes.mid` to `Chart`, with tests
- [x] Zip reader, with tests
- [x] Library: chart folders with `notes.mid`, stem lists, `.opus`, zip expansion, mixing in `loadAudio`, with tests
- [x] Library storage with stems, with tests
- [x] Duel song pack with several audio parts, with tests
- [ ] File pickers accept `.zip`; check song select, practice and duel in the browser
- [x] README (supported formats), CHANGELOG, `docs/` where song loading is described

## Open questions

- None.

## Decisions

- 2026-12-17: draft written after a Beat It chart converted by hand played much better than the automatic chart.
- 2026-12-17: approved. Split audio is kept as separate files in the library and in duels (not mixed into one WAV). `.sng` packages stay out, for a later spec.
- 2026-12-17: `.chart` and `.mid` share one chart builder (`buildChart` in `src/chart/parser.ts`), so both formats time notes, sustains, Star Power and sections the same way.
