# 0005. No bundled music; songs never leave the player's device

- Status: accepted
- Date: 2026-12-09

## Context
Copyrighted music cannot be shipped in an MIT repository, and uploading players' files would make us a host of copyrighted content.

## Decision
The repository contains no copyrighted music. Players add MP3/OGG files (an automatic chart is generated) or Clone Hero folders. Files are read locally and kept in IndexedDB. Duels identify a chart by a hash of its notes (`chartHash` in `src/net/duel.ts`), never by uploading it.

## Consequences
- In a duel the host may send the song directly to the guest (peer to peer, never through a server); the UI reminds hosts to share only what they have the right to.
