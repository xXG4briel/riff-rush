# Decision records

Short notes on the choices that shape RIFF RUSH: what was decided, why, and what it costs.
Read them before proposing a change that goes against one; if a decision no longer holds,
write a new record that replaces it instead of editing the old one.

| # | Decision | Status |
| --- | --- | --- |
| [0001](0001-static-site.md) | A static site on GitHub Pages | Accepted |
| [0002](0002-audio-clock.md) | The audio clock is the game clock | Accepted |
| [0003](0003-rendering.md) | PixiJS for the highway, three.js for the stage | Accepted |
| [0004](0004-no-ui-framework.md) | Screens in plain TypeScript, no UI framework | Accepted |
| [0005](0005-no-bundled-music.md) | No bundled music; songs never leave the player's device | Accepted |
| [0006](0006-duel-webrtc.md) | Duels over WebRTC with Trystero | Accepted |

## Template

```md
# NNNN. Title

- Status: proposed | accepted | replaced by NNNN
- Date: YYYY-MM-DD

## Context
What forces the decision.

## Decision
What we do.

## Consequences
What gets easier, what gets harder, what we give up.
```
