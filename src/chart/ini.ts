export interface SongIni {
  name?: string;
  artist?: string;
  /** Chart delay in milliseconds. */
  delay: number;
  /** Notes shorter than this many ticks are not sustains; 0 when not set. */
  sustainCutoff: number;
}

export function parseSongIni(text: string): SongIni {
  const values = new Map<string, string>();
  let inSong = false;
  for (const raw of text.replace(/^﻿/, '').split(/\r\n|\r|\n/)) {
    const line = raw.trim();
    if (line.startsWith('[')) {
      inSong = line.toLowerCase() === '[song]';
      continue;
    }
    const eq = line.indexOf('=');
    if (inSong && eq > 0) values.set(line.slice(0, eq).trim().toLowerCase(), line.slice(eq + 1).trim());
  }
  return {
    name: values.get('name') || undefined,
    artist: values.get('artist') || undefined,
    delay: Number(values.get('delay')) || 0,
    sustainCutoff: Number(values.get('sustain_cutoff_threshold')) || 0,
  };
}
