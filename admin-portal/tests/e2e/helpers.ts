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
