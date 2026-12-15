// The invite link. The password itself is never part of it.
import { DIFFICULTIES, type Difficulty } from '../chart/types';

export interface Invite {
  room: string;
  locked: boolean;
  /** What the host picked, shown to the invited player before connecting. Only a hint: the room's rules decide. */
  song?: string;
  difficulty?: Difficulty;
}

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
/** Song titles in links are cut to this many characters. */
const MAX_SONG = 80;

export function newRoomId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => ALPHABET[byte % ALPHABET.length]).join('');
}

/**
 * Links go to the duel/ page next to the game, which gives chat apps a challenge to show
 * in their preview and then forwards to the game with the same fragment.
 */
export function inviteLink(base: string, { room, locked, song, difficulty }: Invite): string {
  const page = new URL('duel/', base.split('#')[0]!.split('?')[0]!);
  const parts = [`room=${room}`];
  if (locked) parts.push('locked');
  if (song) parts.push(`song=${encodeURIComponent(song.slice(0, MAX_SONG))}`);
  if (difficulty) parts.push(`level=${difficulty}`);
  return `${page.href}#${parts.join('&')}`;
}

export function parseInvite(hash: string): Invite | null {
  if (!hash.startsWith('#')) return null;
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(hash.slice(1));
  } catch {
    return null;
  }
  const room = params.get('room');
  if (!room || !/^[a-z0-9]{6,32}$/.test(room)) return null;
  const invite: Invite = { room, locked: params.has('locked') };
  const song = params.get('song')?.trim().slice(0, MAX_SONG);
  if (song) invite.song = song;
  const level = params.get('level');
  if (DIFFICULTIES.includes(level as Difficulty)) invite.difficulty = level as Difficulty;
  return invite;
}
