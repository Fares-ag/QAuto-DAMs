// The asset list (All assets): search, filters, sorting, selection and the
// bulk actions. Cases LIST-xx of the QA catalogue (docs/qa/cases.json).
// Every test works on assets of its own (ids "qa-b-list-…") and removes them,
// so the seeded inventory is the same afterwards and the file can run twice.
import { readFile } from 'node:fs/promises'

import { expect, test, type Page } from '@playwright/test'
import type { DocumentData } from 'firebase-admin/firestore'

import { accounts, emulatorDb, signInAsAdmin, statValue } from './helpers'
import { choose, historyOf, open, removeAsset } from './support'

const db = emulatorDb()

// The dev server builds the portal on the first request of a run, which on a
// busy machine can take longer than one test is allowed. Ask for it once
// before the tests, so the first of them is not the one that pays.
test.beforeAll(async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL })
  await page.goto('/login', { timeout: 25_000 }).catch(() => undefined)
  await page.close()
})

type AssetData = Record<string, unknown>

/** A plain asset as the apps write one today. */
function asset(assetId: string, data: AssetData = {}): AssetData {
  return {
    assetId,
    name: `QA-B ${assetId}`,
    categoryId: 'cat-equipment',
    departmentId: 'dept-workshop',
    status: 'active',
    isAvailable: true,
    ...data,
  }
}

/** Assets of this file's own, by document id; removed with their history. */
async function withAssets(assets: Record<string, AssetData>, run: () => Promise<void>) {
  await Promise.all(
    Object.entries(assets).map(([id, data]) => db.doc(`items/${id}`).set(data)),
  )
  try {
    await run()
  } finally {
    await Promise.all(Object.keys(assets).map((id) => removeAsset(id)))
  }
}

const stored = async (id: string) => (await db.doc(`items/${id}`).get()).data() ?? {}

async function inventorySize() {
  return (await db.collection('items').count().get()).data().count
}

const assetsTable = (page: Page) => page.getByRole('table', { name: 'Assets' })
const searchBox = (page: Page) => page.getByLabel('Search assets')
const clearFilters = (page: Page) => page.getByRole('button', { name: 'Clear filters' })
const selectionBar = (page: Page) => page.getByRole('region', { name: 'Selected assets' })

function rowFor(page: Page, assetId: string) {
  return assetsTable(page)
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name: assetId, exact: true }) })
}

async function tick(page: Page, assetId: string) {
  await page.getByRole('checkbox', { name: `Select ${assetId}`, exact: true }).check()
}

async function openList(page: Page) {
  await signInAsAdmin(page, accounts.admin.email)
  await open(page, 'All assets')
  await expect(assetsTable(page)).toBeVisible()
}

/** The list shows exactly these assets (any order) out of the whole inventory. */
async function expectListed(page: Page, assetIds: string[]) {
  await expect(
    page.getByText(new RegExp(`^${assetIds.length} of [\\d,]+ assets?$`)),
  ).toBeVisible()
  await expect(assetsTable(page).getByRole('row')).toHaveCount(assetIds.length + 1)
  for (const assetId of assetIds) await expect(rowFor(page, assetId)).toBeVisible()
}

/** The text of every data row, top to bottom. */
async function rowTexts(page: Page) {
  const rows = await assetsTable(page).getByRole('row').allInnerTexts()
  return rows.slice(1)
}

/** The value of one column, top to bottom. Column 0 is the tick box. */
async function columnValues(page: Page, column: number, rowCount: number) {
  const rows = assetsTable(page).getByRole('row')
  const values: string[] = []
  for (let row = 1; row <= rowCount; row++) {
    values.push(await rows.nth(row).getByRole('cell').nth(column).innerText())
  }
  return values
}

const statNumber = async (page: Page, label: string) =>
  Number((await statValue(page, label).innerText()).replaceAll(',', ''))

