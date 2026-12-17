# Specs

Spec-driven development: first the what and the why, then the code.

## When to write a spec

Large features only: a new screen, a new game mode, a change to the duel protocol, or a change to saved data (settings, the song library). Bug fixes and visual tweaks need no spec.

## Workflow

1. **Draft**: copy `_template.md` to `YYYY-MM-DD-<slug>.md` and fill it in. Open doubts go under "Open questions"; they never become assumptions.
2. **Approval**: the spec is reviewed and its status becomes `approved`. No code before that.
3. **Implementation**: on a `feature/<slug>` branch, follow the tasks, checking `[x]` as each one is done.
4. **Divergence**: if the implementation must depart from the spec, update the spec first (with approval) and log it under "Decisions".
5. **Done**: verify every acceptance criterion, set status to `done`, then merge into `main` and push.

## Status

`draft` → `approved` → `in-progress` → `done` (or `dropped`, with the reason)

## Index

| Spec | Status | Summary |
|---|---|---|
| [Load notes.mid charts, split audio and zip files](2026-12-17-midi-charts.md) | in-progress | Community charts with `notes.mid`, one audio file per instrument, `.opus` and `.zip` |
