import { defineConfig, devices } from '@playwright/test'

// End-to-end tests drive the real portal against the Firebase emulators.
// Run them with `npm run e2e`, which starts the emulators, seeds them, and
// then runs Playwright (see package.json). The dev server reads
// .env.development, so it can only ever talk to the emulators.
//
// PW_CHANNEL=chrome (or msedge) uses a browser already on the machine instead
// of Playwright's downloaded Chromium.
const channel = process.env.PW_CHANNEL

export default defineConfig({
  testDir: 'tests/e2e',
  // One emulator, one data set: tests that change data must not overlap.
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  timeout: 30_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], ...(channel ? { channel } : {}) },
    },
  ],
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
})
