import { defineConfig, devices } from '@playwright/test'

// End-to-end tests drive the real portal against the Firebase emulators.
// Run them with `npm run e2e`, which starts the emulators, seeds them, and
// then runs Playwright (see package.json). The dev server reads
// .env.development, so it can only ever talk to the emulators.
//
// PW_CHANNEL=chrome (or msedge) uses a browser already on the machine instead
// of Playwright's downloaded Chromium.
const channel = process.env.PW_CHANNEL

// CSP_CHECK=1 serves the build in dist/ under the live site's security
// headers instead of the dev server. Build it for the emulators first:
//   npx vite build --mode development && CSP_CHECK=1 npm run e2e
const cspCheck = Boolean(process.env.CSP_CHECK)
const origin = cspCheck ? 'http://127.0.0.1:4173' : 'http://127.0.0.1:5173'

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
    baseURL: origin,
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
    command: cspCheck
      ? 'npx vite preview --host 127.0.0.1'
      : 'npm run dev -- --host 127.0.0.1',
    url: origin,
    // Never reuse a preview server: it may be serving older headers.
    reuseExistingServer: !cspCheck && !process.env.CI,
    timeout: 120_000,
  },
})
