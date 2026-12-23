import { defineConfig } from 'vite';

// Stage 0 baseline (phase-0 T0.1), base path added in stage 7 (T7.10): a
// relative base serves the GitHub Pages project subpath, local preview and
// any other static host without configuration.
export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
  },
});
