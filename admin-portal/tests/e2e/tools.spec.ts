// The pages that produce files or figures: QR labels, reports, analytics and
// the import screen. Checks that each one works in a real browser.
import { readFileSync } from 'node:fs'

import { expect, test, type Page } from '@playwright/test'

import { accounts, signInAsAdmin } from './helpers'

async function open(page: Page, section: string) {
  await signInAsAdmin(page, accounts.admin.email)
  await page.getByRole('link', { name: section, exact: true }).click()
  await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible()
}

test.describe('labels, reports, analytics, import', () => {
  test('QR labels download as a PDF for the chosen assets', async ({ page }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await page.goto('/labels?ids=item-006,item-007')
    await expect(page.getByRole('heading', { name: 'QR labels' })).toBeVisible()

    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: /Download labels \(2\)/ }).click()
    const file = await download
    expect(file.suggestedFilename()).toMatch(/^qr_labels.*\.pdf$/)
    const path = await file.path()
    expect(readFileSync(path).subarray(0, 5).toString()).toBe('%PDF-')
  })

  test('the full CSV export has the header row and every asset', async ({ page }) => {
    await open(page, 'Reports')
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download CSV', exact: true }).click()
    const file = await download
    expect(file.suggestedFilename()).toMatch(/\.csv$/)
    const text = readFileSync(await file.path(), 'utf8')
    expect(text).toContain('Asset ID,Name,Category,Department,Status')
    // Names, not ids, for references.
    expect(text).toContain('Workshop')
    expect(text.split('\r\n').length).toBeGreaterThan(40)
  })

  test('the quarterly report downloads as a PDF', async ({ page }) => {
    await open(page, 'Reports')
    const download = page.waitForEvent('download', { timeout: 60_000 })
    await page
      .getByRole('button', { name: /quarterly/i })
      .first()
      .click()
    const file = await download
    expect(file.suggestedFilename()).toMatch(/^Q[1-4]_\d{4}_Asset_Report_\d+\.pdf$/)
    expect(
      readFileSync(await file.path())
        .subarray(0, 5)
        .toString(),
    ).toBe('%PDF-')
  })

  test('analytics shows figures in QAR', async ({ page }) => {
    await open(page, 'Analytics')
    await expect(page.getByText(/QAR/).first()).toBeVisible()
  })

  test('the import page explains what it needs', async ({ page }) => {
    await open(page, 'Import')
    await expect(page.getByText(/\.xlsx/i).first()).toBeVisible()
  })
})
