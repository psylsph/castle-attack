import { defineConfig } from 'vite';

// Stage 0 baseline (phase-0 T0.1). Kept minimal on purpose — later stages
// may add base path, asset handling, manual chunks, etc.
export default defineConfig({
  build: {
    target: 'es2022',
  },
});
