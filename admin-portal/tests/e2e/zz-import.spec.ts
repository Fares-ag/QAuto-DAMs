// The Excel import: what is refused, what is skipped, and what is written
// (QA catalogue cases IMPORT-03 to IMPORT-22). Everything imported here has
// an asset ID or a name starting "QA-C" and is removed again, and the
// asset-ID counter is put back.
import { readFileSync } from 'node:fs'

import { expect, test, type Page } from '@playwright/test'

import { accounts, emulatorDb, signIn, signInAsAdmin, waitForDoc } from './helpers'
import { choose, open, workbook } from './support'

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
  for (const section of ['Import', 'All assets']) {
    await page.getByRole('link', { name: section, exact: true }).click()
    await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible({
      timeout: 60_000,
    })
  }
  await page.close()
})

const counter = db.doc('assetCounter/default')

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

type Rows = (string | number)[][]

/** Chooses a file on the Import page, as the file picker would. */
async function pickFile(page: Page, name: string, content: Rows | Buffer) {
  await page.getByLabel('Excel workbook').setInputFiles({
    name,
    mimeType: XLSX,
    buffer: Buffer.isBuffer(content) ? content : workbook(content),
  })
}

const summary = (page: Page) => page.getByRole('region', { name: 'Summary' })
const preview = (page: Page) => page.getByRole('table', { name: 'Rows to import' })
const result = (page: Page) => page.getByRole('region', { name: 'Import result' })
const firstStep = (page: Page) =>
  page.getByRole('heading', { name: 'Choose an Excel workbook (.xlsx)' })
const importButton = (page: Page, count: number) =>
  page.getByRole('button', {
    name: `Import ${count} ${count === 1 ? 'asset' : 'assets'}`,
    exact: true,
  })

/** The review step's two counts. */
async function expectCounts(page: Page, toImport: number, skipped: number) {
  await expect(page.getByTestId('import-count')).toHaveText(String(toImport))
  await expect(page.getByTestId('skipped-count')).toHaveText(String(skipped))
}

/** Confirms the import on the review step and waits for it to finish. */
async function runImport(page: Page, count: number) {
  await choose(page, 'Department', 'Fleet')
  await choose(page, 'Category', 'Vehicles')
  await importButton(page, count).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Import' }).click()
  await expect(result(page)).toContainText(
    `Imported ${count} ${count === 1 ? 'asset' : 'assets'}`,
  )
}

/** The names a select offers, read with its list open. */
async function optionsOf(page: Page, label: string) {
  await page.getByRole('combobox', { name: label, exact: true }).click()
  const names = await page.getByRole('option').allInnerTexts()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('option')).toHaveCount(0)
  return names.map((name) => name.trim())
}

/** Assets whose `field` starts with `prefix`. */
async function assetsStarting(field: 'assetId' | 'name', prefix: string) {
  const snapshot = await db
    .collection('items')
    .where(field, '>=', prefix)
    .where(field, '<', `${prefix}`)
    .get()
  return snapshot.docs
}

/** Removes those assets and their history rows. */
async function removeAssetsStarting(field: 'assetId' | 'name', prefix: string) {
  const assets = await assetsStarting(field, prefix)
  for (let start = 0; start < assets.length; start += 100) {
    const batch = db.batch()
    for (const asset of assets.slice(start, start + 100)) {
      const history = await db.collection('history').where('itemId', '==', asset.id).get()
      for (const row of history.docs) batch.delete(row.ref)
      batch.delete(asset.ref)
    }
    await batch.commit()
  }
}

/** Runs a test that imports, then puts the asset-ID counter back. */
async function keepingCounter(run: () => Promise<void>) {
  const snapshot = await counter.get()
  try {
    await run()
  } finally {
    if (snapshot.exists) await counter.set(snapshot.data() ?? {})
    else await counter.delete()
  }
}

async function openImport(page: Page) {
  await signInAsAdmin(page, accounts.admin.email)
  await open(page, 'Import')
  await expect(firstStep(page)).toBeVisible()
}