test.describe('search and filters', () => {
  test('filter by department: ids, stored names and inactive departments (LIST-06)', async ({
    page,
  }) => {
    await withAssets(
      {
        'qa-b-list-dept-1': asset('QA-B-DEPT-1', { departmentId: 'dept-fleet' }),
        // The old import stored the department's name where its id belongs.
        'qa-b-list-dept-2': asset('QA-B-DEPT-2', { departmentId: 'fleet' }),
        'qa-b-list-dept-3': asset('QA-B-DEPT-3', { departmentId: 'dept-workshop' }),
        'qa-b-list-dept-4': asset('QA-B-DEPT-4', { departmentId: 'dept-it' }),
      },
      async () => {
        await openList(page)
        await searchBox(page).fill('QA-B-DEPT-')
        await expectListed(page, [
          'QA-B-DEPT-1',
          'QA-B-DEPT-2',
          'QA-B-DEPT-3',
          'QA-B-DEPT-4',
        ])

        await choose(page, 'Filter by department', 'Fleet')
        await expect(page).toHaveURL(/dept=dept-fleet/)
        await expectListed(page, ['QA-B-DEPT-1', 'QA-B-DEPT-2'])
        for (const assetId of ['QA-B-DEPT-1', 'QA-B-DEPT-2']) {
          await expect(
            rowFor(page, assetId).getByRole('cell', { name: 'Fleet', exact: true }),
          ).toBeVisible()
        }

        // A seeded vehicle that stores "fleet" as a name is a Fleet asset too.
        await searchBox(page).fill('Hilux 2.7')
        await expect(page.getByText(/^[1-9]\d* of [\d,]+ assets$/)).toBeVisible()
        await expect(
          rowFor(page, '100002').getByRole('cell', { name: 'Fleet', exact: true }),
        ).toBeVisible()

        // IT is inactive and is still offered as a filter.
        await searchBox(page).fill('QA-B-DEPT-')
        await choose(page, 'Filter by department', 'IT')
        await expect(page).toHaveURL(/dept=dept-it/)
        await expectListed(page, ['QA-B-DEPT-4'])
      },
    )
  })

  test('filter by category: ids and stored names (LIST-07)', async ({ page }) => {
    await withAssets(
      {
        'qa-b-list-cat-1': asset('QA-B-CAT-1', { categoryId: 'cat-vehicles' }),
        'qa-b-list-cat-2': asset('QA-B-CAT-2', { categoryId: 'vehicles' }),
        'qa-b-list-cat-3': asset('QA-B-CAT-3', { categoryId: 'cat-equipment' }),
      },
      async () => {
        await openList(page)
        await searchBox(page).fill('QA-B-CAT-')
        await expectListed(page, ['QA-B-CAT-1', 'QA-B-CAT-2', 'QA-B-CAT-3'])

        await choose(page, 'Filter by category', 'Vehicles')
        await expect(page).toHaveURL(/cat=cat-vehicles/)
        await expectListed(page, ['QA-B-CAT-1', 'QA-B-CAT-2'])
        for (const assetId of ['QA-B-CAT-1', 'QA-B-CAT-2']) {
          await expect(
            rowFor(page, assetId).getByRole('cell', { name: 'Vehicles', exact: true }),
          ).toBeVisible()
        }

        await searchBox(page).fill('Hilux 2.7')
        await expect(
          rowFor(page, '100002').getByRole('cell', { name: 'Vehicles', exact: true }),
        ).toBeVisible()
      },
    )
  })

  test('filter by assignment (LIST-08)', async ({ page }) => {
    await withAssets(
      {
        'qa-b-list-asg-1': asset('QA-B-ASG-1', { assignedTo: 'staff-ahmed' }),
        'qa-b-list-asg-2': asset('QA-B-ASG-2'),
      },
      async () => {
        await signInAsAdmin(page, accounts.admin.email)
        // The list has to agree with the dashboard's two figures.
        const assigned = await statNumber(page, 'Assigned')
        const unassigned = await statNumber(page, 'Unassigned')
        const total = assigned + unassigned
        await open(page, 'All assets')

        await choose(page, 'Filter by assignment', 'Assigned')
        await expect(page).toHaveURL(/assigned=yes/)
        await expect(
          page.getByText(`${assigned} of ${total} assets`, { exact: true }),
        ).toBeVisible()
        await searchBox(page).fill('QA-B-ASG-')
        await expectListed(page, ['QA-B-ASG-1'])

        await searchBox(page).fill('')
        await choose(page, 'Filter by assignment', 'Unassigned')
        await expect(page).toHaveURL(/assigned=no/)
        await expect(
          page.getByText(`${unassigned} of ${total} assets`, { exact: true }),
        ).toBeVisible()
        await searchBox(page).fill('QA-B-ASG-')
        await expectListed(page, ['QA-B-ASG-2'])
      },
    )
  })

  test('filters combine and survive a reload and Back (LIST-09)', async ({ page }) => {
    await withAssets(
      { 'qa-b-list-combo': asset('QA-B-COMBO-1', { name: 'QA-B bench scanner' }) },
      async () => {
        await openList(page)
        await choose(page, 'Filter by status', 'Active')
        await choose(page, 'Filter by department', 'Workshop')
        await searchBox(page).fill('scanner')

        const expectFilters = async () => {
          await expect(page).toHaveURL(/status=active/)
          await expect(page).toHaveURL(/dept=dept-workshop/)
          await expect(page).toHaveURL(/q=scanner/)
          await expect(searchBox(page)).toHaveValue('scanner')
          await expect(
            page.getByRole('combobox', { name: 'Filter by status' }),
          ).toHaveText('Active')
          await expect(
            page.getByRole('combobox', { name: 'Filter by department' }),
          ).toHaveText('Workshop')
        }
        await expectFilters()
        // Settled once every row left satisfies all three filters.
        await expect
          .poll(async () => {
            const rows = await rowTexts(page)
            return (
              rows.length > 0 &&
              rows.every(
                (row) =>
                  /scanner/i.test(row) &&
                  row.includes('Active') &&
                  row.includes('Workshop'),
              )
            )
          })
          .toBe(true)
        const before = await rowTexts(page)
        expect(before.some((row) => row.includes('QA-B-COMBO-1'))).toBe(true)

        await page.reload()
        await expectFilters()
        await expect.poll(() => rowTexts(page)).toEqual(before)

        await rowFor(page, 'QA-B-COMBO-1')
          .getByRole('cell', { name: 'QA-B-COMBO-1', exact: true })
          .click()
        await expect(
          page.getByRole('heading', { name: 'QA-B bench scanner' }),
        ).toBeVisible()
        await page.goBack()
        await expectFilters()
        await expect.poll(() => rowTexts(page)).toEqual(before)
      },
    )
  })

  test('search also matches the description (LIST-02)', async ({ page }) => {
    await withAssets({ 'qa-b-list-desc': asset('QA-B-DESC-1') }, async () => {
      await signInAsAdmin(page, accounts.admin.email)
      await page.goto('/assets/qa-b-list-desc/edit')
      await page.getByLabel(/^Description/).fill('blue qabtoolbox')
      await page.getByRole('button', { name: 'Save changes' }).click()
      await expect(page.getByRole('link', { name: 'Edit' })).toBeVisible()

      // The asset page's own link back to the list.
      await page.getByRole('main').getByRole('link', { name: 'All assets' }).click()
      await expect(page.getByRole('heading', { name: 'All assets' })).toBeVisible()
      await searchBox(page).fill('qabtoolbox')
      await expectListed(page, ['QA-B-DESC-1'])
    })
  })

  test('"Clear filters" shows only while a filter is set, and keeps the sort (LIST-10)', async ({
    page,
  }) => {
    const total = await inventorySize()
    await openList(page)
    await expect(page.getByText(`${total} assets`, { exact: true })).toBeVisible()

    await page.getByRole('button', { name: 'Name', exact: true }).click()
    await expect(page).toHaveURL(/sort=name/)
    // A sort is not a filter.
    await expect(clearFilters(page)).toHaveCount(0)

    await choose(page, 'Filter by status', 'Retired')
    await expect(clearFilters(page)).toBeVisible()
    await clearFilters(page).click()
    await expect(clearFilters(page)).toHaveCount(0)
    await expect(page.getByText(`${total} assets`, { exact: true })).toBeVisible()

    await searchBox(page).fill('lift')
    await expect(clearFilters(page)).toBeVisible()
    await clearFilters(page).click()
    await expect(clearFilters(page)).toHaveCount(0)
    await expect(searchBox(page)).toHaveValue('')
    await expect(page.getByText(`${total} assets`, { exact: true })).toBeVisible()

    // Still sorted by name, in the address and on screen.
    await expect(page).toHaveURL(/sort=name/)
    await expect(page).not.toHaveURL(/status=|q=/)
    await expect(page.getByRole('columnheader', { name: 'Name' })).toHaveAttribute(
      'aria-sort',
      'ascending',
    )
    const names = (await columnValues(page, 2, 6)).map((name) => name.toLowerCase())
    expect(names).toEqual([...names].sort())
  })

  test('the header counts assets (LIST-13)', async ({ page }) => {
    const total = await inventorySize()
    await openList(page)
    await expect(page.getByText(`${total} assets`, { exact: true })).toBeVisible()

    await searchBox(page).fill('QA-2025-0007')
    await expect(page.getByText(`1 of ${total} assets`, { exact: true })).toBeVisible()

    await searchBox(page).fill('')
    await expect(page.getByText(`${total} assets`, { exact: true })).toBeVisible()
  })

  test('nothing matching shows an explanation (LIST-14)', async ({ page }) => {
    await openList(page)
    await searchBox(page).fill('zzzz-nothing')
    await expect(page.getByText('No assets match these filters')).toBeVisible()
    await expect(
      page.getByText('Try a different search, or clear the filters.'),
    ).toBeVisible()
    await expect(page.getByText(/^0 of [\d,]+ assets$/)).toBeVisible()
  })

  test('unknown values in the address do no harm (LIST-31)', async ({ page }) => {
    const total = await inventorySize()
    await signInAsAdmin(page, accounts.admin.email)

    // Options that mean nothing are dropped: the whole list, no filter set.
    await page.goto('/assets?assigned=maybe&sort=nope&dir=sideways')
    await expect(page.getByRole('heading', { name: 'All assets' })).toBeVisible()
    await expect(page.getByText(`${total} assets`, { exact: true })).toBeVisible()
    await expect(clearFilters(page)).toHaveCount(0)

    // A status or department that does not exist matches nothing.
    for (const [address, filter] of [
      ['/assets?status=bogus', 'Filter by status'],
      ['/assets?dept=bogus', 'Filter by department'],
    ] as const) {
      await page.goto(address)
      await expect(page.getByRole('heading', { name: 'All assets' })).toBeVisible()
      await expect(page.getByText(`0 of ${total} assets`, { exact: true })).toBeVisible()
      await expect(page.getByText('No assets match these filters')).toBeVisible()
      await expect(page.getByRole('combobox', { name: filter })).toHaveText('')

      await clearFilters(page).click()
      await expect(page.getByText(`${total} assets`, { exact: true })).toBeVisible()
      await expect(page).not.toHaveURL(/bogus/)
    }
  })

  test('odd stored values are shown as stored (LIST-32)', async ({ page }) => {
    await openList(page)
    await searchBox(page).fill('Hilux 2.7')
    const hilux = rowFor(page, '100002')
    // A status that is not one, and an assignee typed as free text.
    await expect(hilux.getByRole('cell', { name: 'In Use', exact: true })).toBeVisible()
    await expect(hilux.getByRole('cell', { name: 'Ahmed', exact: true })).toBeVisible()

    // A name and a department stored as maps.
    await searchBox(page).fill('MAP-NAME-1')
    const mapped = rowFor(page, 'MAP-NAME-1')
    await expect(
      mapped.getByRole('cell', { name: 'Mapped compressor', exact: true }),
    ).toBeVisible()
    await expect(
      mapped.getByRole('cell', { name: 'Workshop', exact: true }),
    ).toBeVisible()
    await expect(mapped).not.toContainText('[object Object]')
  })
})

