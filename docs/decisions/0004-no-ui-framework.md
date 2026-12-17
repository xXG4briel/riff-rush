# 0004. Screens in plain TypeScript, no UI framework

- Status: accepted
- Date: 2026-12-09

## Context
Menus are few and simple; the hot path is the canvas. A UI framework would add weight and a second way of thinking about state.

## Decision
Screens are functions that build DOM with a tiny helper (`h()` in `src/ui/dom.ts`) and return a `Screen` (`element`, optional `frame`, `action`, `back`, `dispose`). Text is always set as text, never as HTML. Every string is written in both languages in place: `tr('Play', 'Jogar')`.

## Consequences
- No build-time magic and a small bundle.
- A screen that watches something (a timer, the lobby) must undo it in `dispose`.
