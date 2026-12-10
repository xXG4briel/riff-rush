// The player's song library, kept in this browser (IndexedDB) so songs do not have to be
// loaded again on every visit. Nothing leaves the computer. Every failure is quiet:
// without storage (private windows, full disk) the game simply forgets the songs.
import { parseChartData } from '../net/songpack';
import { audioContext } from '../audio/engine';
import type { Song } from './library';

const DB_NAME = 'riff-rush';
const STORE = 'songs';

interface StoredSong {
  id: string;
  name: string;
  artist: string;
  chart: unknown;
  audio: Blob;
  addedAt: number;
}

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((error: unknown) => {
    opening = null;
    throw error;
  });
  return opening;
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE, mode);
    const request = work(transaction.objectStore(STORE));
    transaction.oncomplete = () => resolve(request ? request.result : undefined);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

/** Songs saved on earlier visits, oldest first. Broken entries are skipped. */
export async function loadStoredSongs(): Promise<Song[]> {
  try {
    const stored = ((await run<StoredSong[]>('readonly', (store) => store.getAll() as IDBRequest<StoredSong[]>)) ?? []).sort((a, b) => a.addedAt - b.addedAt);
    return stored.flatMap(({ id, name, artist, chart, audio }) => {
      const parsed = parseChartData(chart);
      if (!parsed || !(audio instanceof Blob)) return [];
      return [{ id, name, artist, chart: parsed, audioFile: audio, loadAudio: async () => audioContext().decodeAudioData(await audio.arrayBuffer()) }];
    });
  } catch {
    return [];
  }
}

/** Saves songs for the next visit. Songs without their audio file cannot be saved. */
export async function storeSongs(songs: readonly Song[]): Promise<void> {
  const keep = songs.filter((song) => song.audioFile);
  if (keep.length === 0) return;
  try {
    // Asks the browser not to evict the library when space runs low.
    void navigator.storage?.persist?.().catch(() => false);
    const now = Date.now();
    await run('readwrite', (store) => {
      keep.forEach((song, i) => {
        const entry: StoredSong = { id: song.id, name: song.name, artist: song.artist, chart: song.chart, audio: song.audioFile!, addedAt: now + i };
        store.put(entry);
      });
    });
  } catch {
    // Not saved: the song still plays during this visit.
  }
}

export async function forgetSong(id: string): Promise<void> {
  try {
    await run('readwrite', (store) => {
      store.delete(id);
    });
  } catch {
    // Already gone or no storage.
  }
}

/** Adds songs to the list (a song loaded again replaces the old copy) and saves them. */
export function addToLibrary(library: Song[], songs: readonly Song[]): void {
  for (const song of songs) {
    const existing = library.findIndex((s) => s.id === song.id);
    if (existing >= 0) library[existing] = song;
    else library.push(song);
  }
  void storeSongs(songs);
}
