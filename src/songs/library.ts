import { demoChart, DEMO_DURATION } from '../audio/demoScore';
import { renderDemoSong } from '../audio/demoSynth';
import { audioContext } from '../audio/engine';
import { generateChart } from '../chart/auto';
import { parseSongIni } from '../chart/ini';
import { parseChart } from '../chart/parser';
import type { Chart } from '../chart/types';
import type { PackedSong } from '../net/songpack';

export interface Song {
  id: string;
  name: string;
  artist: string;
  chart: Chart;
  loadAudio(): Promise<AudioBuffer>;
  /** The audio file as the player loaded it; absent for the built-in demo. Lets a duel host share the song. */
  audioFile?: Blob;
}

export interface SongFile {
  /** Path including folders, with `/` separators. */
  path: string;
  file: Blob;
}

export interface LoadResult {
  songs: Song[];
  errors: string[];
}

export function demoSong(): Song {
  let rendered: Promise<AudioBuffer> | null = null;

  return {
    id: 'demo',
    name: 'Chrome Horizon (demo)',
    artist: `RIFF RUSH synth · ${Math.round(DEMO_DURATION)}s`,
    chart: demoChart(),
    loadAudio: () => (rendered ??= renderDemoSong(audioContext().sampleRate)),
  };
}

/** Reads text honouring UTF-16 byte-order marks, which some chart tools write. */
async function readText(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(encoding).decode(bytes);
}

const AUDIO_FILE = /\.(mp3|ogg|wav|flac|m4a)$/;

const decode = async (file: Blob) => audioContext().decodeAudioData(await file.arrayBuffer());

/** Builds a song from a bare audio file by detecting its beats. `Artist - Title.mp3` is understood. */
async function autoSong(path: string, fileName: string, file: Blob, step: (part: number) => Promise<void>): Promise<Song> {
  await step(0);
  const buffer = await decode(file);
  await step(0.4);
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const chart = generateChart(channels, buffer.sampleRate);
  if (!chart.tracks.Expert?.length) throw new Error('no beats detected.');
  const base = fileName.replace(/\.[^.]+$/, '');
  const [first, ...rest] = base.split(' - ');
  return {
    id: path,
    name: rest.length ? rest.join(' - ') : base,
    artist: `${rest.length ? first : 'Unknown artist'} · auto chart`,
    chart,
    loadAudio: () => decode(file),
    audioFile: file,
  };
}

/** A song sent by a duel host: the chart and audio come from the other player. */
export function receivedSong(packed: PackedSong, id: string): Song {
  return { id, name: packed.name, artist: packed.artist, chart: packed.chart, loadAudio: () => decode(packed.audio), audioFile: packed.audio };
}

/**
 * Every folder holding a `notes.chart` is one song; audio files in other folders
 * get a generated chart. Files are only read locally.
 */
export async function loadSongs(files: readonly SongFile[], onProgress?: (fraction: number) => void): Promise<LoadResult> {
  const folders = new Map<string, Map<string, Blob>>();
  const names = new Map<Blob, string>();
  for (const { path, file } of files) {
    const slash = path.lastIndexOf('/');
    const folder = path.slice(0, Math.max(0, slash));
    const entry = folders.get(folder) ?? new Map<string, Blob>();
    const name = path.slice(slash + 1);
    entry.set(name.toLowerCase(), file);
    names.set(file, name);
    folders.set(folder, entry);
  }

  const result: LoadResult = { songs: [], errors: [] };
  // One unit of work per song; a paint is allowed between steps so the bar can move.
  let total = 0;
  for (const entry of folders.values()) total += entry.has('notes.chart') ? 1 : [...entry.keys()].filter((key) => AUDIO_FILE.test(key)).length;
  let done = 0;
  const step = async (part: number) => {
    onProgress?.(total === 0 ? 1 : Math.min(1, (done + part) / total));
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  for (const [folder, entry] of folders) {
    const chartFile = entry.get('notes.chart');
    if (!chartFile) {
      // A `.mid` song folder holds instrument stems, not songs of their own.
      if (entry.has('notes.mid')) {
        result.errors.push(`${folder || 'Folder'}: notes.mid charts are not supported.`);
        continue;
      }
      for (const [key, file] of entry) {
        if (!AUDIO_FILE.test(key)) continue;
        const name = names.get(file)!;
        try {
          result.songs.push(await autoSong(folder ? `${folder}/${name}` : name, name, file, step));
        } catch (error) {
          result.errors.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
        } finally {
          done++;
        }
      }
      continue;
    }
    await step(0);
    done++;
    const label = folder.split('/').pop() || 'Untitled';
    const audioFile = entry.get('song.ogg') ?? entry.get('song.mp3');
    if (!audioFile) {
      result.errors.push(`${label}: song.ogg or song.mp3 not found.`);
      continue;
    }
    try {
      const iniFile = entry.get('song.ini');
      const ini = iniFile ? parseSongIni(await readText(iniFile)) : { delay: 0, name: undefined, artist: undefined };
      const chart = parseChart(await readText(chartFile), ini.delay / 1000);
      if (Object.keys(chart.tracks).length === 0) {
        result.errors.push(`${label}: notes.chart has no 5-fret guitar track.`);
        continue;
      }
      result.songs.push({
        id: folder || label,
        name: ini.name ?? label,
        artist: ini.artist ?? 'Unknown artist',
        chart,
        loadAudio: () => decode(audioFile),
        audioFile,
      });
    } catch (error) {
      result.errors.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  onProgress?.(1);
  if (result.songs.length === 0 && result.errors.length === 0) result.errors.push('No audio file or notes.chart found there.');
  return result;
}

export function filesFromInput(list: FileList): SongFile[] {
  return [...list].map((file) => ({ path: file.webkitRelativePath || file.name, file }));
}

async function walk(entry: FileSystemEntry, out: SongFile[]): Promise<void> {
  const path = entry.fullPath.replace(/^\//, '');
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    out.push({ path, file });
    return;
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  // readEntries returns results in batches until it yields an empty one.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (batch.length === 0) return;
    for (const child of batch) await walk(child, out);
  }
}

export async function filesFromDrop(data: DataTransfer): Promise<SongFile[]> {
  // Entries must be collected synchronously: the DataTransfer is emptied after the event.
  const entries = [...data.items].map((item) => item.webkitGetAsEntry()).filter((e): e is FileSystemEntry => e !== null);
  const out: SongFile[] = [];
  for (const entry of entries) await walk(entry, out);
  return out;
}