test.describe('import', () => {
  test('a department and a category must be chosen before importing (IMPORT-03)', async ({
    page,
  }) => {
    const hidden = db.doc('categories/qa-c-import-inactive')
    await hidden.set({ name: 'QA-C Retired kinds', isActive: false })
    try {
      await openImport(page)
      await pickFile(page, 'qa-c-mapping.xlsx', [
        ['Plate', 'Name'],
        ...[1, 2, 3, 4, 5].map((n) => [`QA-C-MAP-${n}`, `QA-C mapped van ${n}`]),
      ])
      await expectCounts(page, 5, 0)

      const hint = page.getByText('Choose a department and a category first.')
      await expect(importButton(page, 5)).toBeDisabled()
      await expect(hint).toBeVisible()

      // Only what is active is offered.
      const departments = await optionsOf(page, 'Department')
      expect(departments).toEqual(
        expect.arrayContaining(['Finance', 'Fleet', 'Workshop']),
      )
      expect(departments).not.toContain('IT')
      const categories = await optionsOf(page, 'Category')
      expect(categories).toEqual(
        expect.arrayContaining(['Electronics', 'Equipment', 'Vehicles']),
      )
      expect(categories).not.toContain('QA-C Retired kinds')
      // A new asset cannot start as retired or in maintenance.
      await expect(
        page.getByRole('combobox', { name: 'Status', exact: true }),
      ).toHaveText('Active')
      expect(await optionsOf(page, 'Status')).toEqual(['Pending', 'Active', 'Inactive'])

      await choose(page, 'Department', 'Fleet')
      await expect(importButton(page, 5)).toBeDisabled()
      await expect(hint).toBeVisible()
      await choose(page, 'Category', 'Vehicles')
      await expect(importButton(page, 5)).toBeEnabled()
      await expect(hint).toHaveCount(0)

      // Nothing is written by reviewing.
      expect(await assetsStarting('assetId', 'QA-C-MAP-')).toHaveLength(0)
    } finally {
      await hidden.delete()
    }
  })

  test('repeated and already-imported rows are skipped, and can be downloaded (IMPORT-07, IMPORT-08, IMPORT-09)', async ({
    page,
  }) => {
    // 100001 is one of the seeded Toyota Hilux.
    await waitForDoc('items', 'assetId', '100001')

    await openImport(page)
    await pickFile(page, 'qa-c-skips.xlsx', [
      ['Plate', 'Name', 'Model'],
      ['QA-C-SKIP-1', 'QA-C first van', 'Hiace'],
      ['qa-c-skip-1', 'QA-C the same van again', 'Hiace'],
      [100001, 'QA-C already here', 'Hilux'],
      ['QA-C-SKIP-2', 'QA-C second van', 'Hiace'],
    ])

    await expectCounts(page, 2, 2)
    await expect(
      page.getByRole('heading', { name: '2 rows will be skipped' }),
    ).toBeVisible()
    const skipped = page.getByRole('region', { name: '2 rows will be skipped' })
    await expect(
      skipped.getByText('Row 3: asset ID "qa-c-skip-1" repeats an earlier row'),
    ).toBeVisible()
    await expect(
      skipped.getByText('Row 4: asset ID "100001" is already in the inventory'),
    ).toBeVisible()

    // "To import" is the rest, and only the rest is listed.
    await expect(preview(page)).toHaveAttribute('aria-rowcount', '3')
    await expect(preview(page).getByRole('cell', { name: 'QA-C-SKIP-1' })).toBeVisible()
    await expect(preview(page).getByRole('cell', { name: 'QA-C-SKIP-2' })).toBeVisible()
    await expect(preview(page).getByText('QA-C already here')).toHaveCount(0)
    await expect(importButton(page, 2)).toBeVisible()

    const download = page.waitForEvent('download')
    await skipped.getByRole('button', { name: 'Download the list' }).click()
    const file = await download
    expect(file.suggestedFilename()).toBe('import_skipped_rows.csv')
    const text = readFileSync(await file.path(), 'utf8')
    // A byte-order mark, so Excel reads it as UTF-8, then one line per row.
    expect(text.charCodeAt(0)).toBe(0xfeff)
    expect(text.slice(1).split('\r\n')).toEqual([
      'Sheet row,Asset ID,Name,Reason',
      '3,qa-c-skip-1,,"Row 3: asset ID ""qa-c-skip-1"" repeats an earlier row"',
      '4,100001,QA-C already here,"Row 4: asset ID ""100001"" is already in the inventory"',
      '',
    ])

    expect(await assetsStarting('assetId', 'QA-C-SKIP-')).toHaveLength(0)
  })

  test('a workbook with the wrong headers is refused (IMPORT-10)', async ({ page }) => {
    await openImport(page)
    await pickFile(page, 'qa-c-headers.xlsx', [
      ['Foo', 'Bar', 'Baz'],
      ['QA-C-HEAD-1', 'QA-C van', 'Hiace'],
    ])

    // The headers it found are quoted in lower case, as they are compared.
    await expect(page.getByRole('alert')).toHaveText(
      'Unrecognised header row. The first row must contain at least one of these column headers: Plate, Name, Model. Found: foo, bar, baz.',
    )
    await expect(firstStep(page)).toBeVisible()
    await expect(summary(page)).toHaveCount(0)

    // A good file afterwards clears the message.
    await pickFile(page, 'qa-c-headers-fixed.xlsx', [
      ['Plate', 'Name'],
      ['QA-C-HEAD-1', 'QA-C van'],
    ])
    await expectCounts(page, 1, 0)
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('a file that is not a readable workbook is refused (IMPORT-12)', async ({
    page,
  }) => {
    const refusal =
      'Could not read this file. It must be an Excel workbook (.xlsx) that is not password-protected.'

    await openImport(page)
    // A text file renamed to .xlsx.
    await pickFile(
      page,
      'data.xlsx',
      Buffer.from('Plate,Name\r\nQA-C-TEXT-1,Not a workbook\r\n'),
    )
    await expect(page.getByRole('alert')).toHaveText(refusal)
    await expect(firstStep(page)).toBeVisible()

    // A password-protected workbook is not a zip archive but an encrypted
    // container, which starts with these bytes.
    const encrypted = Buffer.concat([
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
      Buffer.alloc(2048, 7),
    ])
    await pickFile(page, 'qa-c-protected.xlsx', encrypted)
    await expect(page.getByRole('alert')).toHaveText(refusal)
    await expect(firstStep(page)).toBeVisible()
    await expect(summary(page)).toHaveCount(0)
  })

  test('leaving the page during an import is blocked, and every row is written (IMPORT-18)', async ({
    page,
  }) => {
    const total = 205
    const rows: Rows = [['Plate', 'Name']]
    for (let n = 1; n <= total; n++) {
      rows.push([`QA-C-BULK-${String(n).padStart(3, '0')}`, `QA-C bulk van ${n}`])
    }

    await keepingCounter(async () => {
      // A slow connection: the writes are held back until released.
      let release: () => void = () => undefined
      const held = new Promise<void>((resolve) => (release = resolve))
      try {
        await openImport(page)
        await pickFile(page, 'qa-c-bulk.xlsx', rows)
        await expectCounts(page, total, 0)
        await choose(page, 'Department', 'Fleet')
        await choose(page, 'Category', 'Vehicles')

        await page.route(
          '**/google.firestore.v1.Firestore/Write/channel**',
          async (route) => {
            await held
            await route.continue()
          },
        )
        await importButton(page, total).click()
        await page
          .getByRole('alertdialog')
          .getByRole('button', { name: 'Import' })
          .click()
        const progress = page.getByRole('heading', { name: /^Importing… \d+ of 205$/ })
        await expect(progress).toBeVisible()

        // Leaving is refused, with the reason, and the import carries on.
        await page.getByRole('link', { name: 'Dashboard', exact: true }).click()
        await expect(
          page.getByText(
            'The import is still running. Stay on this page until it finishes.',
          ),
        ).toBeVisible()
        await expect(page).toHaveURL(/\/import$/)
        await expect(progress).toBeVisible()
        await expect(page.getByRole('heading', { name: 'Dashboard' })).toHaveCount(0)

        release()
        await expect(result(page)).toContainText(
          `Imported ${total} assets from qa-c-bulk.xlsx`,
        )

        // Every row is there, each with its "created" history row.
        await expect
          .poll(async () => (await assetsStarting('assetId', 'QA-C-BULK-')).length)
          .toBe(total)
        const created = await db
          .collection('history')
          .where('metadata.assetId', '>=', 'QA-C-BULK-')
          .where('metadata.assetId', '<', 'QA-C-BULK-')
          .get()
        expect(created.size).toBe(total)
        expect(created.docs.every((row) => row.data().action === 'create')).toBe(true)

        // Once it has finished, leaving is allowed again.
        await page.getByRole('link', { name: 'Dashboard', exact: true }).click()
        await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
      } finally {
        release()
        await removeAssetsStarting('assetId', 'QA-C-BULK-')
      }
    })
  })
})

test.describe('import: the finer points', () => {
  test('a workbook with headers but no rows says there is nothing to import (IMPORT-11)', async ({
    page,
  }) => {
    await openImport(page)

    await pickFile(page, 'qa-c-headers-only.xlsx', [['Plate', 'Name', 'Model']])
    await expect(page.getByRole('alert')).toHaveText(
      'qa-c-headers-only.xlsx has a header row but no data rows. Add the vehicles under the headers, save the workbook, and choose it again.',
    )
    await expect(firstStep(page)).toBeVisible()

    // Rows that hold nothing but spaces are no better.
    await pickFile(page, 'qa-c-blank-rows.xlsx', [
      ['Plate', 'Name', 'Model'],
      [' ', '  ', ' '],
      ['  ', ' ', ' '],
    ])
    await expect(page.getByRole('alert')).toHaveText(
      'qa-c-blank-rows.xlsx has a header row but no data rows. Add the vehicles under the headers, save the workbook, and choose it again.',
    )
    await expect(firstStep(page)).toBeVisible()
    await expect(page.getByText(/already in the inventory/)).toHaveCount(0)
    await expect(summary(page)).toHaveCount(0)
  })

  test('an empty workbook is refused (IMPORT-13)', async ({ page }) => {
    await openImport(page)
    await pickFile(page, 'qa-c-empty.xlsx', [])
    await expect(page.getByRole('alert')).toHaveText(
      'The workbook has no sheet with data.',
    )
    await expect(firstStep(page)).toBeVisible()
    await expect(summary(page)).toHaveCount(0)
  })

  test('rows without a plate get an ID that does not clash with earlier imports (IMPORT-14)', async ({
    page,
  }) => {
    const idsShown = async () =>
      (await preview(page).getByRole('row').allInnerTexts())
        .map((row) => /VEH-\d+/.exec(row)?.[0] ?? '')
        .filter((id) => id !== '')

    await keepingCounter(async () => {
      try {
        await openImport(page)
        await pickFile(page, 'qa-c-no-plates-1.xlsx', [
          ['Name', 'Model'],
          ['QA-C nameless lorry A', 'Canter'],
          ['QA-C nameless lorry B', 'Canter'],
        ])
        await expectCounts(page, 2, 0)
        const first = await idsShown()
        expect(new Set(first).size).toBe(2)
        await runImport(page, 2)

        await page.getByRole('button', { name: 'Import another file' }).click()
        await expect(firstStep(page)).toBeVisible()
        await pickFile(page, 'qa-c-no-plates-2.xlsx', [
          ['Name', 'Model'],
          ['QA-C nameless lorry C', 'Canter'],
          ['QA-C nameless lorry D', 'Canter'],
        ])
        // Imported, not skipped as "already in the inventory".
        await expectCounts(page, 2, 0)
        await expect(page.getByText(/already in the inventory/)).toHaveCount(0)
        const second = await idsShown()
        expect(new Set([...first, ...second]).size).toBe(4)
        await runImport(page, 2)

        await expect
          .poll(async () => (await assetsStarting('name', 'QA-C nameless lorry')).length)
          .toBe(4)
        const made = await assetsStarting('name', 'QA-C nameless lorry')
        expect(made.map((asset) => String(asset.data().assetId)).sort()).toEqual(
          [...first, ...second].sort(),
        )
      } finally {
        await removeAssetsStarting('name', 'QA-C nameless lorry')
      }
    })
  })

  test('values are read as numbers; text values are left out (IMPORT-15)', async ({
    page,
  }) => {
    await keepingCounter(async () => {
      try {
        await openImport(page)
        await pickFile(page, 'qa-c-values.xlsx', [
          ['Plate', 'Name', 'Value'],
          ['QA-C-VAL-1', 'QA-C valued van 1', 45000],
          ['QA-C-VAL-2', 'QA-C valued van 2', '45,000'],
          ['QA-C-VAL-3', 'QA-C valued van 3', 'QAR 1,000'],
        ])
        await expectCounts(page, 3, 0)
        const valueOf = (plate: string) =>
          preview(page)
            .getByRole('row')
            .filter({ hasText: plate })
            .getByRole('cell')
            .last()
        await expect(valueOf('QA-C-VAL-1')).toHaveText('QAR 45,000')
        await expect(valueOf('QA-C-VAL-2')).toHaveText('QAR 45,000')
        await expect(valueOf('QA-C-VAL-3')).toHaveText('—')

        // The third row is still imported, just without a current value.
        await runImport(page, 3)
        for (const plate of ['QA-C-VAL-1', 'QA-C-VAL-2']) {
          expect((await waitForDoc('items', 'assetId', plate)).data).toMatchObject({
            customFields: { currentValue: 45000 },
          })
        }
        const third = await waitForDoc('items', 'assetId', 'QA-C-VAL-3')
        expect(third.data.name).toBe('QA-C valued van 3')
        expect(third.data.customFields).toBeUndefined()
        expect(third.data.purchasePrice).toBeUndefined()
      } finally {
        await removeAssetsStarting('assetId', 'QA-C-VAL-')
      }
    })
  })

  test('blank rows are ignored and counted (IMPORT-16)', async ({ page }) => {
    await openImport(page)
    await pickFile(page, 'qa-c-gaps.xlsx', [
      ['Plate', 'Name'],
      ['QA-C-GAP-1', 'QA-C van before the gap'],
      [],
      [' ', '  '],
      ['QA-C-GAP-2', 'QA-C van after the gap'],
    ])

    await expectCounts(page, 2, 0)
    await expect(summary(page).getByText('2 blank rows ignored')).toBeVisible()
    await expect(page.getByText(/will be skipped/)).toHaveCount(0)
    await expect(preview(page)).toHaveAttribute('aria-rowcount', '3')
    // The row numbers are still the sheet's own.
    await expect(
      preview(page)
        .getByRole('row')
        .filter({ hasText: 'QA-C-GAP-2' })
        .getByRole('cell')
        .first(),
    ).toHaveText('5')
  })

  test('"Choose a different file" starts over with another file (IMPORT-17)', async ({
    page,
  }) => {
    await openImport(page)
    await pickFile(page, 'qa-c-first-choice.xlsx', [
      ['Plate', 'Name'],
      ['QA-C-PICK-1', 'QA-C first choice'],
    ])
    await expect(summary(page)).toContainText('qa-c-first-choice.xlsx')

    // The button goes straight to the file picker; the first file is
    // dropped when another is chosen.
    const chooser = page.waitForEvent('filechooser')
    await page.getByRole('button', { name: 'Choose a different file' }).click()
    await (
      await chooser
    ).setFiles({
      name: 'qa-c-second-choice.xlsx',
      mimeType: XLSX,
      buffer: workbook([
        ['Plate', 'Name'],
        ['QA-C-PICK-2', 'QA-C second choice'],
        ['QA-C-PICK-3', 'QA-C third choice'],
      ]),
    })
    await expect(summary(page)).toContainText('qa-c-second-choice.xlsx')
    await expectCounts(page, 2, 0)
    await expect(preview(page).getByText('QA-C first choice')).toHaveCount(0)
    await expect(preview(page).getByText('QA-C second choice')).toBeVisible()

    // Nothing was imported along the way.
    expect(await assetsStarting('assetId', 'QA-C-PICK-')).toHaveLength(0)
  })

  test('after an import: another file can follow, and the next suggested ID is free (IMPORT-22)', async ({
    page,
  }) => {
    const suggestion = page.getByRole('button', { name: /^Use the next ID: / })
    const suggestedId = async () =>
      (await suggestion.innerText()).replace('Use the next ID:', '').trim()
    const openAddAsset = async () => {
      await open(page, 'All assets')
      await page.getByRole('link', { name: 'Add asset' }).click()
      await expect(suggestion).toBeVisible()
    }
    let taken = ''

    await keepingCounter(async () => {
      try {
        await signInAsAdmin(page, accounts.admin.email)
        // Import the very ID the form would suggest next.
        await openAddAsset()
        taken = await suggestedId()
        expect(
          (await db.collection('items').where('assetId', '==', taken).get()).size,
        ).toBe(0)

        await open(page, 'Import')
        await pickFile(page, 'qa-c-next-id.xlsx', [
          ['Plate', 'Name'],
          [taken, 'QA-C took the next ID'],
        ])
        await expectCounts(page, 1, 0)
        await runImport(page, 1)
        expect((await waitForDoc('items', 'assetId', taken)).data.name).toBe(
          'QA-C took the next ID',
        )

        await page.getByRole('button', { name: 'Import another file' }).click()
        await expect(firstStep(page)).toBeVisible()
        await expect(result(page)).toHaveCount(0)

        await openAddAsset()
        await expect(suggestion).not.toHaveText(`Use the next ID: ${taken}`)
        const next = await suggestedId()
        expect(next).not.toBe(taken)
        expect(
          (await db.collection('items').where('assetId', '==', next).get()).size,
        ).toBe(0)
      } finally {
        const made = await db
          .collection('items')
          .where('name', '==', 'QA-C took the next ID')
          .get()
        for (const asset of made.docs) {
          const rows = await db
            .collection('history')
            .where('itemId', '==', asset.id)
            .get()
          await Promise.all([
            ...rows.docs.map((row) => row.ref.delete()),
            asset.ref.delete(),
          ])
        }
      }
    })
  })
})
