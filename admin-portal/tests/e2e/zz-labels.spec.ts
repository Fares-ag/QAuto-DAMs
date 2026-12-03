// QR labels: which assets a label job covers, the ticks, the preview and the
// PDF itself (QA catalogue cases LABEL-02 to LABEL-12).
import { readFileSync } from 'node:fs'

import { expect, test, type Page } from '@playwright/test'

import { accounts, emulatorDb, signIn, signInAsAdmin, statValue } from './helpers'
import { choose, open, withAsset } from './support'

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
  for (const section of ['QR labels', 'All assets']) {
    await page.getByRole('link', { name: section, exact: true }).click()
    await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible({
      timeout: 60_000,
    })
  }
  await page.close()
})

/** Labels on each strip of label stock (label-layout.ts). */
const LABELS_PER_PAGE = 3

const table = (page: Page) => page.getByRole('table', { name: 'Assets to label' })
const preview = (page: Page) => page.getByRole('complementary', { name: 'Label preview' })
/** The line above the table: "49 of 50 assets selected". */
const countLine = (page: Page) => page.getByRole('status').filter({ hasText: /selected/ })
const downloadButton = (page: Page, count: number) =>
  page.getByRole('button', { name: `Download labels (${count})`, exact: true })
const tick = (page: Page, assetId: string) =>
  page.getByRole('checkbox', { name: `Print a label for ${assetId}`, exact: true })

/** Signs in and lands on `path`, in one page load. */
async function signInAt(page: Page, path: string) {
  await page.goto(path)
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await signIn(page, accounts.admin.email)
}

/** Text of a stored value that may be a string or a {name, id} map. */
function stored(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number') return String(value)
  if (value !== null && typeof value === 'object') {
    const map = value as Record<string, unknown>
    return stored(map.name ?? map.id)
  }
  return ''
}

async function allAssets() {
  const snapshot = await db.collection('items').get()
  return snapshot.docs.map((document) => ({ id: document.id, data: document.data() }))
}

/** How many assets belong to a department, by its id or by its name. */
async function assetsInDepartment(id: string, name: string) {
  return (await allAssets()).filter(({ data }) => {
    const reference = stored(data.departmentId) || stored(data.department)
    return reference === id || reference.toLowerCase() === name.toLowerCase()
  }).length
}

/** Rows the table holds (it only draws the ones on screen). */
async function expectRowCount(page: Page, rows: number) {
  await expect(table(page)).toHaveAttribute('aria-rowcount', String(rows + 1))
}

/** Checks the file is a PDF and returns how many pages it has. */
function pdfPageCount(path: string): number {
  const bytes = readFileSync(path)
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
  return (bytes.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length
}

test.describe('QR labels', () => {
  test('the department filter lists only that department, all ticked (LABEL-04)', async ({
    page,
  }) => {
    const fleet = await assetsInDepartment('dept-fleet', 'Fleet')
    expect(fleet).toBeGreaterThan(0)

    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'QR labels')
    await choose(page, 'Filter by department', 'Fleet')

    await expect(page).toHaveURL(/[?&]department=dept-fleet(&|$)/)
    await expect(countLine(page)).toHaveText(`${fleet} of ${fleet} assets selected`)
    await expect(downloadButton(page, fleet)).toBeEnabled()
    await expectRowCount(page, fleet)

    // Every row is a Fleet asset, including the ones that store "fleet" as a
    // name where the department's id belongs.
    const rows = table(page)
      .getByRole('row')
      .filter({ has: page.getByRole('cell') })
    await expect(rows.filter({ hasText: 'Toyota Hilux 1' })).toBeVisible()
    await expect(rows).toHaveCount(fleet)
    for (const row of await rows.all()) {
      await expect(row.getByRole('cell').nth(3)).toHaveText('Fleet')
      await expect(row.getByRole('checkbox')).toBeChecked()
    }
    await expect(page.getByRole('checkbox', { name: 'Select all assets' })).toBeChecked()
  })

  test('an unticked asset is left out and stays unticked (LABEL-06)', async ({
    page,
  }) => {
    const total = (await allAssets()).length

    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'QR labels')
    await expect(countLine(page)).toHaveText(`${total} of ${total} assets selected`)

    await tick(page, 'QA-2025-0001').uncheck()
    await expect(countLine(page)).toHaveText(`${total - 1} of ${total} assets selected`)
    await expect(downloadButton(page, total - 1)).toBeEnabled()

    // QA-2025-0001 is a Workshop asset: filtering to Fleet hides it.
    await choose(page, 'Filter by department', 'Fleet')
    await expect(tick(page, 'QA-2025-0001')).toHaveCount(0)
    await choose(page, 'Filter by department', 'All departments')

    await expect(tick(page, 'QA-2025-0001')).not.toBeChecked()
    await expect(countLine(page)).toHaveText(`${total - 1} of ${total} assets selected`)
    await expect(downloadButton(page, total - 1)).toBeEnabled()
  })

  test('labels for the whole inventory download as one PDF (LABEL-09)', async ({
    page,
  }) => {
    const total = (await allAssets()).length

    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'QR labels')
    await expect(countLine(page)).toHaveText(`${total} of ${total} assets selected`)

    const downloads: string[] = []
    page.on('download', (file) => downloads.push(file.suggestedFilename()))
    const download = page.waitForEvent('download')
    await downloadButton(page, total).click()
    // The button counts while the file is being built, and cannot be pressed twice.
    const busy = page.getByRole('button', {
      name: new RegExp(`^Preparing [\\d,]+ of ${total}…$`),
    })
    await expect(busy).toBeDisabled()

    const file = await download
    expect(file.suggestedFilename()).toMatch(/^qr_labels.*\.pdf$/)
    expect(pdfPageCount(await file.path())).toBe(Math.ceil(total / LABELS_PER_PAGE))
    await expect(page.getByText(`Downloaded ${total} labels.`)).toBeVisible()
    await expect(downloadButton(page, total)).toBeEnabled()
    expect(downloads).toHaveLength(1)
  })
})

