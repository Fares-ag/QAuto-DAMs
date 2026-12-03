import { initializeApp } from 'firebase/app'
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check'
import { connectAuthEmulator, getAuth } from 'firebase/auth'
import {
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore'
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions'
import { connectStorageEmulator, getStorage } from 'firebase/storage'

import { firebaseConfig, recaptchaSiteKey, useEmulators } from './env'

// Ports match the "emulators" block in the repo's firebase.json.
const EMULATOR_HOST = '127.0.0.1'
// A second set of emulators (parallel test runs, scripts/e2e-rig.mjs) has
// every port shifted by the same amount.
const PORT_OFFSET = Number(import.meta.env.VITE_EMULATOR_PORT_OFFSET ?? 0) || 0
const EMULATOR_PORTS = {
  auth: 9099 + PORT_OFFSET,
  firestore: 8080 + PORT_OFFSET,
  storage: 9199 + PORT_OFFSET,
  functions: 5001 + PORT_OFFSET,
}

export const app = initializeApp(firebaseConfig)

// App Check: on only when a reCAPTCHA v3 site key is configured, the same
// switch the Flutter apps use (lib/bootstrap/firebase_app_bootstrap.dart).
// The emulators do not verify App Check, so it stays off there.
if (recaptchaSiteKey && !useEmulators) {
  initializeAppCheck(app, {
    provider: new ReCaptchaV3Provider(recaptchaSiteKey),
    isTokenAutoRefreshEnabled: true,
  })
} else if (import.meta.env.PROD && !useEmulators) {
  console.warn('App Check: VITE_RECAPTCHA_SITE_KEY not set — App Check is NOT active.')
}

export const auth = getAuth(app)

// One IndexedDB cache shared by every open tab, so the item list loads from
// disk first and each tab does not download the collection again. The cache
// is deleted on sign-out (auth-store.ts endSession).
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
})

export const storage = getStorage(app)

// The callables are deployed with firebase-functions' default region.
export const functions = getFunctions(app, 'us-central1')

if (useEmulators) {
  connectAuthEmulator(auth, `http://${EMULATOR_HOST}:${EMULATOR_PORTS.auth}`, {
    disableWarnings: true,
  })
  connectFirestoreEmulator(db, EMULATOR_HOST, EMULATOR_PORTS.firestore)
  connectStorageEmulator(storage, EMULATOR_HOST, EMULATOR_PORTS.storage)
  connectFunctionsEmulator(functions, EMULATOR_HOST, EMULATOR_PORTS.functions)
}
