import { defineConfig, devices } from '@playwright/test'

import { applyRigEnv } from './scripts/e2e-rig.mjs'

// End-to-end tests drive the real portal against the Firebase emulators.
// Run them with `npm run e2e`, which starts the emulators, seeds them, and
// then runs Playwright (see package.json). The dev server reads
// .env.development, so it can only ever talk to the emulators.
//
// PW_CHANNEL=chrome (or msedge) uses a browser already on the machine instead
// of Playwright's downloaded Chromium.
const channel = process.env.PW_CHANNEL

// E2E_RIG=1 (or 2…) runs against a second set of emulators on shifted
// ports, with its own dev server, so several runs can go on at once
// (scripts/e2e-rig.mjs). This also points the test helpers at that set.
const ports = applyRigEnv()

// CSP_CHECK=1 serves the build in dist/ under the live site's security
// headers instead of the dev server. Build it for the emulators first:
//   npx vite build --mode development && CSP_CHECK=1 npm run e2e
const cspCheck = Boolean(process.env.CSP_CHECK)
const origin = `http://127.0.0.1:${cspCheck ? ports.preview : ports.web}`

export default defineConfig({
  testDir: 'tests/e2e',
  // Each rig keeps its own traces and screenshots; a run empties its folder.
  outputDir: ports.number === 0 ? 'test-results' : `test-results-rig${ports.number}`,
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
      ? `npx vite preview --host 127.0.0.1 --port ${ports.preview} --strictPort`
      : `npm run dev -- --host 127.0.0.1 --port ${ports.web} --strictPort`,
    env: { VITE_EMULATOR_PORT_OFFSET: String(ports.offset) },
    url: origin,
    // Never reuse a preview server: it may be serving older headers.
    reuseExistingServer: !cspCheck && !process.env.CI,
    timeout: 120_000,
  },
})
