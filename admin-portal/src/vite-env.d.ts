/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_FIREBASE_API_KEY: string
  readonly VITE_FIREBASE_AUTH_DOMAIN: string
  readonly VITE_FIREBASE_PROJECT_ID: string
  readonly VITE_FIREBASE_STORAGE_BUCKET: string
  readonly VITE_FIREBASE_MESSAGING_SENDER_ID: string
  readonly VITE_FIREBASE_APP_ID: string
  readonly VITE_RECAPTCHA_SITE_KEY?: string
  readonly VITE_USE_EMULATORS?: string
  /** Added to every emulator port, for a second set (scripts/e2e-rig.mjs). */
  readonly VITE_EMULATOR_PORT_OFFSET?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
