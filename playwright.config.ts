import { defineConfig } from '@playwright/test';

// E2E tests land from Stage 4 onward (ROADMAP §7); this config only wires
// the test directory and a preview server so `npm run test:e2e` is usable.
//
// The browser matrix (T7.7) picks the engine with SIEGE_BROWSER plus the
// matching CLI flag, e.g. `SIEGE_BROWSER=firefox npx playwright test
// --browser=firefox`. Chrome (the default) needs GPU args this machine's
// distro lacks without them; other engines run with defaults.
// The tsconfig has no Node types, so reach for process through globalThis.
const engine =
  (globalThis as { process?: { env: Record<string, string | undefined> } })
    .process?.env.SIEGE_BROWSER ?? 'chrome';
const chrome = engine === 'chrome';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  // Each test renders the game; more at once would starve the GPU.
  workers: 3,
  timeout: 150_000,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4173',
    ...(chrome && {
      // This machine's distro has no bundled Playwright Chromium build
      // ("does not support chromium on ubuntu20.04-x64"); drive system Chrome.
      channel: 'chrome',
      launchOptions: {
        // Software rendering is too slow to play a level in reasonable time.
        args: ['--use-angle=vulkan', '--enable-gpu', '--ignore-gpu-blocklist'],
      },
    }),
  },
  webServer: {
    command: 'npm run build && npm run preview',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
  },
});