test.describe('with one asset in the inventory', () => {
  // The only way to see "1 asset" is an inventory of one, so the seeded
  // assets are set aside for a moment. They are put back in a hook, which
  // runs even when the test fails or times out.
  let aside: { id: string; data: DocumentData }[] = []

  test.afterEach(async () => {
    await db.doc('items/qa-b-list-only').delete()
    for (let start = 0; start < aside.length; start += 400) {
      const batch = db.batch()
      for (const row of aside.slice(start, start + 400)) {
        batch.set(db.doc(`items/${row.id}`), row.data)
      }
      await batch.commit()
    }
    aside = []
  })

  test('the header reads "1 asset", never "1 assets" (LIST-13)', async ({ page }) => {
    await openList(page)
    const total = await inventorySize()
    await expect(page.getByText(`${total} assets`, { exact: true })).toBeVisible()

    const everything = await db.collection('items').get()
    aside = everything.docs.map((row) => ({ id: row.id, data: row.data() }))
    for (let start = 0; start < everything.docs.length; start += 400) {
      const batch = db.batch()
      for (const row of everything.docs.slice(start, start + 400)) batch.delete(row.ref)
      await batch.commit()
    }
    await db.doc('items/qa-b-list-only').set(asset('QA-B-ONLY-1'))

    await expect(page.getByText('1 asset', { exact: true })).toBeVisible()
    await searchBox(page).fill('QA-B-ONLY-1')
    await expect(page.getByText('1 of 1 asset', { exact: true })).toBeVisible()
  })
})

