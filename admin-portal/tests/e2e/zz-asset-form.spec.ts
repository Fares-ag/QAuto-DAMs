// Adding and editing an asset. Cases FORM-xx of the QA catalogue
// (docs/qa/cases.json). Assets a test adds or edits are its own (ids
// "qa-b-form-…", asset IDs "QA-B-…") and are removed afterwards; seeded
// assets are only read.
import { expect, test, type Page } from '@playwright/test'

import { accounts, emulatorDb, signIn, waitForDoc } from './helpers'
import { choose, historyOf, removeAsset, secondBrowser } from './support'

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

async function withAssetId(assetId: string) {
  return (await db.collection('items').where('assetId', '==', assetId).get()).docs
}

/** Removes whatever a test added under this asset ID. */
async function removeAdded(assetId: string) {
  await Promise.all((await withAssetId(assetId)).map((row) => removeAsset(row.id)))
}

/** The name of a seeded asset, read rather than assumed. */
async function nameOf(assetId: string) {
  const rows = await withAssetId(assetId)
  if (rows.length !== 1) throw new Error(`expected one asset ${assetId}`)
  return String(rows[0]?.data().name)
}

/** Opens an address; signing in leads straight to it. */
async function openAt(page: Page, address: string, email = accounts.admin.email) {
  await page.goto(address)
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await signIn(page, email)
  await expect(page).toHaveURL(new RegExp(`${address}$`))
}

const openNew = (page: Page) => openAt(page, '/assets/new')

async function openEdit(page: Page, id: string) {
  await openAt(page, `/assets/${id}/edit`)
  await expect(saveButton(page)).toBeVisible()
}

const addButton = (page: Page) => page.getByRole('button', { name: 'Add asset' })
const saveButton = (page: Page) => page.getByRole('button', { name: 'Save changes' })
const cancelButton = (page: Page) => page.getByRole('button', { name: 'Cancel' })

/** A form label, with or without its "(optional)" mark. */
function named(label: string) {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`^${escaped}\\s*(\\(optional\\))?$`)
}

const input = (page: Page, label: string) => page.getByLabel(named(label))
const select = (page: Page, label: string) =>
  page.getByRole('combobox', { name: named(label) })

