// Fills the local Firebase emulators with demo accounts and inventory.
//
//   npm run emulators     (in one terminal)
//   npm run seed          (in another)
//
// Safe to run repeatedly: it clears the emulators first, then writes.
// It can only ever write to the emulators: it pins the emulator hosts and a
// "demo-" project id, which the Firebase SDKs never send to production.
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'

import {
  accounts,
  categories,
  departments,
  expected,
  items,
  locations,
  PASSWORD,
  permissionSets,
  staff,
} from './seed-data.mjs'

import { applyRigEnv } from './e2e-rig.mjs'

const PROJECT = 'demo-qa'

// The standard emulator ports, or those of the rig named by E2E_RIG.
applyRigEnv()

for (const name of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST']) {
  const host = process.env[name] ?? ''
  if (!/^(127\.0\.0\.1|localhost|\[::1\]):\d+$/.test(host)) {
    throw new Error(`${name}="${host}" is not a local emulator. Refusing to seed.`)
  }
}

// Start from empty every time, so a re-seed is a full reset. These are
// emulator-only endpoints; they do not exist on the real services.
for (const url of [
  `http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`,
  `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/emulator/v1/projects/${PROJECT}/accounts`,
]) {
  const response = await fetch(url, { method: 'DELETE' })
  if (!response.ok)
    throw new Error(`Could not clear the emulator: ${response.status} ${url}`)
}

initializeApp({ projectId: PROJECT })
const auth = getAuth()
const db = getFirestore()

/** Dates become Timestamps, as the apps store them. */
function toFirestore(value) {
  if (value instanceof Date) return Timestamp.fromDate(value)
  if (Array.isArray(value)) return value.map(toFirestore)
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, toFirestore(entry)]),
    )
  }
  return value
}

async function upsertAccount(account) {
  const properties = {
    email: account.email,
    password: PASSWORD,
    displayName: account.displayName,
    disabled: account.authDisabled === true,
  }
  try {
    await auth.createUser({ uid: account.uid, ...properties })
  } catch (error) {
    if (error.code !== 'auth/uid-already-exists') throw error
    await auth.updateUser(account.uid, properties)
  }
  await auth.setCustomUserClaims(account.uid, account.claims ?? null)

  const profileRef = db.doc(`users/${account.uid}`)
  if (account.profile === null) {
    await profileRef.delete()
    return
  }
  await profileRef.set({
    email: account.email,
    name: account.displayName,
    displayName: account.displayName,
    isActive: true,
    isDisabled: false,
    createdAt: Timestamp.now(),
    createdBy: 'seed',
    ...account.profile,
  })
}

async function writeCollection(path, docs) {
  const entries = Object.entries(docs)
  for (let start = 0; start < entries.length; start += 400) {
    const batch = db.batch()
    for (const [id, data] of entries.slice(start, start + 400)) {
      batch.set(db.doc(`${path}/${id}`), toFirestore(data))
    }
    await batch.commit()
  }
  return entries.length
}

const now = Timestamp.now()

await writeCollection('permissionSets', permissionSets)
for (const account of Object.values(accounts)) await upsertAccount(account)

await writeCollection(
  'departments',
  Object.fromEntries(
    Object.entries(departments).map(([id, data]) => [id, { ...data, createdAt: now }]),
  ),
)
await writeCollection('categories', categories)
await writeCollection('locations', locations)
await writeCollection(
  'staff',
  Object.fromEntries(
    Object.entries(staff).map(([id, data]) => [id, { ...data, createdAt: now }]),
  ),
)
await writeCollection(
  'items',
  Object.fromEntries(
    Object.entries(items).map(([id, data]) => [id, { ...data, createdAt: now }]),
  ),
)
await db.doc('assetCounter/default').set({ prefix: 'QA-2025', currentValue: 40 })
await db
  .doc('system/config')
  .set({ companyName: 'Q-Auto', defaultTimezone: 'Asia/Qatar' })

console.log(
  `Seeded ${PROJECT}: ${expected.totalAssets} assets, ${Object.keys(accounts).length} accounts.`,
)
console.log(`Sign in as ${accounts.admin.email} / ${PASSWORD}`)
