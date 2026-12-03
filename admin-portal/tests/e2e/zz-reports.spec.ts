// Reports: the PDF reports and the CSV exports (QA catalogue cases REPORT-03
// to REPORT-11). Records these tests add are called "QA-C …" and are removed
// again.
import { readFileSync } from 'node:fs'

import { expect, test, type Download, type Locator, type Page } from '@playwright/test'
import { Timestamp } from 'firebase-admin/firestore'

import { accounts, emulatorDb, signIn, signInAsAdmin } from './helpers'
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
  for (const section of ['Reports', 'All assets']) {
    await page.getByRole('link', { name: section, exact: true }).click()
    await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible({
      timeout: 60_000,
    })
  }
  await page.close()
})

/** Rows on the first page of an "Inventory Summary" PDF, and on the others. */
const SUMMARY_ROWS_FIRST_PAGE = 30
const SUMMARY_ROWS_NEXT_PAGES = 36

const card = (page: Page, title: string) => page.getByRole('region', { name: title })
const BUTTONS = [
  'Download quarterly PDF',
  'Download assets PDF',
  'Download department PDF',
  'Download CSV',
  'Download custom CSV',
]

async function openReports(page: Page) {
  await signInAsAdmin(page, accounts.admin.email)
  await open(page, 'Reports')
  // The buttons work once the assets have loaded.
  await expect(
    page.getByRole('button', { name: 'Download CSV', exact: true }),
  ).toBeEnabled()
}

