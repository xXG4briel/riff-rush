// The invite link. The password itself is never part of it.
export interface Invite {
  room: string;
  locked: boolean;
}

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function newRoomId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => ALPHABET[byte % ALPHABET.length]).join('');
}

export function inviteLink(base: string, { room, locked }: Invite): string {
  return `${base.split('#')[0]}#room=${room}${locked ? '&locked' : ''}`;
}

export function parseInvite(hash: string): Invite | null {
  const match = /^#room=([a-z0-9]{6,32})(&locked)?$/.exec(hash);
  return match ? { room: match[1]!, locked: match[2] !== undefined } : null;
}
