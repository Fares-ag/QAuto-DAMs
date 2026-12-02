import { expect, type Page } from '@playwright/test'
import { initializeApp, getApps } from 'firebase-admin/app'
import { getAuth, type Auth } from 'firebase-admin/auth'
import { getFirestore, type Firestore } from 'firebase-admin/firestore'

import { PASSWORD } from '../../scripts/seed-data.mjs'

export { accounts, expected, PASSWORD } from '../../scripts/seed-data.mjs'

/** Admin SDK handle on the Firestore emulator, for arranging data mid-test. */
export function emulatorDb(): Firestore {
  process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080'
  const app = getApps()[0] ?? initializeApp({ projectId: 'demo-qa' })
  return getFirestore(app)
}

/** Admin SDK handle on the Auth emulator. */
export function emulatorAuth(): Auth {
  process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099'
  const app = getApps()[0] ?? initializeApp({ projectId: 'demo-qa' })
  return getAuth(app)
}

/**
 * The first document in `path` whose `field` equals `value`, once it
 * satisfies `ready`. The page shows a write at once and the server gets it a
 * moment later, so checks against Firestore have to wait for it.
 */
export async function waitForDoc(
  path: string,
  field: string,
  value: string,
  ready: (data: Record<string, unknown>) => boolean = () => true,
) {
  const db = emulatorDb()
  let found: Record<string, unknown> | undefined
  let id = ''
  await expect
    .poll(async () => {
      const snapshot = await db.collection(path).where(field, '==', value).limit(1).get()
      const document = snapshot.docs[0]
      found = document?.data()
      id = document?.id ?? ''
      return found !== undefined && ready(found)
    })
    .toBe(true)
  return { id, data: found ?? {} }
}

/** Waits until no document in `path` has `field` equal to `value`. */
export async function waitForNoDoc(path: string, field: string, value: string) {
  const db = emulatorDb()
  await expect
    .poll(
      async () =>
        (await db.collection(path).where(field, '==', value).limit(1).get()).size,
    )
    .toBe(0)
}

/** Signs in against the Auth emulator REST API. Null when the password is wrong. */
export async function emulatorPasswordSignIn(
  email: string,
  password: string,
): Promise<string | null> {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099'
  const response = await fetch(
    `http://${host}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    },
  )
  const body = (await response.json()) as { idToken?: string }
  return body.idToken ?? null
}

export async function signIn(page: Page, email: string, password: string = PASSWORD) {
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

/** Opens the portal and signs in as an account that is allowed in. */
export async function signInAsAdmin(page: Page, email: string) {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await signIn(page, email)
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
}

/** The number on a dashboard tile, e.g. statValue(page, 'Total assets'). */
export function statValue(page: Page, label: string) {
  return page.getByRole('group', { name: label, exact: true }).locator('[data-value]')
}