test.describe('QR labels: the finer points', () => {
  test('"Choose other assets" goes back to the full list (LABEL-02)', async ({
    page,
  }) => {
    const total = (await allAssets()).length

    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'All assets')
    await page.getByLabel('Search assets').fill('QA-2025-000')
    await page.getByRole('checkbox', { name: 'Select QA-2025-0006' }).check()
    await page.getByRole('checkbox', { name: 'Select QA-2025-0007' }).check()
    await page
      .getByRole('region', { name: 'Selected assets' })
      .getByRole('button', { name: 'Print labels' })
      .click()

    await expect(page.getByRole('heading', { name: 'QR labels' })).toBeVisible()
    await expect(page.getByText('Showing the 2 assets you chose.')).toBeVisible()
    await expectRowCount(page, 2)
    // A chosen set is printed as it is: no filter, no search.
    await expect(
      page.getByRole('combobox', { name: 'Filter by department' }),
    ).toHaveCount(0)
    await expect(page.getByLabel('Search assets')).toHaveCount(0)

    await page.getByRole('button', { name: 'Choose other assets' }).click()
    await expect(page.getByText(/Showing the .* you chose/)).toHaveCount(0)
    await expect(page).not.toHaveURL(/ids=/)
    await expect(
      page.getByRole('combobox', { name: 'Filter by department' }),
    ).toBeVisible()
    await expect(page.getByLabel('Search assets')).toBeVisible()
    await expectRowCount(page, total)
    await expect(countLine(page)).toHaveText(`${total} of ${total} assets selected`)
  })

  test('chosen assets that no longer exist are mentioned and left out (LABEL-03)', async ({
    page,
  }) => {
    await signInAt(page, '/labels?ids=item-006,qa-c-made-up')
    await expect(
      page.getByText(
        'Showing the 1 asset you chose. 1 asset was not found and left out.',
      ),
    ).toBeVisible()
    await expectRowCount(page, 1)
    await expect(
      table(page).getByRole('cell', { name: 'QA-2025-0006', exact: true }),
    ).toBeVisible()
    await expect(downloadButton(page, 1)).toBeEnabled()

    await page.goto('/labels?ids=qa-c-made-up-1,qa-c-made-up-2')
    await expect(page.getByText('No assets to label')).toBeVisible()
    await expect(
      page.getByText('The selected assets no longer exist. Choose other assets.'),
    ).toBeVisible()
    await expect(
      page.getByText('2 assets were not found and left out.', { exact: false }),
    ).toBeVisible()
    await expect(downloadButton(page, 0)).toBeDisabled()
  })

  test('search matches the asset ID or the name (LABEL-05)', async ({ page }) => {
    const hilux = (await allAssets()).filter(({ data }) =>
      `${stored(data.assetId)}\n${stored(data.name)}`.toLowerCase().includes('hilux'),
    ).length
    expect(hilux).toBeGreaterThan(0)

    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'QR labels')
    await page.getByLabel('Search assets').fill('Hilux')
    await expectRowCount(page, hilux)
    await expect(countLine(page)).toHaveText(`${hilux} of ${hilux} assets selected`)
    await expect(table(page).getByRole('row').filter({ hasText: 'Hilux' })).toHaveCount(
      hilux,
    )

    // By asset ID too.
    await page.getByLabel('Search assets').fill('NO-NAME-1')
    await expectRowCount(page, 1)

    await page.getByLabel('Search assets').fill('zzzz-nothing')
    await expect(page.getByText('No assets to label')).toBeVisible()
    await expect(
      page.getByText('Nothing matches this department and search.'),
    ).toBeVisible()
    await expect(downloadButton(page, 0)).toBeDisabled()
  })

  test('clicking a row or "Select all assets" changes the ticks (LABEL-07)', async ({
    page,
  }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'QR labels')
    await choose(page, 'Filter by department', 'Fleet')
    const total = await assetsInDepartment('dept-fleet', 'Fleet')
    await expect(countLine(page)).toHaveText(`${total} of ${total} assets selected`)

    // Anywhere on the row, not just the box.
    const row = table(page).getByRole('row').filter({ hasText: 'Toyota Hilux 2' })
    await row.getByRole('cell', { name: 'Toyota Hilux 2' }).click()
    await expect(row.getByRole('checkbox')).not.toBeChecked()
    await expect(countLine(page)).toHaveText(`${total - 1} of ${total} assets selected`)
    await row.getByRole('cell', { name: 'Toyota Hilux 2' }).click()
    await expect(row.getByRole('checkbox')).toBeChecked()

    const selectAll = page.getByRole('checkbox', { name: 'Select all assets' })
    await selectAll.click()
    await expect(countLine(page)).toHaveText(`0 of ${total} assets selected`)
    await expect(downloadButton(page, 0)).toBeDisabled()
    await expect(table(page).getByRole('checkbox', { checked: true })).toHaveCount(0)

    await selectAll.click()
    await expect(countLine(page)).toHaveText(`${total} of ${total} assets selected`)
    await expect(downloadButton(page, total)).toBeEnabled()
    await expect(row.getByRole('checkbox')).toBeChecked()
  })

  test('the preview shows the first ticked asset (LABEL-08)', async ({ page }) => {
    await signInAt(page, '/labels?ids=item-006,item-007')
    await expectRowCount(page, 2)

    await expect(
      preview(page).getByRole('img', { name: 'QR code for QA-2025-0006' }),
    ).toBeVisible()
    await expect(preview(page)).toContainText('Laptop 6')
    await expect(preview(page)).toContainText('QA-2025-0006')

    await tick(page, 'QA-2025-0006').uncheck()
    await expect(
      preview(page).getByRole('img', { name: 'QR code for QA-2025-0007' }),
    ).toBeVisible()
    await expect(preview(page)).toContainText('Pickup truck 7')

    await tick(page, 'QA-2025-0007').uncheck()
    await expect(preview(page).getByRole('img')).toHaveCount(0)
    await expect(
      preview(page).getByText('Select an asset to see its label.'),
    ).toBeVisible()
  })

  test('arriving from an asset page, the banner says only what is true (LABEL-11)', async ({
    page,
  }) => {
    await signInAt(page, '/assets/item-006')
    await page
      .getByRole('region', { name: 'QR code' })
      .getByRole('link', { name: 'Print label' })
      .click()

    await expect(page.getByRole('heading', { name: 'QR labels' })).toBeVisible()
    await expect(page).toHaveURL(/[?&]ids=item-006(&|$)/)
    await expect(page.getByText('Showing the 1 asset you chose.')).toBeVisible()
    // Nothing was selected in the asset list on the way here.
    await expect(page.getByText(/selected in the asset list/i)).toHaveCount(0)
    await expect(preview(page)).toContainText('QA-2025-0006')
  })

  test('printing labels does not mark assets as tagged (LABEL-12)', async ({ page }) => {
    await withAsset('qa-c-label-untagged', { assetId: 'QA-C-LABEL-1' }, async () => {
      await signInAsAdmin(page, accounts.admin.email)
      const tagged = await statValue(page, 'Tagged with QR').innerText()

      // One seeded asset and one of this test's own, neither with a QR code.
      await page.goto('/labels?ids=item-001,qa-c-label-untagged')
      const download = page.waitForEvent('download')
      await downloadButton(page, 2).click()
      expect(pdfPageCount(await (await download).path())).toBe(1)
      await expect(page.getByText('Downloaded 2 labels.')).toBeVisible()

      await open(page, 'Dashboard')
      await expect(statValue(page, 'Tagged with QR')).toHaveText(tagged)
      for (const id of ['item-001', 'qa-c-label-untagged']) {
        const asset = (await db.doc(`items/${id}`).get()).data() ?? {}
        expect(asset.isTagged ?? false).toBe(false)
        expect(asset.qrCodeUrl).toBeUndefined()
      }
    })
  })
})