/** Picks an option of a select inside one report card. */
async function pick(page: Page, scope: Locator, label: string, option: string) {
  await scope.getByRole('combobox', { name: label, exact: true }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

/** The names a select inside one report card offers. */
async function optionsOf(page: Page, scope: Locator, label: string) {
  await scope.getByRole('combobox', { name: label, exact: true }).click()
  const names = await page.getByRole('option').allInnerTexts()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('option')).toHaveCount(0)
  return names.map((name) => name.trim())
}

/** Counts the downloads a page starts, to show that none did. */
function countDownloads(page: Page) {
  const seen: Download[] = []
  page.on('download', (file) => seen.push(file))
  return seen
}

/** Checks the file is a PDF of some substance and reads what can be read simply. */
function readPdf(path: string) {
  const bytes = readFileSync(path)
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
  expect(bytes.length).toBeGreaterThan(5_000)
  const text = bytes.toString('latin1')
  // The title is an object of its own, which the document details point at.
  const reference = /\/Title (\d+) 0 R/.exec(text)?.[1] ?? ''
  const title = text.split(`\n${reference} 0 obj\n(`)[1]?.split(')\nendobj')[0] ?? ''
  return {
    pages: (text.match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length,
    title,
  }
}

function summaryPages(rows: number): number {
  return (
    1 + Math.ceil(Math.max(0, rows - SUMMARY_ROWS_FIRST_PAGE) / SUMMARY_ROWS_NEXT_PAGES)
  )
}

/** A CSV file as rows of fields. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  // Without the byte-order mark Excel needs at the start.
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  for (let index = 0; index < body.length; index++) {
    const char = body[index]
    if (quoted) {
      if (char !== '"') field += char
      else if (body[index + 1] === '"') {
        field += '"'
        index++
      } else quoted = false
    } else if (char === '"') quoted = true
    else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (char !== '\r') field += char
  }
  if (field !== '' || row.length > 0) rows.push([...row, field])
  return rows
}

/** A downloaded CSV as one record per asset, keyed by the column headers. */
async function csvRecords(file: Download) {
  const text = readFileSync(await file.path(), 'utf8')
  const [headers = [], ...rows] = parseCsv(text)
  return {
    text,
    headers,
    records: rows.map((row) =>
      Object.fromEntries(headers.map((header, index) => [header, row[index] ?? ''])),
    ),
  }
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

interface StoredAsset {
  id: string
  assetId: string
  department: string
  status: string
  /** When it was bought, or failing that recorded; null when neither is known. */
  acquired: Date | null
}

function dateOf(value: unknown): Date | null {
  if (value instanceof Timestamp) return value.toDate()
  if (typeof value === 'string' && value.trim() !== '') {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? null : date
  }
  return null
}

async function allAssets(): Promise<StoredAsset[]> {
  const snapshot = await db.collection('items').get()
  return snapshot.docs.map((document) => {
    const data = document.data()
    const status = stored(data.status).toLowerCase()
    return {
      id: document.id,
      assetId: stored(data.assetId) || stored(data.qrCodeId) || document.id,
      department: stored(data.departmentId) || stored(data.department),
      status: status === 'available' ? 'active' : status,
      acquired: dateOf(data.purchaseDate) ?? dateOf(data.createdAt),
    }
  })
}

const inDepartment = (asset: StoredAsset, id: string, name: string) =>
  asset.department === id || asset.department.toLowerCase() === name.toLowerCase()

test.describe('reports', () => {
  test('the complete assets report downloads as a PDF (REPORT-04)', async ({ page }) => {
    await openReports(page)
    const total = (await allAssets()).length

    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download assets PDF' }).click()
    const file = await download
    const name = file.suggestedFilename()
    expect(name).toMatch(/^asset_summary_\d+\.pdf$/)
    await expect(page.getByText(`Downloaded ${name}`)).toBeVisible()

    // Every asset is in it: the table runs to as many pages as that takes.
    const pdf = readPdf(await file.path())
    expect(pdf.title).toBe('Inventory Summary')
    expect(pdf.pages).toBe(summaryPages(total))
    await expect(card(page, 'Complete assets report').getByRole('status')).toHaveCount(0)
  })

  test('the department report downloads for the chosen department (REPORT-05)', async ({
    page,
  }) => {
    const report = card(page, 'Department report')
    // Enough extra Fleet assets, stored by name as the Toyota Hilux are, that
    // leaving such assets out would make the PDF a page shorter.
    const extra = Array.from({ length: 21 }, (_, index) =>
      db.doc(`items/qa-c-report-fleet-${index + 1}`),
    )
    const batch = db.batch()
    extra.forEach((asset, index) =>
      batch.set(asset, {
        assetId: `QA-C-FLEET-${index + 1}`,
        name: `QA-C fleet trailer ${index + 1}`,
        categoryId: 'cat-vehicles',
        departmentId: 'fleet',
        status: 'active',
      }),
    )
    await batch.commit()
    try {
      await openReports(page)
      const downloads = countDownloads(page)

      await page.getByRole('button', { name: 'Download department PDF' }).click()
      await expect(report.getByRole('status')).toHaveText('Choose a department first.')
      expect(downloads).toHaveLength(0)

      const assets = await allAssets()
      const fleet = assets.filter((asset) => inDepartment(asset, 'dept-fleet', 'Fleet'))
      const byIdOnly = assets.filter((asset) => asset.department === 'dept-fleet')
      expect(summaryPages(fleet.length)).toBeGreaterThan(summaryPages(byIdOnly.length))

      await pick(page, report, 'Department', 'Fleet')
      const download = page.waitForEvent('download')
      await page.getByRole('button', { name: 'Download department PDF' }).click()
      const file = await download
      const name = file.suggestedFilename()
      expect(name).toMatch(/^dept_dept-fleet_\d+\.pdf$/)
      await expect(page.getByText(`Downloaded ${name}`)).toBeVisible()
      await expect(report.getByRole('status')).toHaveCount(0)

      const pdf = readPdf(await file.path())
      expect(pdf.title).toBe('Inventory Summary: Fleet')
      expect(pdf.pages).toBe(summaryPages(fleet.length))
    } finally {
      const removal = db.batch()
      extra.forEach((asset) => removal.delete(asset))
      await removal.commit()
    }
  })

  test('the custom CSV export filters by department and status (REPORT-08)', async ({
    page,
  }) => {
    const expected = (await allAssets())
      .filter(
        (asset) =>
          inDepartment(asset, 'dept-workshop', 'Workshop') && asset.status === 'active',
      )
      .map((asset) => asset.assetId)
      .sort()
    expect(expected.length).toBeGreaterThan(0)

    await openReports(page)
    const custom = card(page, 'Custom CSV export')
    await pick(page, custom, 'Department', 'Workshop')
    await pick(page, custom, 'Status', 'Active')
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download custom CSV' }).click()
    const file = await download
    const name = file.suggestedFilename()
    expect(name).toMatch(/^custom_report_\d+\.csv$/)
    await expect(page.getByText(`Downloaded ${name}`)).toBeVisible()

    const { records } = await csvRecords(file)
    expect(records.map((record) => record['Asset ID']).sort()).toEqual(expected)
    for (const record of records) {
      expect(record.Department).toBe('Workshop')
      // Older records say "available", which the portal treats as active.
      expect(['active', 'available']).toContain(record.Status.toLowerCase())
    }

    // The same assets All assets shows with those filters.
    await open(page, 'All assets')
    await choose(page, 'Filter by department', 'Workshop')
    await choose(page, 'Filter by status', 'Active')
    await expect(
      page.getByText(new RegExp(`^${expected.length} of [\\d,]+ assets$`)),
    ).toBeVisible()
  })

  test('CSV exports show names for location and assignee (REPORT-10)', async ({
    page,
  }) => {
    await withAsset(
      'qa-c-report-names',
      {
        assetId: 'QA-C-REPORT-NAMES',
        name: 'QA-C named van',
        categoryId: 'cat-vehicles',
        departmentId: 'dept-fleet',
        locationId: 'loc-main',
        assignedTo: 'staff-ahmed',
      },
      async () => {
        await openReports(page)
        const download = page.waitForEvent('download')
        await page.getByRole('button', { name: 'Download CSV', exact: true }).click()
        const file = await download
        const name = file.suggestedFilename()
        expect(name).toMatch(/^inventory_export_\d+\.csv$/)
        await expect(page.getByText(`Downloaded ${name}`)).toBeVisible()

        const { text, headers, records } = await csvRecords(file)
        expect(headers).toEqual(expect.arrayContaining(['Location', 'Assigned To']))
        expect(records).toHaveLength((await allAssets()).length)
        const row = records.find((record) => record['Asset ID'] === 'QA-C-REPORT-NAMES')
        expect(row).toMatchObject({
          Name: 'QA-C named van',
          Category: 'Vehicles',
          Department: 'Fleet',
          Location: 'Main yard',
          'Assigned To': 'Ahmed Khan',
        })
        // No internal codes anywhere in the file.
        for (const code of ['loc-main', 'loc-b', 'staff-ahmed', 'staff-sara', 'dept-']) {
          expect(text).not.toContain(code)
        }
      },
    )
  })
})

test.describe('reports: the finer points', () => {
  test('the quarter and year can be chosen (REPORT-03)', async ({ page }) => {
    const now = new Date()
    const thisQuarter = `Q${Math.floor(now.getMonth() / 3) + 1}`
    const thisYear = now.getFullYear()
    const earliest = thisYear - 5

    await openReports(page)
    const quarterly = card(page, 'Quarterly asset report')
    await expect(quarterly.getByRole('combobox', { name: 'Quarter' })).toHaveText(
      thisQuarter,
    )
    await expect(quarterly.getByRole('combobox', { name: 'Year' })).toHaveText(
      String(thisYear),
    )
    expect(await optionsOf(page, quarterly, 'Quarter')).toEqual(['Q1', 'Q2', 'Q3', 'Q4'])
    expect(await optionsOf(page, quarterly, 'Year')).toEqual(
      [0, 1, 2, 3, 4, 5].map((back) => String(thisYear - back)),
    )

    await pick(page, quarterly, 'Quarter', 'Q1')
    await pick(page, quarterly, 'Year', String(earliest))
    await expect(quarterly).toContainText(`January - March ${earliest}`)

    // Whatever was on record by the end of that quarter. Assets with no date
    // at all cannot be placed in time and are always included.
    const quarterEnd = new Date(earliest, 3, 1)
    const onRecord = (await allAssets()).filter(
      (asset) => asset.acquired === null || asset.acquired < quarterEnd,
    )
    const downloads = countDownloads(page)
    if (onRecord.length === 0) {
      await page.getByRole('button', { name: 'Download quarterly PDF' }).click()
      await expect(quarterly.getByRole('status')).toHaveText(
        `No assets recorded up to the end of Q1 ${earliest}.`,
      )
      expect(downloads).toHaveLength(0)
    }

    // With an asset bought before then, the file carries the quarter and year.
    await withAsset(
      'qa-c-report-old',
      {
        assetId: 'QA-C-REPORT-OLD',
        name: 'QA-C old press',
        purchaseDate: Timestamp.fromDate(new Date(earliest - 1, 5, 15)),
      },
      async () => {
        await expect(page.getByText(/[\d,]+ assets\. Files are built/)).toBeVisible()
        const download = page.waitForEvent('download')
        await page.getByRole('button', { name: 'Download quarterly PDF' }).click()
        const file = await download
        const name = file.suggestedFilename()
        expect(name).toMatch(new RegExp(`^Q1_${earliest}_Asset_Report_\\d+\\.pdf$`))
        await expect(page.getByText(`Downloaded ${name}`)).toBeVisible()
        await expect(quarterly.getByRole('status')).toHaveCount(0)
        expect(readPdf(await file.path()).pages).toBeGreaterThan(1)
      },
    )
  })

  test('a department with no assets says so (REPORT-06)', async ({ page }) => {
    const empty = db.doc('departments/qa-c-report-empty')
    await empty.set({
      name: 'QA-C Empty dept',
      nameLower: 'qa-c empty dept',
      isActive: true,
    })
    try {
      await openReports(page)
      const downloads = countDownloads(page)
      const report = card(page, 'Department report')
      await pick(page, report, 'Department', 'QA-C Empty dept')
      await page.getByRole('button', { name: 'Download department PDF' }).click()
      await expect(report.getByRole('status')).toHaveText(
        'No assets belong to QA-C Empty dept.',
      )
      // The button is ready again and nothing was downloaded.
      await expect(
        page.getByRole('button', { name: 'Download department PDF' }),
      ).toBeEnabled()
      expect(downloads).toHaveLength(0)
      await expect(page.getByText(/^Downloaded /)).toHaveCount(0)
    } finally {
      await empty.delete()
    }
  })

  test('inactive departments can still be reported on (REPORT-07)', async ({ page }) => {
    await openReports(page)
    for (const title of ['Department report', 'Custom CSV export']) {
      const offered = await optionsOf(page, card(page, title), 'Department')
      // Marked, so it is not mistaken for a department still in use.
      expect(offered).toContain('IT (inactive)')
      expect(offered).not.toContain('IT')
      expect(offered).toEqual(expect.arrayContaining(['Finance', 'Fleet', 'Workshop']))
    }
  })

  test('a custom export with no match says so (REPORT-09)', async ({ page }) => {
    // Nothing belongs to the closed IT department.
    const inIt = (await allAssets()).filter((asset) =>
      inDepartment(asset, 'dept-it', 'IT'),
    )
    expect(inIt).toHaveLength(0)

    await openReports(page)
    const downloads = countDownloads(page)
    const custom = card(page, 'Custom CSV export')
    await pick(page, custom, 'Department', 'IT (inactive)')
    await pick(page, custom, 'Status', 'Retired')
    await page.getByRole('button', { name: 'Download custom CSV' }).click()
    await expect(custom.getByRole('status')).toHaveText(
      'No assets match the selected filters.',
    )
    expect(downloads).toHaveLength(0)

    // The message goes once the filters match something again.
    await pick(page, custom, 'Department', 'Any department')
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download custom CSV' }).click()
    const { records } = await csvRecords(await download)
    await expect(custom.getByRole('status')).toHaveCount(0)
    expect(records.length).toBeGreaterThan(0)
    for (const record of records) expect(record.Status.toLowerCase()).toBe('retired')
  })

  test('only one report builds at a time (REPORT-11)', async ({ page }) => {
    await openReports(page)
    // Hold the report's fonts back, so that it is still building when looked at.
    let release: () => void = () => undefined
    const held = new Promise<void>((resolve) => (release = resolve))
    await page.route('**/fonts/*.ttf', async (route) => {
      await held
      await route.continue()
    })

    const download = page.waitForEvent('download')
    try {
      await page.getByRole('button', { name: 'Download quarterly PDF' }).click()
      const building = page.getByRole('button', { name: 'Building…' })
      await expect(building).toHaveCount(1)
      await expect(building).toBeDisabled()
      await expect(card(page, 'Quarterly asset report')).toContainText('Building…')
      for (const name of BUTTONS.filter((label) => label !== 'Download quarterly PDF')) {
        await expect(page.getByRole('button', { name, exact: true })).toBeDisabled()
      }
    } finally {
      release()
    }

    const file = await download
    expect(file.suggestedFilename()).toMatch(/^Q[1-4]_\d{4}_Asset_Report_\d+\.pdf$/)
    for (const name of BUTTONS) {
      await expect(page.getByRole('button', { name, exact: true })).toBeEnabled()
    }
    await expect(page.getByRole('button', { name: 'Building…' })).toHaveCount(0)
  })
})
