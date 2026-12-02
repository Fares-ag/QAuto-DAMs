// The data layer, end to end: live collections read through the security
// rules, legacy-shaped documents included.
import { expect, test } from '@playwright/test'

import { accounts, emulatorDb, expected, signInAsAdmin, statValue } from './helpers'

test.describe('dashboard', () => {
  test('shows the figures for the seeded inventory', async ({ page }) => {
    await signInAsAdmin(page, accounts.admin.email)

    await expect(statValue(page, 'Total assets')).toHaveText(String(expected.totalAssets))
    await expect(statValue(page, 'Assigned')).toHaveText(String(expected.assigned))
    await expect(statValue(page, 'Unassigned')).toHaveText(
      String(expected.totalAssets - expected.assigned),
    )
    await expect(statValue(page, 'Tagged with QR')).toHaveText(String(expected.tagged))
    await expect(statValue(page, 'Pending approval')).toHaveText(String(expected.pending))
    await expect(statValue(page, 'Staff')).toHaveText(String(expected.staff))
    await expect(statValue(page, 'Departments')).toHaveText(String(expected.departments))

    // A stored value that is not a real status is shown, not hidden.
    const byStatus = page.getByRole('region', { name: 'Assets by status' })
    await expect(byStatus.getByText('In Use')).toBeVisible()
  })

  test('updates live when an asset is added elsewhere', async ({ page }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await expect(statValue(page, 'Total assets')).toHaveText(String(expected.totalAssets))

    const db = emulatorDb()
    const ref = db.doc('items/e2e-live-added')
    await ref.set({
      assetId: 'E2E-LIVE-1',
      name: 'Added while the dashboard was open',
      categoryId: 'cat-equipment',
      departmentId: 'dept-workshop',
      status: 'active',
    })
    try {
      await expect(statValue(page, 'Total assets')).toHaveText(
        String(expected.totalAssets + 1),
      )
    } finally {
      await ref.delete()
    }
    await expect(statValue(page, 'Total assets')).toHaveText(String(expected.totalAssets))
  })
})

test.describe('all assets', () => {
  test.beforeEach(async ({ page }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await page.getByRole('link', { name: 'All assets' }).click()
    await expect(page.getByRole('heading', { name: 'All assets' })).toBeVisible()
    await expect(
      page.getByText(`${expected.totalAssets} assets`, { exact: true }),
    ).toBeVisible()
  })

  test('search narrows the list and lives in the URL', async ({ page }) => {
    await page.getByLabel('Search assets').fill('QA-2025-0007')
    await expect(page.getByText(`1 of ${expected.totalAssets} assets`)).toBeVisible()
    await expect(page).toHaveURL(/q=QA-2025-0007/)

    const table = page.getByRole('table', { name: 'Assets' })
    await expect(
      table.getByRole('cell', { name: 'QA-2025-0007', exact: true }),
    ).toBeVisible()

    // Reloading keeps the search.
    await page.reload()
    await expect(page.getByLabel('Search assets')).toHaveValue('QA-2025-0007')
    await expect(page.getByText(`1 of ${expected.totalAssets} assets`)).toBeVisible()
  })

  test('names stored where ids belong still resolve', async ({ page }) => {
    // The old Excel import wrote departmentId "fleet" and categoryId
    // "vehicles" (names, lower case). They must show as the real records.
    await page.getByLabel('Search assets').fill('Toyota Hilux 1')
    const row = page.getByRole('row').filter({ hasText: 'Toyota Hilux 1' })
    await expect(row.getByRole('cell', { name: 'Fleet', exact: true })).toBeVisible()
    await expect(row.getByRole('cell', { name: 'Vehicles', exact: true })).toBeVisible()
    await expect(row.getByText('In Use')).toBeVisible()
  })

  test('an asset with no name is still listed', async ({ page }) => {
    // The Flutter list orders by name, which drops documents without one.
    await page.getByLabel('Search assets').fill('NO-NAME-1')
    await expect(page.getByText(`1 of ${expected.totalAssets} assets`)).toBeVisible()
    await expect(
      page
        .getByRole('table', { name: 'Assets' })
        .getByRole('cell', { name: 'NO-NAME-1', exact: true }),
    ).toBeVisible()
  })

  test('the status filter treats legacy "available" as active', async ({ page }) => {
    await page.getByRole('combobox', { name: 'Filter by status' }).click()
    await page.getByRole('option', { name: 'Active', exact: true }).click()
    await expect(
      page.getByText(`${expected.active} of ${expected.totalAssets} assets`),
    ).toBeVisible()
    await expect(page).toHaveURL(/status=active/)

    await page.getByRole('combobox', { name: 'Filter by status' }).click()
    await page.getByRole('option', { name: 'Unrecognised' }).click()
    await expect(
      page.getByText(`${expected.unrecognisedStatus} of ${expected.totalAssets} assets`),
    ).toBeVisible()

    await page.getByRole('button', { name: 'Clear filters' }).click()
    await expect(
      page.getByText(`${expected.totalAssets} assets`, { exact: true }),
    ).toBeVisible()
  })

  test('the pending link on the dashboard opens the filtered list', async ({ page }) => {
    await page.getByRole('link', { name: 'Dashboard' }).click()
    await page.getByRole('link', { name: 'Review pending assets' }).click()
    await expect(page).toHaveURL(/\/assets\?status=pending/)
    await expect(
      page.getByText(`${expected.pending} of ${expected.totalAssets} assets`),
    ).toBeVisible()
  })

  test('sorting by a column header is kept in the URL', async ({ page }) => {
    await page.getByRole('button', { name: 'Asset ID' }).click()
    await expect(page).toHaveURL(/sort=assetId/)
    await expect(page.getByRole('columnheader', { name: 'Asset ID' })).toHaveAttribute(
      'aria-sort',
      'ascending',
    )
    await page.getByRole('button', { name: 'Asset ID' }).click()
    await expect(page).toHaveURL(/dir=desc/)
    await expect(page.getByRole('columnheader', { name: 'Asset ID' })).toHaveAttribute(
      'aria-sort',
      'descending',
    )
  })

  test('Ctrl+K finds an asset and opens it in the list', async ({ page }) => {
    await page.keyboard.press('Control+k')
    await page.getByPlaceholder('Search assets by ID or name').fill('MAP-NAME-1')
    await page.getByRole('option', { name: /MAP-NAME-1/ }).click()
    await expect(page).toHaveURL(/q=MAP-NAME-1/)
    // Its name is stored as a map in Firestore; it must read as text.
    await expect(
      page.getByRole('table', { name: 'Assets' }).getByText('Mapped compressor'),
    ).toBeVisible()
  })
})