test.describe('sorting', () => {
  test('a third click removes the sort, and every column sorts (LIST-12)', async ({
    page,
  }) => {
    // Document ids are in a different order from every column's values, so
    // an unsorted list cannot pass for a sorted one.
    await withAssets(
      {
        'qa-b-list-sort-c': asset('QA-B-SORT-1', {
          name: 'QA-B sort alpha',
          categoryId: 'cat-electronics',
          departmentId: 'dept-finance',
          status: 'active',
          assignedTo: 'staff-ahmed',
          locationId: 'loc-main',
          purchaseDate: new Date(2021, 0, 10),
        }),
        'qa-b-list-sort-a': asset('QA-B-SORT-2', {
          name: 'QA-B sort bravo',
          categoryId: 'cat-equipment',
          departmentId: 'dept-fleet',
          status: 'inactive',
          assignedTo: 'staff-sara',
          locationId: 'loc-b',
          purchaseDate: new Date(2022, 1, 10),
        }),
        'qa-b-list-sort-b': asset('QA-B-SORT-3', {
          name: 'QA-B sort charlie',
          categoryId: 'cat-vehicles',
          departmentId: 'dept-workshop',
          status: 'retired',
          assignedTo: 'Zed Contractor',
          locationId: 'Zone 9',
          purchaseDate: new Date(2023, 2, 10),
        }),
      },
      async () => {
        const ascending = ['QA-B-SORT-1', 'QA-B-SORT-2', 'QA-B-SORT-3']
        const descending = [...ascending].reverse()
        await openList(page)
        await searchBox(page).fill('QA-B-SORT-')
        await expectListed(page, ascending)

        const header = (name: string) => page.getByRole('columnheader', { name })
        const sortBy = (name: string) =>
          page.getByRole('button', { name, exact: true }).click()
        const order = () => columnValues(page, 1, 3)

        await sortBy('Name')
        await expect(header('Name')).toHaveAttribute('aria-sort', 'ascending')
        await expect(page).toHaveURL(/sort=name/)
        await expect.poll(order).toEqual(ascending)

        await sortBy('Name')
        await expect(header('Name')).toHaveAttribute('aria-sort', 'descending')
        await expect(page).toHaveURL(/dir=desc/)
        await expect.poll(order).toEqual(descending)

        await sortBy('Name')
        await expect(header('Name')).toHaveAttribute('aria-sort', 'none')
        await expect(page).not.toHaveURL(/sort=|dir=/)

        for (const [name, key] of [
          ['Category', 'category'],
          ['Department', 'department'],
          ['Status', 'status'],
          ['Assigned to', 'assignedTo'],
          ['Location', 'location'],
          ['Purchased', 'purchaseDate'],
        ] as const) {
          await sortBy(name)
          await expect(page).toHaveURL(new RegExp(`sort=${key}(&|$)`))
          await expect(header(name)).toHaveAttribute('aria-sort', /^(a|de)scending$/)
          const direction = await header(name).getAttribute('aria-sort')
          await expect
            .poll(order, { message: `sorted by ${name}, ${direction}` })
            .toEqual(direction === 'ascending' ? ascending : descending)
        }
      },
    )
  })
})

