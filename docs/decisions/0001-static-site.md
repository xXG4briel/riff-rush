# 0001. A static site on GitHub Pages

- Status: accepted
- Date: 2026-12-09

## Context
The game must cost nothing to run and be easy for anyone to fork and host.

## Decision
RIFF RUSH is a static site built by Vite and deployed to GitHub Pages by GitHub Actions. The build uses a relative base (`./`), so it works under any sub-path. There is no server of our own.

## Consequences
- Hosting is free and a fork deploys with one setting (Pages → Source → GitHub Actions).
- Anything that needs shared state (accounts, rankings, presence) would need an outside service, and a new decision record.