async function pick(page: Page, label: string, option: string) {
  await select(page, label).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

/** What a select offers, top to bottom. Leaves it open. */
async function offered(page: Page, label: string) {
  await select(page, label).click()
  await expect(page.getByRole('listbox')).toBeVisible()
  return page.getByRole('option').allInnerTexts()
}

async function fillRequired(page: Page, assetId: string, name: string) {
  await page.getByLabel('Asset ID', { exact: true }).fill(assetId)
  await page.getByLabel('Name', { exact: true }).fill(name)
  await choose(page, 'Category', 'Equipment')
  await choose(page, 'Department', 'Workshop')
}

const SECTIONS = [
  'Basics',
  'Assignment and location',
  'Purchase and finance',
  'Warranty and condition',
  'Technical',
  'Vehicle',
  'Maintenance',
]

/** The label and value of every field the asset page shows. */
async function details(page: Page) {
  const shown: Record<string, string> = {}
  for (const section of SECTIONS) {
    const region = page.getByRole('region', { name: section, exact: true })
    const [labels, values] = await Promise.all([
      region.getByRole('term').allInnerTexts(),
      region.getByRole('definition').allInnerTexts(),
    ])
    labels.forEach((label, index) => (shown[label] = values[index] ?? ''))
  }
  return shown
}

const historyList = (page: Page) => page.getByRole('list', { name: 'History' })

/** Draws a stroke in a signature box. */
async function sign(page: Page, label: string) {
  const canvas = page.getByLabel(`${label}: draw here`)
  await canvas.hover({ position: { x: 30, y: 40 } })
  const box = await canvas.boundingBox()
  if (!box) throw new Error('no signature box')
  await page.mouse.down()
  await page.mouse.move(box.x + 120, box.y + 90, { steps: 6 })
  await page.mouse.move(box.x + 200, box.y + 50, { steps: 6 })
  await page.mouse.up()
}

const localDay = (value: unknown) => {
  const date = (value as { toDate: () => Date }).toDate()
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

test.describe('adding an asset', () => {
  test('each required field is asked for (FORM-04)', async ({ page }) => {
    try {
      await openNew(page)
      const problem = page.getByRole('alert')

      await addButton(page).click()
      await expect(problem).toHaveText('Asset ID is required.')
      await page.getByLabel('Asset ID', { exact: true }).fill('QA-B-REQ-1')

      await addButton(page).click()
      await expect(problem).toHaveText('Name is required.')
      await page.getByLabel('Name', { exact: true }).fill('QA-B required fields')

      await addButton(page).click()
      await expect(problem).toHaveText('Category is required.')
      await choose(page, 'Category', 'Equipment')

      await addButton(page).click()
      await expect(problem).toHaveText('Department is required.')
      // Four attempts, and still nothing saved.
      expect(await withAssetId('QA-B-REQ-1')).toHaveLength(0)
      await choose(page, 'Department', 'Workshop')

      await addButton(page).click()
      await expect(
        page.getByRole('heading', { name: 'QA-B required fields' }),
      ).toBeVisible()
      const created = await waitForDoc('items', 'assetId', 'QA-B-REQ-1')
      expect(created.data).toMatchObject({
        name: 'QA-B required fields',
        categoryId: 'cat-equipment',
        departmentId: 'dept-workshop',
        status: 'pending',
      })
      expect(await historyOf(created.id, 'create')).toHaveLength(1)
    } finally {
      await removeAdded('QA-B-REQ-1')
    }
  })

  test('number fields refuse text and negative numbers (FORM-05)', async ({ page }) => {
    try {
      await openNew(page)
      await fillRequired(page, 'QA-B-PRICE-1', 'QA-B priced welder')
      const price = input(page, 'Purchase price (QAR)')
      const problem = page.getByRole('alert')

      await price.fill('abc')
      await addButton(page).click()
      await expect(problem).toHaveText('Purchase price (QAR) must be a number.')

      await price.fill('-5')
      await addButton(page).click()
      await expect(problem).toHaveText('Purchase price (QAR) cannot be negative.')
      expect(await withAssetId('QA-B-PRICE-1')).toHaveLength(0)

      // A thousands separator is accepted.
      await price.fill('1,250.50')
      await addButton(page).click()
      await expect(
        page.getByRole('heading', { name: 'QA-B priced welder' }),
      ).toBeVisible()
      const created = await waitForDoc('items', 'assetId', 'QA-B-PRICE-1')
      expect(created.data.purchasePrice).toBe(1250.5)
      await expect
        .poll(async () => (await details(page))['Purchase price (QAR)'])
        .toBe('1,250.5')
    } finally {
      await removeAdded('QA-B-PRICE-1')
    }
  })

  test('an asset ID that differs only in capitals is refused (FORM-06)', async ({
    page,
  }) => {
    const holder = await nameOf('QA-2025-0001')
    await openNew(page)
    await fillRequired(page, 'qa-2025-0001', 'QA-B copy of the first asset')
    await addButton(page).click()

    await expect(page.getByRole('alert')).toHaveText(
      `Asset ID “QA-2025-0001” is already used by ${holder}.`,
    )
    const field = page.getByLabel('Asset ID', { exact: true })
    await expect(field).toBeFocused()
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(page).toHaveURL(/\/assets\/new$/)
    expect(await withAssetId('qa-2025-0001')).toHaveLength(0)
    expect(await withAssetId('QA-2025-0001')).toHaveLength(1)
    await cancelButton(page).click()
  })

  test('an ID taken by someone else in the meantime is refused on save (FORM-07)', async ({
    page,
    browser,
    baseURL,
  }) => {
    const theirs = await secondBrowser(browser, baseURL)
    try {
      // Both forms are open and filled in before either is saved.
      await openNew(page)
      await openAt(theirs.page, '/assets/new', accounts.secondAdmin.email)
      await fillRequired(page, 'QA-B-RACE-1', 'QA-B race first')
      await fillRequired(theirs.page, 'QA-B-RACE-1', 'QA-B race second')

      await addButton(page).click()
      await expect(page.getByRole('heading', { name: 'QA-B race first' })).toBeVisible()
      await waitForDoc('items', 'assetId', 'QA-B-RACE-1')

      await addButton(theirs.page).click()
      await expect(theirs.page.getByRole('alert')).toHaveText(
        /^Asset ID “QA-B-RACE-1” is already (in use|used by QA-B race first)\.$/,
      )
      await expect(theirs.page).toHaveURL(/\/assets\/new$/)

      const saved = await withAssetId('QA-B-RACE-1')
      expect(saved.map((row) => String(row.data().name))).toEqual(['QA-B race first'])
    } finally {
      await theirs.context.close()
      await removeAdded('QA-B-RACE-1')
    }
  })

  test('the suggested ID moves on after each new asset (FORM-08)', async ({ page }) => {
    const counter = db.doc('assetCounter/default')
    const before = (await counter.get()).data() ?? {}
    let used = ''
    try {
      await openNew(page)
      const suggest = page.getByRole('button', { name: /^Use the next ID: / })
      used = (await suggest.innerText()).replace('Use the next ID:', '').trim()
      const next = used.replace(/\d+$/, (digits) =>
        String(Number(digits) + 1).padStart(digits.length, '0'),
      )
      expect(next).not.toBe(used)

      await suggest.click()
      await expect(page.getByLabel('Asset ID', { exact: true })).toHaveValue(used)
      await page.getByLabel('Name', { exact: true }).fill('QA-B numbered by the portal')
      await choose(page, 'Category', 'Equipment')
      await choose(page, 'Department', 'Workshop')
      await addButton(page).click()
      await expect(
        page.getByRole('heading', { name: 'QA-B numbered by the portal' }),
      ).toBeVisible()
      await waitForDoc('items', 'assetId', used)
      // The saved counter follows, so the Operator app suggests the same next ID.
      await expect
        .poll(async () => (await counter.get()).data()?.currentValue as unknown)
        .toBe(Number(/\d+$/.exec(used)?.[0]))

      await page.getByRole('main').getByRole('link', { name: 'All assets' }).click()
      await page.getByRole('link', { name: 'Add asset' }).click()
      await expect(suggest).toHaveText(`Use the next ID: ${next}`)
    } finally {
      if (used !== '') await removeAdded(used)
      await counter.set(before)
    }
  })

  test('every optional field is saved and shown (FORM-09)', async ({ page }) => {
    // label, what is typed
    const texts: [string, string][] = [
      ['Description', 'Every field filled in by the browser test'],
      ['Item type', 'Vehicle'],
      ['Asset type', 'Fixed'],
      ['Company', 'Q-Auto Trading'],
      ['Sub-department', 'Body shop'],
      ['Owner', 'Workshop manager'],
      ['Supplier', 'Gulf Motors WLL'],
      ['SAP asset number', 'SAP-778201'],
      ['Asset class', 'Commercial Vehicle - Asset'],
      ['Company code (CoCd)', '8000'],
      ['SAP class', '2350'],
      ['APC account', '110190'],
      ['SAP finance code', 'FIN-0042'],
      ['Plant', 'P100'],
      ['Warranty provider', 'Gulf Motors Service'],
      ['Warranty terms', '3 years or 100,000 km'],
      ['Condition', 'Good'],
      ['Condition notes', 'Small dent on the left door'],
      ['Serial number', 'SN-QAB-9001'],
      ['Model code', 'HX-27'],
      ['Model', 'Hilux 2.7 DC'],
      ['Model year', '2024'],
      ['Variant', '4x4'],
      ['Licence plate', 'QAB 4521'],
      ['Vehicle ID (VIN)', 'JTFDX626X00012345'],
      ['Maintenance notes', 'Oil and filters every 10,000 km'],
    ]
    // label, what is typed, how the asset page shows it
    const numbers: [string, string, string][] = [
      ['Quantity', '3', '3'],
      ['Purchase price (QAR)', '125000', '125,000'],
      ['Current value (QAR)', '98000.75', '98,000.75'],
      ['Shelf life (years)', '8', '8'],
      ['Mileage (km)', '45200', '45,200'],
    ]
    const dates: [string, string, string][] = [
      ['Purchase date', '2024-03-05', 'Mar 05, 2024'],
      ['Warranty expires', '2027-03-04', 'Mar 04, 2027'],
      ['Registration date', '2024-04-01', 'Apr 01, 2024'],
      ['Last serviced', '2025-11-20', 'Nov 20, 2025'],
      ['Next maintenance due', '2026-05-20', 'May 20, 2026'],
    ]
    const choices: [string, string][] = [
      ['Category', 'Vehicles'],
      ['Department', 'Fleet'],
      ['Status', 'Active'],
      ['Assigned to', 'Sara Ali'],
      ['Location', 'Warehouse B'],
    ]
    const writtenOff = () => page.getByRole('switch', { name: /^Written off/ })

    try {
      await openNew(page)
      await page.getByLabel('Asset ID', { exact: true }).fill('QA-B-FULL-1')
      await page.getByLabel('Name', { exact: true }).fill('QA-B fully described pickup')
      for (const [label, option] of choices) await pick(page, label, option)
      for (const [label, value] of [...texts, ...numbers, ...dates]) {
        await input(page, label).fill(value)
      }
      await writtenOff().check()
      await addButton(page).click()

      // The asset page shows every value, and no field is left empty.
      await expect(
        page.getByRole('heading', { name: 'QA-B fully described pickup' }),
      ).toBeVisible()
      await expect(page.getByText('QA-B-FULL-1', { exact: true })).toBeVisible()
      await expect
        .poll(() => details(page))
        .toEqual({
          ...Object.fromEntries(choices),
          ...Object.fromEntries(texts),
          ...Object.fromEntries(numbers.map(([label, , display]) => [label, display])),
          ...Object.fromEntries(dates.map(([label, , display]) => [label, display])),
          'Written off': 'Yes',
        })

      // Stored under the keys the Flutter apps read.
      const created = await waitForDoc('items', 'assetId', 'QA-B-FULL-1')
      expect(created.data).toMatchObject({
        name: 'QA-B fully described pickup',
        categoryId: 'cat-vehicles',
        departmentId: 'dept-fleet',
        status: 'active',
        assignedTo: 'staff-sara',
        locationId: 'loc-b',
        description: 'Every field filled in by the browser test',
        quantity: 3,
        itemType: 'Vehicle',
        assetType: 'Fixed',
        company: 'Q-Auto Trading',
        subDepartment: 'Body shop',
        owner: 'Workshop manager',
        purchasePrice: 125000,
        supplier: 'Gulf Motors WLL',
        vendor: 'Gulf Motors WLL',
        assetNumber: 'SAP-778201',
        assetClassDesc: 'Commercial Vehicle - Asset',
        coCd: '8000',
        sapClass: '2350',
        apcAcct: '110190',
        plnt: 'P100',
        warranty: '3 years or 100,000 km',
        shelfLifeYears: 8,
        isWrittenOff: true,
        serialNumber: 'SN-QAB-9001',
        modelCode: 'HX-27',
        modelDesc: 'Hilux 2.7 DC',
        modelYear: '2024',
        variants: '4x4',
        licPlate: 'QAB 4521',
        vehicleIdNumber: 'JTFDX626X00012345',
        mileage: 45200,
        customFields: {
          currentValue: 98000.75,
          sapFinanceCode: 'FIN-0042',
          warrantyProvider: 'Gulf Motors Service',
          condition: 'Good',
          conditionNotes: 'Small dent on the left door',
          maintenanceNotes: 'Oil and filters every 10,000 km',
        },
      })
      expect(localDay(created.data.purchaseDate)).toBe('2024-03-05')
      expect(localDay(created.data.warrantyExpiry)).toBe('2027-03-04')
      expect(localDay(created.data.registrationDate)).toBe('2024-04-01')
      expect(localDay(created.data.lastServicedAt)).toBe('2025-11-20')

      // The edit form shows it all again, exactly as entered.
      await page.getByRole('link', { name: 'Edit' }).click()
      await expect(saveButton(page)).toBeVisible()
      await expect(page.getByLabel('Asset ID', { exact: true })).toHaveValue(
        'QA-B-FULL-1',
      )
      await expect(page.getByLabel('Name', { exact: true })).toHaveValue(
        'QA-B fully described pickup',
      )
      for (const [label, option] of choices) {
        await expect(select(page, label)).toHaveText(option)
      }
      for (const [label, value] of [...texts, ...numbers, ...dates]) {
        await expect(input(page, label)).toHaveValue(value)
      }
      await expect(writtenOff()).toBeChecked()
      await cancelButton(page).click()
      await expect(
        page.getByRole('heading', { name: 'QA-B fully described pickup' }),
      ).toBeVisible()
    } finally {
      await removeAdded('QA-B-FULL-1')
    }
  })

  test('a new asset starts as Pending, Active or Inactive; a standard class fills the finance codes (FORM-03, FORM-10)', async ({
    page,
  }) => {
    await openNew(page)
    await expect(select(page, 'Status')).toHaveText('Pending')
    expect(await offered(page, 'Status')).toEqual(['Pending', 'Active', 'Inactive'])
    await page.getByRole('option', { name: 'Pending', exact: true }).click()

    await pick(page, 'Standard asset class', 'IT Hardware')
    await expect(input(page, 'Asset class')).toHaveValue('IT Hardware')
    await expect(input(page, 'Company code (CoCd)')).toHaveValue('8000')
    await expect(input(page, 'SAP class')).toHaveValue('3400')
    await expect(input(page, 'APC account')).toHaveValue('110250')

    // The filled-in codes can still be changed by hand…
    await input(page, 'SAP class').fill('3499')
    await input(page, 'APC account').fill('119999')
    await expect(input(page, 'SAP class')).toHaveValue('3499')
    await expect(input(page, 'APC account')).toHaveValue('119999')
    await expect(input(page, 'Asset class')).toHaveValue('IT Hardware')

    // …and another class fills them again.
    await pick(page, 'Standard asset class', 'Vehicle for Leasing')
    await expect(input(page, 'Asset class')).toHaveValue('Vehicle for Leasing')
    await expect(input(page, 'Company code (CoCd)')).toHaveValue('8100')
    await expect(input(page, 'SAP class')).toHaveValue('2300')
    await expect(input(page, 'APC account')).toHaveValue('110140')
    await cancelButton(page).click()
  })

  test('"Cancel" leaves without saving (FORM-11)', async ({ page }) => {
    await openAt(page, '/assets')
    await page.getByRole('link', { name: 'Add asset' }).click()
    await expect(page.getByRole('heading', { name: 'Add asset' })).toBeVisible()
    await page.getByLabel('Name', { exact: true }).fill('QA-B never saved')
    await cancelButton(page).click()

    // Straight back to the list, without the "Leave without saving?" question.
    await expect(page.getByRole('heading', { name: 'All assets' })).toBeVisible()
    await expect(page).toHaveURL(/\/assets$/)
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    const saved = await db
      .collection('items')
      .where('name', '==', 'QA-B never saved')
      .get()
    expect(saved.size).toBe(0)
  })
})

test.describe('editing an asset', () => {
  test('saving with no changes says so (FORM-14)', async ({ page }) => {
    const id = 'qa-b-form-same'
    // The shape of a seeded asset: dates, numbers and references included.
    const data = asset('QA-B-SAME-1', {
      name: 'QA-B unchanged laptop',
      categoryId: 'cat-electronics',
      departmentId: 'dept-finance',
      locationId: 'loc-main',
      assignedTo: 'staff-sara',
      quantity: 1,
      isTagged: false,
      isWrittenOff: false,
      purchasePrice: 3500,
      purchaseDate: new Date(Date.UTC(2023, 10, 11)),
    })
    await withAssets({ [id]: data }, async () => {
      const before = await stored(id)
      await openAt(page, `/assets/${id}`)
      await page.getByRole('link', { name: 'Edit' }).click()
      await saveButton(page).click()

      await expect(page.getByText('Nothing was changed.')).toBeVisible()
      await expect(page).toHaveURL(new RegExp(`/assets/${id}$`))
      await expect(page.getByText('Nothing has been recorded yet.')).toBeVisible()
      expect(await historyOf(id)).toHaveLength(0)
      expect(await stored(id)).toEqual(before)
    })
  })

  test('clearing a field removes the value (FORM-15)', async ({ page }) => {
    const id = 'qa-b-form-clear'
    const data = asset('QA-B-CLEAR-1', {
      name: 'QA-B cleared bench',
      locationId: 'loc-main',
      description: 'QA-B to be cleared',
    })
    await withAssets({ [id]: data }, async () => {
      await openEdit(page, id)
      await expect(select(page, 'Location')).toHaveText('Main yard')
      await pick(page, 'Location', 'None')
      await input(page, 'Description').fill('')
      await saveButton(page).click()
      await expect(page.getByText('Saved QA-B cleared bench.')).toBeVisible()

      await expect
        .poll(async () => {
          const shown = await details(page)
          return [shown.Location, shown.Description]
        })
        .toEqual(['—', '—'])
      await expect(historyList(page)).toContainText('Updated: description, locationId')

      await expect.poll(async () => 'locationId' in (await stored(id))).toBe(false)
      expect('description' in (await stored(id))).toBe(false)
      expect(await historyOf(id)).toMatchObject([
        {
          action: 'update',
          actorId: accounts.admin.uid,
          metadata: { fields: ['description', 'locationId'] },
        },
      ])
    })
  })

  test('clearing a field also clears a value stored under an old field name (FORM-16)', async ({
    page,
  }) => {
    const id = 'qa-b-form-oldkeys'
    // An old record: the names where ids belong, under the keys of the time.
    const data = {
      assetId: 'QA-B-OLDKEYS-1',
      name: 'QA-B old forklift',
      category: 'Equipment',
      department: 'Workshop',
      status: 'active',
      location: 'Main yard',
      licensePlate: 'OLD 123',
    }
    await withAssets({ [id]: data }, async () => {
      await openEdit(page, id)
      await expect(select(page, 'Location')).toHaveText('Main yard')
      await expect(input(page, 'Licence plate')).toHaveValue('OLD 123')
      await pick(page, 'Location', 'None')
      await input(page, 'Licence plate').fill('')
      await saveButton(page).click()
      await expect(page.getByText('Saved QA-B old forklift.')).toBeVisible()

      const cleared = async () => {
        const shown = await details(page)
        return [shown.Location, shown['Licence plate']]
      }
      await expect.poll(cleared).toEqual(['—', '—'])
      await expect
        .poll(async () => {
          const saved = await stored(id)
          return ['location', 'locationId', 'licensePlate', 'licPlate'].filter(
            (key) => key in saved,
          )
        })
        .toEqual([])

      // The old values do not come back.
      await page.reload()
      await expect(page.getByRole('heading', { name: 'QA-B old forklift' })).toBeVisible()
      await expect.poll(cleared).toEqual(['—', '—'])
    })
  })

  test('the signature dialog can be backed out of (FORM-18)', async ({ page }) => {
    const id = 'qa-b-form-backout'
    const data = asset('QA-B-BACKOUT-1', { purchasePrice: 1000 })
    await withAssets({ [id]: data }, async () => {
      await openEdit(page, id)
      const price = input(page, 'Purchase price (QAR)')
      await price.fill('2222')
      await saveButton(page).click()

      const dialog = page.getByRole('dialog', { name: 'Sign the finance change' })
      const signAndSave = dialog.getByRole('button', { name: 'Sign and save' })
      await expect(dialog).toBeVisible()
      await expect(signAndSave).toBeDisabled()
      await sign(page, 'Signature')
      await expect(signAndSave).toBeEnabled()
      await dialog.getByRole('button', { name: 'Clear' }).click()
      await expect(signAndSave).toBeDisabled()

      await dialog.getByRole('button', { name: 'Back' }).click()
      await expect(dialog).toHaveCount(0)
      await expect(price).toHaveValue('2222')

      // Esc does the same.
      await saveButton(page).click()
      await expect(dialog).toBeVisible()
      await expect(signAndSave).toBeDisabled()
      await page.keyboard.press('Escape')
      await expect(dialog).toHaveCount(0)
      await expect(price).toHaveValue('2222')
      await expect(page).toHaveURL(new RegExp(`/assets/${id}/edit$`))

      // Nothing was saved either time.
      expect(await stored(id)).toEqual(data)
      expect(await historyOf(id)).toHaveLength(0)
      await cancelButton(page).click()
    })
  })

  test("changing an asset's ID (FORM-20)", async ({ page }) => {
    const id = 'qa-b-form-renumber'
    const holder = await nameOf('QA-2025-0001')
    await withAssets(
      { [id]: asset('QA-B-ID-1', { name: 'QA-B renumbered jack' }) },
      async () => {
        await openEdit(page, id)
        const field = page.getByLabel('Asset ID', { exact: true })
        await field.fill('QA-2025-0001')
        await saveButton(page).click()
        await expect(page.getByRole('alert')).toHaveText(
          `Asset ID “QA-2025-0001” is already used by ${holder}.`,
        )
        expect((await stored(id)).assetId).toBe('QA-B-ID-1')
        expect(await withAssetId('QA-2025-0001')).toHaveLength(1)

        await field.fill('QA-B-ID-9012')
        await saveButton(page).click()
        await expect(page.getByText('Saved QA-B renumbered jack.')).toBeVisible()
        await expect(page.getByText('QA-B-ID-9012', { exact: true })).toBeVisible()
        await expect
          .poll(async () => (await stored(id)).assetId as unknown)
          .toBe('QA-B-ID-9012')
        expect(await historyOf(id)).toMatchObject([
          { action: 'update', metadata: { fields: ['assetId'] } },
        ])

        // The list knows it by the new ID only.
        await page.getByRole('main').getByRole('link', { name: 'All assets' }).click()
        await page.getByLabel('Search assets').fill('QA-B-ID-')
        const table = page.getByRole('table', { name: 'Assets' })
        await expect(
          table.getByRole('cell', { name: 'QA-B-ID-9012', exact: true }),
        ).toBeVisible()
        await expect(
          table.getByRole('cell', { name: 'QA-B-ID-1', exact: true }),
        ).toHaveCount(0)
      },
    )
  })

  test('editing offers every status, and keeps an unrecognised one visible (FORM-21)', async ({
    page,
  }) => {
    const every = ['Active', 'Pending', 'Inactive', 'Maintenance', 'Retired', 'Rejected']
    await withAssets(
      {
        'qa-b-form-status': asset('QA-B-STATUS-1'),
        // As the old Excel import wrote a vehicle.
        'qa-b-form-odd-status': asset('QA-B-STATUS-2', { status: 'In Use' }),
      },
      async () => {
        await openEdit(page, 'qa-b-form-status')
        await expect(select(page, 'Status')).toHaveText('Active')
        expect(await offered(page, 'Status')).toEqual(every)
        await page.getByRole('option', { name: 'Active', exact: true }).click()
        await cancelButton(page).click()
        await expect(page.getByRole('link', { name: 'Edit' })).toBeVisible()

        await page.goto('/assets/qa-b-form-odd-status/edit')
        await expect(select(page, 'Status')).toHaveText('In Use (not a status)')
        expect(await offered(page, 'Status')).toEqual(['In Use (not a status)', ...every])
        await page.getByRole('option', { name: 'In Use (not a status)' }).click()
        await cancelButton(page).click()
        expect((await stored('qa-b-form-odd-status')).status).toBe('In Use')
      },
    )
  })

  test('a reference that matches nothing is marked "(not found)" (FORM-22)', async ({
    page,
  }) => {
    const id = 'qa-b-form-notfound'
    // As the old Excel import wrote a vehicle: names for ids, a typed assignee.
    const data = asset('QA-B-NOTFOUND-1', {
      name: 'QA-B imported pickup',
      categoryId: 'vehicles',
      departmentId: 'fleet',
      status: 'In Use',
      assignedTo: 'Ahmed',
    })
    await withAssets({ [id]: data }, async () => {
      await openEdit(page, id)
      await expect(select(page, 'Assigned to')).toHaveText('Ahmed (not found)')
      await input(page, 'Description').fill('QA-B checked by the portal')
      await saveButton(page).click()
      await expect(page.getByText('Saved QA-B imported pickup.')).toBeVisible()

      await expect
        .poll(async () => (await stored(id)).description as unknown)
        .toBe('QA-B checked by the portal')
      // What was not touched is stored as it was.
      expect(await stored(id)).toMatchObject({ assignedTo: 'Ahmed', status: 'In Use' })
      const rows = await historyOf(id)
      expect(rows).toHaveLength(1)
      const fields = (rows[0]?.metadata as { fields: string[] }).fields
      expect(fields).toContain('description')
      expect(fields).not.toContain('assignedTo')
      expect(fields).not.toContain('status')
      await expect.poll(async () => (await details(page))['Assigned to']).toBe('Ahmed')
    })
  })

  test('saving an old "available" asset stores it as Active (FORM-23)', async ({
    page,
  }) => {
    const id = 'qa-b-form-available'
    // The shape of the seeded "Legacy forklift" rows.
    const data = {
      qrCodeId: 'QA-B-AVAIL-1',
      name: 'QA-B available forklift',
      category: 'Equipment',
      department: 'Workshop',
      status: 'available',
      isTagged: true,
    }
    await withAssets({ [id]: data }, async () => {
      await openEdit(page, id)
      await expect(select(page, 'Status')).toHaveText('Active')
      await input(page, 'Description').fill('QA-B serviced in the portal')
      await saveButton(page).click()
      await expect(page.getByText('Saved QA-B available forklift.')).toBeVisible()

      await expect(
        page.getByRole('paragraph').filter({ hasText: 'QA-B-AVAIL-1' }),
      ).toContainText('Active')
      await expect.poll(async () => (await details(page)).Status).toBe('Active')
      await expect.poll(async () => (await stored(id)).status as unknown).toBe('active')
      expect(await stored(id)).toMatchObject({
        description: 'QA-B serviced in the portal',
        categoryId: 'cat-equipment',
        departmentId: 'dept-workshop',
        qrCodeId: 'QA-B-AVAIL-1',
      })

      await page.getByRole('main').getByRole('link', { name: 'All assets' }).click()
      await page.getByLabel('Search assets').fill('QA-B-AVAIL-1')
      const row = page
        .getByRole('table', { name: 'Assets' })
        .getByRole('row')
        .filter({ has: page.getByRole('cell', { name: 'QA-B-AVAIL-1', exact: true }) })
      for (const value of ['Equipment', 'Workshop', 'Active']) {
        await expect(row.getByRole('cell', { name: value, exact: true })).toBeVisible()
      }
    })
  })

  test('the edit page reports a load failure (FORM-26)', async ({ page }) => {
    // The rules refuse every read to an account whose staff record is
    // inactive. The record is made inactive just as the page asks for the
    // assets, so the sign-in itself goes through and only the load fails.
    const me = accounts.secondAdmin
    const lock = db.doc(`staff/${me.uid}`)
    const id = 'qa-b-form-loadfail'
    await withAssets({ [id]: asset('QA-B-LOADFAIL-2') }, async () => {
      // The page's request for the list of assets waits until it is let go.
      let asked = false
      let release: () => void = () => undefined
      const released = new Promise<void>((resolve) => {
        release = resolve
      })
      await page.route(/\/Listen\/channel/, async (route) => {
        const sent = decodeURIComponent(route.request().postData() ?? '')
        if (sent.includes('"collectionId":"items"')) {
          asked = true
          await released
        }
        await route.continue()
      })
      try {
        await openAt(page, `/assets/${id}/edit`, me.email)
        await expect.poll(() => asked).toBe(true)
        await lock.set({ displayName: me.displayName, email: me.email, isActive: false })
        release()

        const failure = page.getByRole('alert').filter({ hasText: 'Could not load' })
        await expect(failure).toContainText("Could not load this asset's details.")
        await expect(page.getByText('Asset not found')).toHaveCount(0)
        await expect(saveButton(page)).toHaveCount(0)

        await lock.delete()
        await failure.getByRole('button', { name: 'Try again' }).click()
        await expect(saveButton(page)).toBeVisible()
        await expect(page.getByLabel('Asset ID', { exact: true })).toHaveValue(
          'QA-B-LOADFAIL-2',
        )
        await cancelButton(page).click()
      } finally {
        release()
        await lock.delete()
      }
    })
  })
})