test.describe('rows and selection', () => {
  test('a row opens the asset, and "Add asset" opens the form (LIST-16)', async ({
    page,
  }) => {
    const seeded = await db
      .collection('items')
      .where('assetId', '==', 'QA-2025-0010')
      .get()
    const target = seeded.docs[0]
    if (!target) throw new Error('QA-2025-0010 is not in the seeded data')

    await openList(page)
    await searchBox(page).fill('QA-2025-0010')
    await rowFor(page, 'QA-2025-0010')
      .getByRole('cell', { name: 'QA-2025-0010', exact: true })
      .click()
    await expect(page).toHaveURL(new RegExp(`/assets/${target.id}$`))
    await expect(
      page.getByRole('heading', { name: String(target.data().name), exact: true }),
    ).toBeVisible()
    await expect(page.getByText('QA-2025-0010', { exact: true })).toBeVisible()

    await page.goBack()
    await expect(page.getByRole('heading', { name: 'All assets' })).toBeVisible()
    await page.getByRole('link', { name: 'Add asset' }).click()
    await expect(page).toHaveURL(/\/assets\/new$/)
    await expect(page.getByRole('heading', { name: 'Add asset' })).toBeVisible()
    await expect(page.getByLabel('Asset ID', { exact: true })).toBeVisible()
  })

  test('selecting rows shows the selection bar; "Clear selection" empties it (LIST-19)', async ({
    page,
  }) => {
    await openList(page)
    await searchBox(page).fill('QA-2025-001')
    const chosen = ['QA-2025-0011', 'QA-2025-0012', 'QA-2025-0013']
    for (const assetId of chosen) await tick(page, assetId)

    const bar = selectionBar(page)
    await expect(bar).toContainText('3 assets selected')
    for (const action of ['Assign', 'Print labels', 'Export CSV', 'Clear selection']) {
      await expect(bar.getByRole('button', { name: action, exact: true })).toBeVisible()
    }

    await bar.getByRole('button', { name: 'Clear selection' }).click()
    await expect(bar).toHaveCount(0)
    await expect(assetsTable(page).getByRole('checkbox', { checked: true })).toHaveCount(
      0,
    )
    for (const assetId of chosen) {
      await expect(
        page.getByRole('checkbox', { name: `Select ${assetId}`, exact: true }),
      ).not.toBeChecked()
    }
  })

  test('"Select all rows" selects the rows shown (LIST-20)', async ({ page }) => {
    await openList(page)
    await searchBox(page).fill('Hilux 2.7')
    await expect(page.getByText(/^[1-9]\d* of [\d,]+ assets$/)).toBeVisible()
    const shown = (await rowTexts(page)).length
    expect(shown).toBeGreaterThan(1)

    const all = page.getByRole('checkbox', { name: 'Select all rows' })
    await all.check()
    await expect(selectionBar(page)).toContainText(`${shown} assets selected`)
    await expect(all).toHaveAttribute('aria-checked', 'true')

    await page.getByRole('checkbox', { name: 'Select 100002', exact: true }).uncheck()
    await expect(selectionBar(page)).toContainText(
      `${shown - 1} ${shown - 1 === 1 ? 'asset' : 'assets'} selected`,
    )
    // Some but not all: the header box is neither ticked nor empty.
    await expect(all).toHaveAttribute('aria-checked', 'mixed')
  })

  test('"Print labels" carries the selection to QR labels (LIST-28)', async ({
    page,
  }) => {
    await openList(page)
    await searchBox(page).fill('QA-2025-000')
    await tick(page, 'QA-2025-0001')
    await tick(page, 'QA-2025-0002')
    await selectionBar(page).getByRole('button', { name: 'Print labels' }).click()

    await expect(page.getByRole('heading', { name: 'QR labels' })).toBeVisible()
    await expect(page).toHaveURL(/\/labels\?ids=/)
    await expect(page.getByText('Showing the 2 assets you chose.')).toBeVisible()
    const labels = page.getByRole('table', { name: 'Assets to label' })
    await expect(labels.getByRole('row')).toHaveCount(3)
    for (const assetId of ['QA-2025-0001', 'QA-2025-0002']) {
      await expect(labels.getByRole('cell', { name: assetId, exact: true })).toBeVisible()
      await expect(
        labels.getByRole('checkbox', { name: `Print a label for ${assetId}` }),
      ).toBeChecked()
    }
  })

  test('"Export CSV" downloads the selected assets, with names not codes (LIST-29, LIST-30)', async ({
    page,
  }) => {
    await withAssets(
      {
        'qa-b-list-csv-1': asset('QA-B-CSV-1', {
          assignedTo: 'staff-ahmed',
          locationId: 'loc-main',
        }),
        'qa-b-list-csv-2': asset('QA-B-CSV-2'),
        'qa-b-list-csv-3': asset('QA-B-CSV-3'),
      },
      async () => {
        await openList(page)
        await searchBox(page).fill('QA-B-CSV-')
        for (const assetId of ['QA-B-CSV-1', 'QA-B-CSV-2', 'QA-B-CSV-3']) {
          await tick(page, assetId)
        }
        const downloading = page.waitForEvent('download')
        await selectionBar(page).getByRole('button', { name: 'Export CSV' }).click()
        const download = await downloading
        expect(download.suggestedFilename()).toMatch(/^assets_selection_\d+\.csv$/)

        const text = await readFile(await download.path(), 'utf8')
        // Excel needs the byte order mark to read the file as UTF-8.
        expect(text.charCodeAt(0)).toBe(0xfeff)
        const lines = text
          .slice(1)
          .split('\r\n')
          .filter((line) => line !== '')
        const header = (lines[0] ?? '').split(',')
        expect(header).toEqual([
          'Asset ID',
          'Name',
          'Category',
          'Department',
          'Status',
          'Quantity',
          'Description',
          'Location',
          'Assigned To',
          'Purchase Date',
          'Warranty Expiry',
          'Last Serviced',
          'Tags',
        ])
        const rows = lines.slice(1).map((line) => line.split(','))
        expect(rows.map((row) => row[0]).sort()).toEqual([
          'QA-B-CSV-1',
          'QA-B-CSV-2',
          'QA-B-CSV-3',
        ])
        for (const row of rows) expect(row).toHaveLength(13)

        // Names, where the document holds the ids "loc-main" and "staff-ahmed".
        const first = rows.find((row) => row[0] === 'QA-B-CSV-1') ?? []
        expect(first[header.indexOf('Location')]).toBe('Main yard')
        expect(first[header.indexOf('Assigned To')]).toBe('Ahmed Khan')
        expect(first[header.indexOf('Category')]).toBe('Equipment')
        expect(first[header.indexOf('Department')]).toBe('Workshop')
      },
    )
  })
})

