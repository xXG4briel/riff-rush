# 0006. Duels over WebRTC with Trystero

- Status: accepted
- Date: 2026-12-09

## Context
A 1x1 duel needs two browsers to exchange scores live, without a server of our own.

## Decision
Browsers connect directly over WebRTC. [Trystero](https://github.com/dmotz/trystero) introduces them through public relays (no account). Each player plays on their own audio clock; only progress, scores and (optionally) the song travel. Full study: [docs/multiplayer.md](../multiplayer.md).

## Consequences
- Free, and nothing of a duel is stored anywhere.
- Each player can see the other's IP address (shown in the UI). Some networks block direct connections (no TURN server).
