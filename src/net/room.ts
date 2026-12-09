// WebRTC connection through Trystero: public relays introduce the two browsers,
// then the data goes directly between them.
import type { Transport } from './duel';
import { MAX_SONG_BYTES } from './songpack';

export async function connect(roomId: string, password: string): Promise<Transport> {
  // Loaded on demand: single player never touches the network.
  const { joinRoom } = await import('trystero');
  const room = joinRoom({ appId: 'riff-rush-duel', ...(password && { password }) }, roomId);
  const channel = room.makeAction<string>('duel');
  const songs = room.makeAction<Blob | Uint8Array>('song');
  songs.onReceive(({ byteLength }) => byteLength <= MAX_SONG_BYTES);
  return {
    sendSong: (data, peer, onProgress) => songs.send(data, { target: peer, onProgress: (fraction) => onProgress(fraction) }),
    onSong: (handler) =>
      void songs.onMessage((data, { peerId }) => {
        // Received as bytes; a Blob is only ever what we send.
        if (data instanceof Blob) void data.arrayBuffer().then((buffer: ArrayBuffer) => handler(buffer, peerId));
        else handler(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer, peerId);
      }),
    onSongProgress: (handler) => void songs.onReceiveProgress((fraction, { peerId }) => handler(fraction, peerId)),
    // Messages travel as JSON text and are validated by the receiver.
    send: (message, peer) => void channel.send(JSON.stringify(message), { target: peer }).catch(() => {}),
    onMessage: (handler) =>
      void channel.onMessage((data, { peerId }) => {
        try {
          handler(JSON.parse(data), peerId);
        } catch {
          // Not JSON: ignore.
        }
      }),
    onPeerJoin: (handler) => void room.onPeerJoin(({ peerId }) => handler(peerId)),
    onPeerLeave: (handler) => void room.onPeerLeave(({ peerId }) => handler(peerId)),
    ping: (peer) => room.ping(peer),
    leave: () => void room.leave(),
  };
}
