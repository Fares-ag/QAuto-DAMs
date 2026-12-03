import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'

import { defineConfig } from 'vitest/config'

/**
 * The response headers the live site sends (firebase.json), for
 * `npm run e2e:csp`: the tests then run against a production build served
 * under the real Content-Security-Policy, with only the local emulator
 * addresses added.
 */
function liveSiteHeaders(): Record<string, string> {
  const raw = readFileSync(new URL('../firebase.json', import.meta.url), 'utf8')
  const config = JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw) as {
    hosting: {
      headers: { source: string; headers: { key: string; value: string }[] }[]
    }[]
  }
  const headers: Record<string, string> = {}
  for (const { key, value } of config.hosting[0]?.headers[0]?.headers ?? []) {
    headers[key] =
      key === 'Content-Security-Policy'
        ? value
            .replace("connect-src 'self'", "connect-src 'self' http://127.0.0.1:*")
            .replace("img-src 'self'", "img-src 'self' http://127.0.0.1:*")
        : value
  }
  return headers
}

// A dev server for a second set of emulators (scripts/e2e-rig.mjs) keeps its
// own cache folder: Vite allows one dev server per cache folder.
const rigOffset = Number(process.env.VITE_EMULATOR_PORT_OFFSET ?? 0) || 0

export default defineConfig({
  ...(rigOffset === 0 ? {} : { cacheDir: `node_modules/.vite-rig-${rigOffset}` }),
  plugins: [
    // Must run before the React plugin: it generates src/routeTree.gen.ts
    // from the files in src/routes.
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    tailwindcss(),
  ],
  resolve: {
    // "@/..." comes from tsconfig.app.json "paths".
    tsconfigPaths: true,
  },
  // Pre-bundle the heavier libraries when the dev server starts, so the
  // first page that uses one does not trigger a rebuild and a reload.
  optimizeDeps: {
    include: ['recharts', 'qrcode', 'signature_pad', 'read-excel-file/browser'],
  },
  server: { port: 5173, strictPort: true },
  preview: {
    port: 4173,
    strictPort: true,
    headers: process.env.CSP_CHECK ? liveSiteHeaders() : undefined,
  },
  build: {
    sourcemap: false,
    target: 'es2023',
    // The Firebase SDK alone is ~680 kB (about 200 kB gzipped) and cannot be
    // split further; it sits in its own long-cached chunk.
    chunkSizeWarningLimit: 800,
    rolldownOptions: {
      output: {
        // Keep the big, rarely-changing libraries in their own files so a
        // portal release does not make browsers download Firebase again.
        codeSplitting: {
          groups: [
            {
              name: 'firebase',
              test: /node_modules[\\/](@firebase|firebase)[\\/]/,
              priority: 30,
            },
            {
              name: 'react',
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 20,
            },
            { name: 'tanstack', test: /node_modules[\\/]@tanstack[\\/]/, priority: 10 },
          ],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/unit/setup.ts'],
    restoreMocks: true,
  },
})
