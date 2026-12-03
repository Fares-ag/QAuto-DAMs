// Test rigs: several sets of emulators side by side, so browser tests can be
// written and run in parallel without sharing data. E2E_RIG=1 (or 2, 3…)
// shifts every local port by 1100 per rig (a spacing that avoids the ports browsers refuse, such as 10080); unset or 0 is the standard set
// from firebase.json.
//
//   node scripts/e2e-rig.mjs          writes ../.tmp-e2e-rig<N>.firebase.json
//                                     and prints its path (rig 0: firebase.json)
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

// firebase.json is saved with a byte order mark, which JSON.parse refuses.
const BYTE_ORDER_MARK = new RegExp('^' + String.fromCharCode(0xfeff))

/** The ports of the rig named by E2E_RIG. */
export function rig(env = process.env) {
  const number = Number(env.E2E_RIG ?? 0) || 0
  const offset = number * 1100
  return {
    number,
    offset,
    auth: 9099 + offset,
    firestore: 8080 + offset,
    storage: 9199 + offset,
    functions: 5001 + offset,
    hub: 4400 + offset,
    logging: 4500 + offset,
    eventarc: 9299 + offset,
    tasks: 9499 + offset,
    web: 5173 + number,
    preview: 4173 + number,
  }
}

/** Points the Admin SDK (seed script, test helpers) at the rig's emulators. */
export function applyRigEnv(env = process.env) {
  const ports = rig(env)
  env.FIRESTORE_EMULATOR_HOST ??= `127.0.0.1:${ports.firestore}`
  env.FIREBASE_AUTH_EMULATOR_HOST ??= `127.0.0.1:${ports.auth}`
  env.FIREBASE_STORAGE_EMULATOR_HOST ??= `127.0.0.1:${ports.storage}`
  return ports
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ports = rig()
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
  if (ports.number === 0) {
    console.log('firebase.json')
  } else {
    const config = JSON.parse(
      readFileSync(join(root, 'firebase.json'), 'utf8').replace(BYTE_ORDER_MARK, ''),
    )
    delete config.hosting
    config.emulators = {
      auth: { port: ports.auth },
      firestore: { port: ports.firestore },
      storage: { port: ports.storage },
      functions: { port: ports.functions },
      hub: { port: ports.hub },
      logging: { port: ports.logging },
      eventarc: { port: ports.eventarc },
      tasks: { port: ports.tasks },
      ui: { enabled: false },
      singleProjectMode: true,
    }
    const name = `.tmp-e2e-rig${ports.number}.firebase.json`
    writeFileSync(join(root, name), JSON.stringify(config, null, 2) + '\n')
    console.log(name)
  }
}
