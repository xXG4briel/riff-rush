import { defineConfig } from 'vite';

// Relative base so the build works under any GitHub Pages sub-path.
// duel/ is the page invite links point to: its own social preview (a challenge), then straight into the game.
export default defineConfig({
  base: './',
  build: {
    rollupOptions: {
      input: { main: 'index.html', duel: 'duel/index.html' },
    },
  },
});
