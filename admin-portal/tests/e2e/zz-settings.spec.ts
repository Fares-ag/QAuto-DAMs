// Settings: clearing the two fields, the time zone field, and a failed load
// (QA catalogue cases SET-02 to SET-06). Every test puts the settings
// document back as it found it.
import { readFileSync } from 'node:fs'

import { expect, test, type Page } from '@playwright/test'

import { accounts, emulatorDb, signIn, signInAsAdmin } from './helpers'
import { open } from './support'

const db = emulatorDb()

// Each run starts its own dev server, which builds each page the first time
// it is asked for. That can take longer than one test is allowed, so the
// pages these tests use are opened once here, before the first test.
test.beforeAll(async ({ browser }, testInfo) => {
  test.setTimeout(300_000)
  const page = await browser.newPage({ baseURL: testInfo.project.use.baseURL })
  await page.goto('/', { timeout: 120_000 })
  await signIn(page, accounts.admin.email)
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({
    timeout: 60_000,
  })
  for (const section of ['Settings', 'Reports']) {
    await page.getByRole('link', { name: section, exact: true }).click()
    await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible({
      timeout: 60_000,
    })
  }
  await page.close()
})

const config = db.doc('system/config')

const companyName = (page: Page) => page.getByLabel(/^Company name/)
const timeZone = (page: Page) => page.getByLabel(/^Default time zone/)
const save = (page: Page) => page.getByRole('button', { name: 'Save settings' })

/** Runs a test that changes the settings, then restores the document. */
async function keepingSettings(run: (before: Record<string, unknown>) => Promise<void>) {
  const snapshot = await config.get()
  const before = snapshot.data() ?? {}
  try {
    await run(before)
  } finally {
    if (snapshot.exists) await config.set(before)
    else await config.delete()
  }
}

test.describe('settings', () => {
  test('both settings can be cleared (SET-02)', async ({ page }) => {
    await keepingSettings(async (before) => {
      await signInAsAdmin(page, accounts.admin.email)
      await open(page, 'Settings')
      await expect(companyName(page)).toHaveValue(String(before.companyName))
      await expect(timeZone(page)).toHaveValue(String(before.defaultTimezone))

      await companyName(page).fill('')
      await timeZone(page).fill('')
      await save(page).click()
      await expect(page.getByText('Settings saved.')).toBeVisible()
      await expect(page.getByRole('alert')).toHaveCount(0)
      // Cleared means the fields are gone, not stored as empty text.
      await expect
        .poll(async () => Object.keys((await config.get()).data() ?? {}))
        .toEqual(expect.not.arrayContaining(['companyName', 'defaultTimezone']))

      await page.reload()
      await expect(companyName(page)).toHaveValue('')
      await expect(timeZone(page)).toHaveValue('')
    })
  })

  test('the time zone field suggests real zones (SET-03)', async ({ page }) => {
    await keepingSettings(async () => {
      await signInAsAdmin(page, accounts.admin.email)
      await open(page, 'Settings')

      // The browser offers the suggestions from the list the field names.
      await timeZone(page).click()
      await timeZone(page).fill('Asia/Q')
      await expect(timeZone(page)).toHaveAttribute('list', 'time-zones')
      const suggestions = await page
        .locator('datalist#time-zones > option')
        .evaluateAll((options) =>
          options
            .map((option) => option.getAttribute('value') ?? '')
            .filter((zone) => zone.startsWith('Asia/Q')),
        )
      expect(suggestions).toContain('Asia/Qatar')
      expect(suggestions.length).toBeGreaterThan(1)

      // One of the others it suggested is taken as it is.
      const other = suggestions.find((zone) => zone !== 'Asia/Qatar') ?? ''
      await timeZone(page).fill(other)
      await save(page).click()
      await expect(page.getByText('Settings saved.')).toBeVisible()
      await expect
        .poll(async () => (await config.get()).data()?.defaultTimezone as unknown)
        .toBe(other)
    })
  })

  test('"UTC" is accepted as a time zone (SET-03)', async ({ page }) => {
    await keepingSettings(async () => {
      await signInAsAdmin(page, accounts.admin.email)
      await open(page, 'Settings')

      await timeZone(page).fill('UTC')
      await save(page).click()
      await expect(page.getByText('Settings saved.')).toBeVisible()
      await expect(page.getByRole('alert')).toHaveCount(0)
      await expect
        .poll(async () => (await config.get()).data()?.defaultTimezone as unknown)
        .toBe('UTC')
    })
  })

  test('a load failure offers "Try again" instead of an empty form (SET-06)', async ({
    page,
  }) => {
    const who = accounts.secondAdmin
    // An inactive staff record makes the rules refuse this account's reads,
    // which is how the settings fail to load here.
    const lock = db.doc(`staff/${who.uid}`)
    const stored = (await config.get()).data() ?? {}
    try {
      await signInAsAdmin(page, who.email)
      await lock.set({ displayName: who.displayName, isActive: false })

      await page.getByRole('link', { name: 'Settings', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
      const failure = page
        .getByRole('alert')
        .filter({ hasText: 'Could not load the settings.' })
      await expect(failure).toBeVisible()
      // Not an empty form that could be saved over the real settings.
      await expect(companyName(page)).toHaveCount(0)
      await expect(timeZone(page)).toHaveCount(0)
      await expect(save(page)).toHaveCount(0)

      await lock.delete()
      await failure.getByRole('button', { name: 'Try again' }).click()
      await expect(companyName(page)).toHaveValue(String(stored.companyName))
      await expect(timeZone(page)).toHaveValue(String(stored.defaultTimezone))
      await expect(failure).toHaveCount(0)
    } finally {
      await lock.delete()
    }
    expect((await config.get()).data()).toEqual(stored)
  })
})

test.describe('settings: what the time zone does', () => {
  // The browser's own zone, so the dates below do not depend on the machine.
  test.use({ timezoneId: 'Asia/Qatar' })

  test('the time zone hint says only what is true (SET-04)', async ({ page }) => {
    await keepingSettings(async () => {
      await signInAsAdmin(page, accounts.admin.email)
      await open(page, 'Settings')
      await expect(
        page.getByText(
          'Kept as the organisation’s time zone; it does not change any dates yet. Reports and exports use the time zone of the browser that builds them.',
          { exact: false },
        ),
      ).toBeVisible()
      await expect(page.getByText(/used for dates on reports/i)).toHaveCount(0)

      await timeZone(page).fill('Pacific/Auckland')
      await save(page).click()
      await expect(page.getByText('Settings saved.')).toBeVisible()
      await expect
        .poll(async () => (await config.get()).data()?.defaultTimezone as unknown)
        .toBe('Pacific/Auckland')

      // The hint is true: an export still gives dates in the browser's time
      // zone (Qatar, three hours ahead of UTC), not in Auckland's.
      await open(page, 'Reports')
      const download = page.waitForEvent('download')
      await page.getByRole('button', { name: 'Download CSV', exact: true }).click()
      const text = readFileSync(await (await download).path(), 'utf8')
      const row = text.split('\r\n').find((line) => line.startsWith('QA-2025-0001,'))
      // Stored as midnight UTC on 2 February 2023.
      const purchased = (await db.doc('items/item-001').get()).data()?.purchaseDate as {
        toDate: () => Date
      }
      expect(purchased.toDate().toISOString()).toBe('2023-02-02T00:00:00.000Z')
      expect(row).toContain(',2023-02-02T03:00:00.000,')
      expect(row).not.toContain('2023-02-02T13:00')
    })
  })
})
