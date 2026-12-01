// Departments, categories, locations, settings and data audit, end to end.
// Results are checked in Firestore, not just on screen.
import { expect, test, type Page } from '@playwright/test'

import {
  accounts,
  emulatorDb,
  expected,
  signInAsAdmin,
  waitForDoc,
  waitForNoDoc,
} from './helpers'

const db = emulatorDb()

async function open(page: Page, section: string) {
  await signInAsAdmin(page, accounts.admin.email)
  await page.getByRole('link', { name: section, exact: true }).click()
  await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible()
}

async function rowAction(page: Page, name: string, action: string) {
  await page.getByRole('button', { name: `Actions for ${name}` }).click()
  await page.getByRole('menuitem', { name: action }).click()
}

test.describe('departments', () => {
  test('add, rename, deactivate and delete', async ({ page }) => {
    await open(page, 'Departments')

    await page.getByRole('button', { name: 'Add department' }).click()
    await page.getByLabel('Name', { exact: true }).fill('Body shop')
    await page.getByLabel(/^Description/).fill('Panel and paint')
    await page.getByRole('button', { name: 'Add department' }).last().click()
    await expect(page.getByRole('row').filter({ hasText: 'Body shop' })).toBeVisible()
    expect((await waitForDoc('departments', 'name', 'Body shop')).data).toMatchObject({
      name: 'Body shop',
      nameLower: 'body shop',
      description: 'Panel and paint',
      isActive: true,
    })

    // Clearing the description removes the field; the name index follows a rename.
    await rowAction(page, 'Body shop', 'Edit')
    await page.getByLabel('Name', { exact: true }).fill('Paint shop')
    await page.getByLabel(/^Description/).fill('')
    await page.getByRole('button', { name: 'Save' }).click()
    const row = page.getByRole('row').filter({ hasText: 'Paint shop' })
    await expect(row).toBeVisible()
    const renamed = (await waitForDoc('departments', 'name', 'Paint shop')).data
    expect(renamed.nameLower).toBe('paint shop')
    expect('description' in renamed).toBe(false)

    await rowAction(page, 'Paint shop', 'Mark inactive')
    await expect(row.getByText('Inactive')).toBeVisible()

    await rowAction(page, 'Paint shop', 'Delete')
    await page.getByRole('button', { name: 'Delete department' }).click()
    await expect(row).toHaveCount(0)
    await waitForNoDoc('departments', 'name', 'Paint shop')
  })

  test('refuses a duplicate name and deleting a department in use', async ({ page }) => {
    await open(page, 'Departments')

    await page.getByRole('button', { name: 'Add department' }).click()
    await page.getByLabel('Name', { exact: true }).fill('fleet')
    await page.getByRole('button', { name: 'Add department' }).last().click()
    await expect(page.getByRole('alert')).toContainText(
      'already a department called “Fleet”',
    )
    await page.getByRole('button', { name: 'Cancel' }).click()

    // Fleet is used by the imported vehicles, which store its name, not its id.
    await rowAction(page, 'Fleet', 'Delete')
    await expect(page.getByText(/Fleet is still used by \d+ assets/)).toBeVisible()
    expect((await db.doc('departments/dept-fleet').get()).exists).toBe(true)
  })
})

test.describe('categories and locations', () => {
  test('a category can be added inactive', async ({ page }) => {
    await open(page, 'Categories')
    await page.getByRole('button', { name: 'Add category' }).click()
    await page.getByLabel('Name', { exact: true }).fill('Tools')
    await page.getByRole('switch', { name: /Active/ }).click()
    await page.getByRole('button', { name: 'Add category' }).last().click()

    const row = page.getByRole('row').filter({ hasText: 'Tools' })
    await expect(row.getByText('Inactive')).toBeVisible()
    expect((await waitForDoc('categories', 'name', 'Tools')).data).toEqual({
      name: 'Tools',
      isActive: false,
    })
  })

  test('there is only ever one primary location', async ({ page }) => {
    await open(page, 'Locations')
    await expect(
      page.getByRole('row').filter({ hasText: 'Main yard' }).getByText('Primary'),
    ).toBeVisible()

    await page.getByRole('button', { name: 'Add location' }).click()
    await page.getByLabel('Name', { exact: true }).fill('Showroom')
    await page.getByRole('switch', { name: /Primary location/ }).click()
    await page.getByRole('button', { name: 'Add location' }).last().click()

    await expect(
      page.getByRole('row').filter({ hasText: 'Showroom' }).getByText('Primary'),
    ).toBeVisible()
    await expect(
      page.getByRole('row').filter({ hasText: 'Main yard' }).getByText('Primary'),
    ).toHaveCount(0)
    expect((await waitForDoc('locations', 'name', 'Showroom')).data.isPrimary).toBe(true)
    expect((await db.doc('locations/loc-main').get()).data()?.isPrimary).toBe(false)
  })
})

test.describe('settings and data audit', () => {
  test('saves the company name and time zone, and refuses a made-up zone', async ({
    page,
  }) => {
    await open(page, 'Settings')
    await expect(page.getByLabel(/^Company name/)).toHaveValue('Q-Auto')

    await page.getByLabel(/^Default time zone/).fill('Mars/Olympus')
    await page.getByRole('button', { name: 'Save settings' }).click()
    await expect(page.getByRole('alert')).toContainText('is not a time zone')

    await page.getByLabel(/^Company name/).fill('Q-Auto Qatar')
    await page.getByLabel(/^Default time zone/).fill('Asia/Qatar')
    await page.getByRole('button', { name: 'Save settings' }).click()
    await expect(page.getByText('Settings saved.')).toBeVisible()
    expect((await db.doc('system/config').get()).data()).toMatchObject({
      companyName: 'Q-Auto Qatar',
      defaultTimezone: 'Asia/Qatar',
    })
  })

  test('data audit counts collections and names what needs tidying', async ({ page }) => {
    await open(page, 'Data audit')

    const quality = page.getByRole('region', { name: 'Asset data quality' })
    await expect(
      quality.getByText('Statuses that are not a real status: 6'),
    ).toBeVisible()
    await expect(quality.getByText('Assets with no name: 1')).toBeVisible()
    await expect(quality.getByText('NO-NAME-1')).toBeVisible()

    const collections = page.getByRole('region', { name: 'Collections' })
    const items = collections.getByRole('button').filter({ hasText: /^items/ })
    await expect(items).toContainText(String(expected.totalAssets))

    await items.click()
    await expect(page.getByText('The first few documents, as stored.')).toBeVisible()
    await expect(page.getByRole('dialog').locator('pre').first()).toContainText(
      '"assetId"',
    )
  })
})
