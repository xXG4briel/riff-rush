import { describe, expect, it } from 'vitest';
import { loadSongs, stemFiles, type SongFile } from '../src/songs/library';
import { addStem, fitPeak } from '../src/songs/mix';
import { fromStored, toStored } from '../src/songs/store';
import { readZip } from '../src/songs/zip';

/** Builds a zip by hand: each file stored or deflated. The CRC is left at 0; the reader does not check it. */
async function zip(files: { path: string; data: Uint8Array<ArrayBuffer>; deflate?: boolean; flags?: number }[]): Promise<Blob> {
  const local: number[] = [];
  const directory: number[] = [];
  const u16 = (n: number) => [n & 255, (n >> 8) & 255];
  const u32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
  for (const { path, data, deflate, flags = 0 } of files) {
    const name = [...new TextEncoder().encode(path)];
    const packed = deflate ? [...new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer())] : [...data];
    const method = deflate ? 8 : 0;
    const offset = local.length;
    local.push(...u32(0x04034b50), ...u16(20), ...u16(flags), ...u16(method), ...u32(0), ...u32(0), ...u32(packed.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...name, ...packed);
    directory.push(...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(flags), ...u16(method), ...u32(0), ...u32(0), ...u32(packed.length), ...u32(data.length), ...u16(name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(offset), ...name);
  }
  const end = [...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(directory.length), ...u32(local.length), ...u16(0)];
  return new Blob([new Uint8Array([...local, ...directory, ...end])]);
}

const bytes = (s: string) => new TextEncoder().encode(s);
const textOf = async (blob: Blob) => new TextDecoder().decode(await blob.arrayBuffer());

const CHART = `[Song]
{
  Name = "From chart"
  Resolution = 192
}
[SyncTrack]
{
  0 = B 120000
}
[ExpertSingle]
{
  0 = N 0 0
  192 = N 1 0
}`;

/** A one-note notes.mid: Expert green at tick 0. */
function oneNoteMidi(): Uint8Array<ArrayBuffer> {
  const name = [...bytes('PART GUITAR')];
  const guitar = [0, 0xff, 0x03, name.length, ...name, 0, 0x90, 96, 100, 60, 0x80, 96, 0, 0, 0xff, 0x2f, 0];
  const tempo = [0, 0xff, 0x51, 3, 0x07, 0xa1, 0x20, 0, 0xff, 0x2f, 0];
  const chunk = (body: number[]) => [...bytes('MTrk'), 0, 0, (body.length >> 8) & 255, body.length & 255, ...body];
  return new Uint8Array([...bytes('MThd'), 0, 0, 0, 6, 0, 1, 0, 2, 0x01, 0xe0, ...chunk(tempo), ...chunk(guitar)]);
}

const file = (path: string, data: Uint8Array<ArrayBuffer> | string = 'x'): SongFile => ({ path, file: new Blob([typeof data === 'string' ? bytes(data) : data]) });

describe('zip files', () => {
  it('reads stored and deflated entries and skips folders', async () => {
    const entries = await readZip(
      await zip([
        { path: 'Song/', data: new Uint8Array(0) },
        { path: 'Song/notes.chart', data: bytes('chart text '.repeat(50)), deflate: true },
        { path: 'Song/song.ogg', data: bytes('audio') },
        { path: '__MACOSX/Song/._song.ogg', data: bytes('junk') },
      ]),
    );
    expect(entries.map((e) => e.path)).toEqual(['Song/notes.chart', 'Song/song.ogg']);
    expect(await textOf(entries[0]!.file)).toBe('chart text '.repeat(50));
    expect(await textOf(entries[1]!.file)).toBe('audio');
  });

  it('refuses what it cannot read', async () => {
    await expect(readZip(new Blob([bytes('not a zip at all, just some text here')]))).rejects.toThrow();
    await expect(readZip(await zip([{ path: 'a.txt', data: bytes('secret'), flags: 1 }]))).rejects.toThrow();
  });
});

describe('song folders', () => {
  it('finds the stems of a split song in a fixed order, without the crowd', () => {
    const folder = new Map(['vocals.opus', 'crowd.opus', 'guitar.opus', 'song.opus', 'drums_2.opus', 'notes.mid', 'album.jpg'].map((name) => [name, new Blob([name])]));
    const names = stemFiles(folder).map((blob) => [...folder].find(([, b]) => b === blob)![0]);
    expect(names).toEqual(['song.opus', 'guitar.opus', 'drums_2.opus', 'vocals.opus']);
  });

  it('loads a notes.mid song with split audio', async () => {
    const { songs, errors } = await loadSongs([
      file('Beat/notes.mid', oneNoteMidi()),
      file('Beat/song.ini', '[song]\nname = Mid Song\nartist = Band'),
      file('Beat/song.opus'),
      file('Beat/guitar.opus'),
      file('Beat/crowd.opus'),
    ]);
    expect(errors).toEqual([]);
    expect(songs).toHaveLength(1);
    expect(songs[0]!.name).toBe('Mid Song');
    expect(songs[0]!.chart.tracks.Expert).toHaveLength(1);
    expect(songs[0]!.audioFiles).toHaveLength(2);
  });

  it('prefers notes.chart when a folder has both', async () => {
    const { songs } = await loadSongs([file('Both/notes.chart', CHART), file('Both/notes.mid', oneNoteMidi()), file('Both/song.ogg')]);
    expect(songs[0]!.chart.tracks.Expert).toHaveLength(2);
  });

  it('opens a zip as if it were unpacked', async () => {
    const archive = await zip([
      { path: 'Band - Song/notes.chart', data: bytes(CHART), deflate: true },
      { path: 'Band - Song/song.ogg', data: bytes('audio') },
    ]);
    const { songs, errors } = await loadSongs([{ path: 'Band - Song.zip', file: archive }]);
    expect(errors).toEqual([]);
    expect(songs.map((s) => [s.id, s.chart.tracks.Expert?.length])).toEqual([['Band - Song', 2]]);
  });

  it('keeps the files of a flat zip together under its name', async () => {
    const archive = await zip([
      { path: 'notes.chart', data: bytes(CHART) },
      { path: 'song.ogg', data: bytes('audio') },
    ]);
    const { songs } = await loadSongs([{ path: 'downloads/Flat.zip', file: archive }]);
    expect(songs.map((s) => s.id)).toEqual(['downloads/Flat']);
  });

  it('reports a broken zip and goes on with the other files', async () => {
    const { songs, errors } = await loadSongs([{ path: 'Bad.zip', file: new Blob([bytes('nope')]) }, file('Good/notes.chart', CHART), file('Good/song.ogg')]);
    expect(songs).toHaveLength(1);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^Bad: /);
  });

  it('says so when a chart folder has no audio', async () => {
    const { songs, errors } = await loadSongs([file('Silent/notes.mid', oneNoteMidi())]);
    expect(songs).toEqual([]);
    expect(errors).toHaveLength(1);
  });
});

