import { defineConfig } from '@playwright/test';

// E2E tests land from Stage 4 onward (ROADMAP §7); this config only wires
// the test directory and a preview server so `npm run test:e2e` is usable.
export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4173',
    // This machine's distro has no bundled Playwright Chromium build
    // ("does not support chromium on ubuntu20.04-x64"); drive system Chrome.
    channel: 'chrome',
  },
  webServer: {
    command: 'npm run preview',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
  },
});