test.describe('bulk assign', () => {
  const assignButton = (page: Page) =>
    selectionBar(page).getByRole('button', { name: 'Assign', exact: true })

  test('moves assets to a department and records it (LIST-23)', async ({ page }) => {
    const ids = ['qa-b-list-bulk-1', 'qa-b-list-bulk-2']
    await withAssets(
      {
        [ids[0]]: asset('QA-B-BULK-1', { assignedTo: 'staff-ahmed' }),
        [ids[1]]: asset('QA-B-BULK-2', { assignedTo: 'staff-ahmed' }),
      },
      async () => {
        await openList(page)
        await searchBox(page).fill('QA-B-BULK-')
        await tick(page, 'QA-B-BULK-1')
        await tick(page, 'QA-B-BULK-2')
        await assignButton(page).click()
        await expect(page.getByRole('dialog', { name: 'Assign 2 assets' })).toBeVisible()

        await choose(page, 'Department', 'Finance')
        await expect(
          page.getByRole('combobox', { name: 'Assigned to', exact: true }),
        ).toHaveText('No change')
        await page.getByRole('button', { name: 'Apply' }).click()
        await expect(page.getByText('Updated 2 assets.')).toBeVisible()
        await expect(selectionBar(page)).toHaveCount(0)

        for (const assetId of ['QA-B-BULK-1', 'QA-B-BULK-2']) {
          const row = rowFor(page, assetId)
          await expect(
            row.getByRole('cell', { name: 'Finance', exact: true }),
          ).toBeVisible()
          await expect(
            row.getByRole('cell', { name: 'Ahmed Khan', exact: true }),
          ).toBeVisible()
        }
        for (const id of ids) {
          await expect
            .poll(async () => (await stored(id)).departmentId as unknown)
            .toBe('dept-finance')
          expect((await stored(id)).assignedTo).toBe('staff-ahmed')
          // One row each, saying what changed and who did it.
          expect(await historyOf(id)).toMatchObject([
            {
              action: 'update',
              actorId: accounts.admin.uid,
              metadata: { fields: ['departmentId'] },
            },
          ])
          expect(await historyOf(id)).toHaveLength(1)
        }

        await rowFor(page, 'QA-B-BULK-1')
          .getByRole('cell', { name: 'QA-B-BULK-1', exact: true })
          .click()
        const history = page.getByRole('list', { name: 'History' })
        await expect(history.getByRole('listitem')).toHaveCount(1)
        await expect(history).toContainText('Item updated')
        await expect(history).toContainText('Updated: departmentId')
        await expect(history).toContainText('Aisha Admin')
      },
    )
  })

  test('can unassign (LIST-24)', async ({ page }) => {
    const ids = ['qa-b-list-unassign-1', 'qa-b-list-unassign-2']
    await withAssets(
      {
        [ids[0]]: asset('QA-B-UNASG-1', { assignedTo: 'staff-ahmed' }),
        [ids[1]]: asset('QA-B-UNASG-2', { assignedTo: 'staff-ahmed' }),
      },
      async () => {
        await signInAsAdmin(page, accounts.admin.email)
        const assigned = await statNumber(page, 'Assigned')

        await open(page, 'All assets')
        await searchBox(page).fill('QA-B-UNASG-')
        for (const assetId of ['QA-B-UNASG-1', 'QA-B-UNASG-2']) {
          await expect(
            rowFor(page, assetId).getByRole('cell', { name: 'Ahmed Khan', exact: true }),
          ).toBeVisible()
          await tick(page, assetId)
        }
        await assignButton(page).click()
        await choose(page, 'Assigned to', 'Nobody (unassign)')
        await page.getByRole('button', { name: 'Apply' }).click()
        await expect(page.getByText('Updated 2 assets.')).toBeVisible()

        // The list shows an empty assignee as a dash, and both now count as
        // unassigned for the filter.
        for (const assetId of ['QA-B-UNASG-1', 'QA-B-UNASG-2']) {
          await expect(
            rowFor(page, assetId).getByRole('cell', { name: 'Ahmed Khan' }),
          ).toHaveCount(0)
        }
        await choose(page, 'Filter by assignment', 'Unassigned')
        await expectListed(page, ['QA-B-UNASG-1', 'QA-B-UNASG-2'])
        for (const id of ids) {
          await expect.poll(async () => 'assignedTo' in (await stored(id))).toBe(false)
          expect(await historyOf(id)).toMatchObject([
            { action: 'update', metadata: { fields: ['assignedTo'] } },
          ])
        }

        await rowFor(page, 'QA-B-UNASG-1')
          .getByRole('cell', { name: 'QA-B-UNASG-1', exact: true })
          .click()
        await expect(
          page
            .getByRole('region', { name: 'Assignment and location' })
            .getByText('Unassigned', { exact: true }),
        ).toBeVisible()

        await open(page, 'Dashboard')
        await expect(statValue(page, 'Assigned')).toHaveText(String(assigned - 2))
      },
    )
  })

  test('unassigning also clears an assignee stored under the old field name (LIST-25)', async ({
    page,
  }) => {
    await withAssets(
      // No "assignedTo": the person is under the key older records used.
      { 'qa-b-list-oldkey': asset('QA-B-OLDKEY-1', { assignedStaff: 'staff-ahmed' }) },
      async () => {
        await openList(page)
        await searchBox(page).fill('QA-B-OLDKEY-1')
        const row = rowFor(page, 'QA-B-OLDKEY-1')
        await expect(
          row.getByRole('cell', { name: 'Ahmed Khan', exact: true }),
        ).toBeVisible()

        await tick(page, 'QA-B-OLDKEY-1')
        await assignButton(page).click()
        await choose(page, 'Assigned to', 'Nobody (unassign)')
        await page.getByRole('button', { name: 'Apply' }).click()
        await expect(page.getByText('Updated 1 asset.')).toBeVisible()
        await expect(row.getByRole('cell', { name: 'Ahmed Khan' })).toHaveCount(0)

        await expect
          .poll(async () => 'assignedStaff' in (await stored('qa-b-list-oldkey')))
          .toBe(false)
        expect('assignedTo' in (await stored('qa-b-list-oldkey'))).toBe(false)

        await row.getByRole('cell', { name: 'QA-B-OLDKEY-1', exact: true }).click()
        await expect(
          page
            .getByRole('region', { name: 'Assignment and location' })
            .getByText('Unassigned', { exact: true }),
        ).toBeVisible()
      },
    )
  })

  test('needs at least one choice, and offers only active departments and staff (LIST-26, LIST-27)', async ({
    page,
  }) => {
    await withAssets({ 'qa-b-list-nochoice': asset('QA-B-NOCHOICE-1') }, async () => {
      await openList(page)
      await searchBox(page).fill('QA-B-NOCHOICE-1')
      await tick(page, 'QA-B-NOCHOICE-1')
      await assignButton(page).click()
      await expect(page.getByRole('dialog', { name: 'Assign 1 asset' })).toBeVisible()

      // IT and Yusuf Noor are inactive.
      await page.getByRole('combobox', { name: 'Department', exact: true }).click()
      await expect(page.getByRole('option', { name: 'Fleet', exact: true })).toBeVisible()
      await expect(
        page.getByRole('option', { name: 'Workshop', exact: true }),
      ).toBeVisible()
      await expect(page.getByRole('option', { name: 'IT', exact: true })).toHaveCount(0)
      await page.getByRole('option', { name: 'No change', exact: true }).click()

      await page.getByRole('combobox', { name: 'Assigned to', exact: true }).click()
      await expect(
        page.getByRole('option', { name: 'Ahmed Khan', exact: true }),
      ).toBeVisible()
      await expect(
        page.getByRole('option', { name: 'Sara Ali', exact: true }),
      ).toBeVisible()
      await expect(
        page.getByRole('option', { name: 'Nobody (unassign)', exact: true }),
      ).toBeVisible()
      await expect(page.getByRole('option', { name: 'Yusuf Noor' })).toHaveCount(0)
      await page.getByRole('option', { name: 'No change', exact: true }).click()

      await page.getByRole('button', { name: 'Apply' }).click()
      await expect(page.getByRole('alert')).toContainText(
        'Choose a department, a person, or both.',
      )
      // Still open, and nothing was written.
      await expect(page.getByRole('dialog', { name: 'Assign 1 asset' })).toBeVisible()
      expect(await historyOf('qa-b-list-nochoice')).toHaveLength(0)
      expect(await stored('qa-b-list-nochoice')).toEqual(asset('QA-B-NOCHOICE-1'))
      await page.getByRole('button', { name: 'Cancel' }).click()
    })
  })
})
