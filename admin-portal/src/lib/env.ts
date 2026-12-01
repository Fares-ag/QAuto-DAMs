import type { FirebaseOptions } from 'firebase/app'

const env = import.meta.env

/** True when Auth, Firestore, Storage and Functions point at the local emulators. */
export const useEmulators = env.VITE_USE_EMULATORS === 'true'

/** reCAPTCHA v3 site key. Empty means App Check is off (same as the Flutter builds). */
export const recaptchaSiteKey = (env.VITE_RECAPTCHA_SITE_KEY ?? '').trim()

const required = {
  VITE_FIREBASE_API_KEY: env.VITE_FIREBASE_API_KEY,
  VITE_FIREBASE_AUTH_DOMAIN: env.VITE_FIREBASE_AUTH_DOMAIN,
  VITE_FIREBASE_PROJECT_ID: env.VITE_FIREBASE_PROJECT_ID,
  VITE_FIREBASE_STORAGE_BUCKET: env.VITE_FIREBASE_STORAGE_BUCKET,
  VITE_FIREBASE_APP_ID: env.VITE_FIREBASE_APP_ID,
}

const missing = Object.entries(required)
  .filter(([, value]) => !value)
  .map(([name]) => name)

if (missing.length > 0) {
  throw new Error(
    `Missing Firebase config: ${missing.join(', ')}. ` +
      'Copy .env.example to .env.local and fill it in.',
  )
}

export const firebaseConfig: FirebaseOptions = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
}

/** Which backend this build talks to, for the badge in the top bar. */
export const backendLabel: string | null = useEmulators
  ? 'Emulators'
  : import.meta.env.DEV
    ? `Live: ${firebaseConfig.projectId}`
    : null