describe('mixing split audio', () => {
  it('sums stems into stereo, mono on both sides, growing to the longest', () => {
    let sum = addStem(null, [new Float32Array([0.1, 0.2]), new Float32Array([0.3, 0.4])]);
    sum = addStem(sum, [new Float32Array([0.5, 0.5, 0.5])]);
    expect([...sum[0]].map((v) => +v.toFixed(2))).toEqual([0.6, 0.7, 0.5]);
    expect([...sum[1]].map((v) => +v.toFixed(2))).toEqual([0.8, 0.9, 0.5]);
  });

  it('scales the mix down only when it would clip', () => {
    const quiet = [new Float32Array([0.5, -0.9])];
    fitPeak(quiet);
    expect([...quiet[0]!]).toEqual([0.5, -0.9].map(Math.fround));
    const loud = [new Float32Array([1, -2]), new Float32Array([0.5, 0])];
    fitPeak(loud);
    expect(Math.max(...loud.flatMap((c) => [...c].map(Math.abs)))).toBeCloseTo(0.98);
  });
});

describe('saved songs', () => {
  const chart = { resolution: 192, offset: 0, tempos: [{ tick: 0, bpm: 120 }], timeSignatures: [], tracks: { Expert: [{ time: 1, mask: 1, duration: 0, beats: 0 }] } };
  const song = (audioFiles: Blob[]) => ({ id: 's', name: 'S', artist: 'A', chart, audioFiles, loadAudio: () => Promise.reject(new Error('unused')) });

  it('keeps one audio file as before and puts the others in stems', () => {
    const [a, b, c] = [new Blob(['a']), new Blob(['b']), new Blob(['c'])];
    const single = toStored(song([a]), 1)!;
    expect(single.audio).toBe(a);
    expect(single.stems).toBeUndefined();
    const split = toStored(song([a, b, c]), 1)!;
    expect(split.audio).toBe(a);
    expect(split.stems).toEqual([b, c]);
    expect(fromStored(split)!.audioFiles).toEqual([a, b, c]);
    expect(toStored(song([]), 1)).toBeNull();
  });

  it('reads entries saved before split audio existed', () => {
    const audio = new Blob(['old']);
    const restored = fromStored({ id: 'old', name: 'Old', artist: 'A', chart, audio, addedAt: 1 });
    expect(restored?.audioFiles).toEqual([audio]);
    expect(fromStored({ id: 'bad', name: 'B', artist: 'A', chart: { nope: true }, audio, addedAt: 1 })).toBeNull();
  });
});
