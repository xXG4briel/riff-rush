// WebRTC connection through Trystero: public relays introduce the two browsers,
// then the data goes directly between them.
import type { Transport } from './duel';

export async function connect(roomId: string, password: string): Promise<Transport> {
  // Loaded on demand: single player never touches the network.
  const { joinRoom } = await import('trystero');
  const room = joinRoom({ appId: 'riff-rush-duel', ...(password && { password }) }, roomId);
  const channel = room.makeAction<string>('duel');
  return {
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
