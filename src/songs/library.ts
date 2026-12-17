import { tr } from '../i18n';
import { generateChart } from '../chart/auto';
import { parseSongIni } from '../chart/ini';
import { parseMidiChart } from '../chart/midi';
import { parseChart } from '../chart/parser';
import type { Chart } from '../chart/types';
import type { PackedSong } from '../net/songpack';
import { decodeSongAudio } from './mix';
import { readZip } from './zip';

export interface Song {
  id: string;
  name: string;
  artist: string;
  chart: Chart;
  loadAudio(): Promise<AudioBuffer>;
  /** The audio as the player loaded it, one file or one per instrument; lets a duel host share the song. */
  audioFiles?: Blob[];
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

/** Reads text honouring UTF-16 byte-order marks, which some chart tools write. */
async function readText(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  return new TextDecoder(encoding).decode(bytes);
}

const AUDIO_FILE = /\.(mp3|ogg|opus|wav|flac|m4a)$/;

/**
 * Audio files of a chart folder, which may split the song into one file per instrument.
 * The crowd is left out: the game has its own.
 */
const STEMS = ['song', 'guitar', 'rhythm', 'bass', 'keys', 'drums', 'drums_1', 'drums_2', 'drums_3', 'drums_4', 'vocals', 'vocals_1', 'vocals_2'];
const STEM_FILE = /^([a-z0-9_]+)\.(mp3|ogg|opus|wav|flac|m4a)$/;

/** The stems of a chart folder, in a fixed order, one file per stem. */
export function stemFiles(entry: ReadonlyMap<string, Blob>): Blob[] {
  const found = new Map<string, Blob>();
  for (const [name, file] of entry) {
    const stem = STEM_FILE.exec(name)?.[1];
    if (stem && STEMS.includes(stem) && !found.has(stem)) found.set(stem, file);
  }
  return STEMS.flatMap((stem) => found.get(stem) ?? []);
}

const decode = (file: Blob) => decodeSongAudio([file]);

/** Replaces every .zip with the files inside it, as if the player had unpacked it there. */
async function expandZips(files: readonly SongFile[], errors: string[]): Promise<SongFile[]> {
  const out: SongFile[] = [];
  for (const item of files) {
    if (!/\.zip$/i.test(item.path)) {
      out.push(item);
      continue;
    }
    const slash = item.path.lastIndexOf('/');
    const folder = item.path.slice(0, Math.max(0, slash));
    const name = item.path.slice(slash + 1).replace(/\.zip$/i, '');
    try {
      for (const entry of await readZip(item.file)) {
        // Files at the top of the zip get a folder named after it, so they stay one song.
        const inner = entry.path.includes('/') ? entry.path : `${name}/${entry.path}`;
        out.push({ path: folder ? `${folder}/${inner}` : inner, file: entry.file });
      }
    } catch (error) {
      errors.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return out;
}

/** Builds a song from a bare audio file by detecting its beats. `Artist - Title.mp3` is understood. */
async function autoSong(path: string, fileName: string, file: Blob, step: (part: number) => Promise<void>): Promise<Song> {
  await step(0);
  const buffer = await decode(file);
  await step(0.4);
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const chart = generateChart(channels, buffer.sampleRate);
  if (!chart.tracks.Expert?.length) throw new Error(tr('no beats detected.', 'nenhuma batida detectada.'));
  const base = fileName.replace(/\.[^.]+$/, '');
  const [first, ...rest] = base.split(' - ');
  return {
    id: path,
    name: rest.length ? rest.join(' - ') : base,
    artist: `${rest.length ? first : 'Unknown artist'} · auto chart`,
    chart,
    loadAudio: () => decode(file),
    audioFiles: [file],
  };
}

/** A song sent by a duel host: the chart and audio come from the other player. */
export function receivedSong(packed: PackedSong, id: string): Song {
  return { id, name: packed.name, artist: packed.artist, chart: packed.chart, loadAudio: () => decodeSongAudio(packed.audio), audioFiles: packed.audio };
}

/**
 * Every folder holding a `notes.chart` or `notes.mid` is one song; audio files in other
 * folders get a generated chart. Zip files are opened in place. Files are only read locally.
 */
export async function loadSongs(input: readonly SongFile[], onProgress?: (fraction: number) => void): Promise<LoadResult> {
  const result: LoadResult = { songs: [], errors: [] };
  const files = await expandZips(input, result.errors);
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

  // One unit of work per song; a paint is allowed between steps so the bar can move.
  let total = 0;
  for (const entry of folders.values()) total += entry.has('notes.chart') || entry.has('notes.mid') ? 1 : [...entry.keys()].filter((key) => AUDIO_FILE.test(key)).length;
  let done = 0;
  const step = async (part: number) => {
    onProgress?.(total === 0 ? 1 : Math.min(1, (done + part) / total));
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  for (const [folder, entry] of folders) {
    // A .chart is preferred when a folder has both: it is the one written for games like this.
    const chartFile = entry.get('notes.chart');
    const midiFile = chartFile ? undefined : entry.get('notes.mid');
    if (!chartFile && !midiFile) {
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
    const audioFiles = stemFiles(entry);
    if (audioFiles.length === 0) {
      result.errors.push(`${label}: ${tr('no audio found (song.ogg, song.mp3 or song.opus).', 'nenhum áudio encontrado (song.ogg, song.mp3 ou song.opus).')}`);
      continue;
    }
    try {
      const iniFile = entry.get('song.ini');
      const ini = iniFile ? parseSongIni(await readText(iniFile)) : { delay: 0, sustainCutoff: 0, name: undefined, artist: undefined };
      const chart = chartFile
        ? parseChart(await readText(chartFile), ini.delay / 1000)
        : parseMidiChart(new Uint8Array(await midiFile!.arrayBuffer()), { extraOffset: ini.delay / 1000, sustainCutoff: ini.sustainCutoff });
      if (Object.keys(chart.tracks).length === 0) {
        const file = chartFile ? 'notes.chart' : 'notes.mid';
        result.errors.push(`${label}: ${tr(`${file} has no 5-fret guitar track.`, `o ${file} não tem faixa de guitarra de 5 trastes.`)}`);
        continue;
      }
      result.songs.push({
        id: folder || label,
        name: ini.name ?? label,
        artist: ini.artist ?? 'Unknown artist',
        chart,
        loadAudio: () => decodeSongAudio(audioFiles),
        audioFiles,
      });
    } catch (error) {
      result.errors.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  onProgress?.(1);
  if (result.songs.length === 0 && result.errors.length === 0) result.errors.push(tr('No audio file or chart found there.', 'Nenhum arquivo de áudio ou chart encontrado ali.'));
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
