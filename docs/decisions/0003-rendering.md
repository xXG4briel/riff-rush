# 0003. PixiJS for the highway, three.js for the stage

- Status: accepted
- Date: 2026-12-13

## Context
The highway is many simple sprites in a fake 3D perspective and must hold 60 FPS on modest hardware. The band behind it is real 3D.

## Decision
The highway is drawn with PixiJS (WebGL) and its own projection (`src/render/projection.ts`). The stage band is a separate three.js canvas behind it, built in code (no model files), loaded only in Play mode and with a lighter quality on phones.

## Consequences
- Two renderers to keep in step (both read the same audio clock).
- The stage can be switched off or simplified without touching gameplay.
