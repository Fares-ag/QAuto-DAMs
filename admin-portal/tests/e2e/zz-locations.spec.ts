// Locations: adding, editing, the primary mark, and what may be deleted
// (QA catalogue cases LOC-02 to LOC-09). Locations these tests add are
// called "QA-C …" and are removed again.
import { expect, test, type Page } from '@playwright/test'

import { accounts, emulatorDb, signIn, signInAsAdmin, waitForDoc } from './helpers'
import { historyOf, open, withAsset } from './support'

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
  for (const section of ['Locations', 'All assets', 'Settings']) {
    await page.getByRole('link', { name: section, exact: true }).click()
    await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible({
      timeout: 60_000,
    })
  }
  await page.close()
})

const table = (page: Page) => page.getByRole('table', { name: 'Locations' })
const rowOf = (page: Page, name: string) =>
  table(page)
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name: new RegExp(`^${name}( Primary)?$`) }) })
/** Columns: Name, Address, Notes, Assets. */
const cell = (page: Page, name: string, column: 1 | 2 | 3) =>
  rowOf(page, name).getByRole('cell').nth(column)

async function rowAction(page: Page, name: string, action: string) {
  await page.getByRole('button', { name: `Actions for ${name}`, exact: true }).click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}

/** Signs in and lands on `path`, in one page load. */
async function signInAt(page: Page, path: string) {
  await page.goto(path)
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await signIn(page, accounts.admin.email)
}

/** Opens an asset's page from the asset list. */
async function openAsset(page: Page, assetId: string) {
  await open(page, 'All assets')
  await page.getByLabel('Search assets').fill(assetId)
  await page
    .getByRole('table', { name: 'Assets' })
    .getByRole('cell', { name: assetId, exact: true })
    .click()
  await expect(page).toHaveURL(/\/assets\/[^/?]+$/)
}

/** The form for a new asset, reached the way an administrator gets there. */
async function openAddAsset(page: Page) {
  await open(page, 'All assets')
  await page.getByRole('link', { name: 'Add asset' }).click()
  await expect(page.getByLabel('Asset ID', { exact: true })).toBeVisible()
}

/** The names a select offers, read with its list open. */
async function optionsOf(page: Page, label: string | RegExp) {
  await page.getByRole('combobox', { name: label }).click()
  const names = await page.getByRole('option').allInnerTexts()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('option')).toHaveCount(0)
  return names.map((name) => name.trim())
}

/** A location of this file's own, removed afterwards. */
async function withLocation(
  id: string,
  data: Record<string, unknown>,
  run: () => Promise<void>,
) {
  const location = db.collection('locations').doc(id)
  await location.set({ isPrimary: false, ...data })
  try {
    await run()
  } finally {
    await location.delete()
  }
}

async function removeLocationsNamed(name: string) {
  const made = await db.collection('locations').where('name', '==', name).get()
  await Promise.all(made.docs.map((row) => row.ref.delete()))
}

/** How many assets are kept at a location, by its id or by its name. */
async function assetsAt(id: string, name: string) {
  const snapshot = await db.collection('items').get()
  return snapshot.docs.filter((document) => {
    const data = document.data()
    const stored: unknown = data.locationId ?? data.location
    if (typeof stored !== 'string') return false
    return stored.trim() === id || stored.trim().toLowerCase() === name.toLowerCase()
  }).length
}

test.describe('locations', () => {
  test('a location is added with its address and notes, and offered for assets (LOC-02)', async ({
    page,
  }) => {
    const name = 'QA-C Depot'
    try {
      await signInAsAdmin(page, accounts.admin.email)
      await open(page, 'Locations')
      await page.getByRole('button', { name: 'Add location' }).click()
      const dialog = page.getByRole('dialog', { name: 'Add location' })
      await dialog.getByLabel('Name', { exact: true }).fill(name)
      await dialog.getByLabel(/^Address/).fill('Street 41, Industrial Area')
      await dialog.getByLabel(/^Notes/).fill('Ask for the gate key')
      await dialog.getByRole('button', { name: 'Add location' }).click()

      await expect(page.getByText(`Added ${name}.`)).toBeVisible()
      await expect(cell(page, name, 1)).toHaveText('Street 41, Industrial Area')
      await expect(cell(page, name, 2)).toHaveText('Ask for the gate key')
      await expect(cell(page, name, 3)).toHaveText('0')
      expect((await waitForDoc('locations', 'name', name)).data).toEqual({
        name,
        address: 'Street 41, Industrial Area',
        notes: 'Ask for the gate key',
        isPrimary: false,
      })

      await openAddAsset(page)
      expect(await optionsOf(page, /^Location/)).toContain(name)
    } finally {
      await removeLocationsNamed(name)
    }
  })

  test('a location nothing uses can be deleted (LOC-06)', async ({ page }) => {
    const name = 'QA-C Temp bay'
    await withLocation('qa-c-loc-temp', { name }, async () => {
      await signInAsAdmin(page, accounts.admin.email)
      await open(page, 'Locations')
      await expect(cell(page, name, 3)).toHaveText('0')

      await rowAction(page, name, 'Delete')
      const dialog = page.getByRole('alertdialog', { name: `Delete ${name}?` })
      await expect(dialog).toContainText(
        'No assets are kept there. This cannot be undone.',
      )
      // Backing out leaves it alone.
      await dialog.getByRole('button', { name: 'Cancel' }).click()
      await expect(rowOf(page, name)).toBeVisible()

      await rowAction(page, name, 'Delete')
      await dialog.getByRole('button', { name: 'Delete location' }).click()
      await expect(page.getByText(`Deleted ${name}.`)).toBeVisible()
      await expect(rowOf(page, name)).toHaveCount(0)
      await expect
        .poll(async () => (await db.doc('locations/qa-c-loc-temp').get()).exists)
        .toBe(false)
    })
  })

  test('a location that holds assets cannot be deleted (LOC-07)', async ({ page }) => {
    const name = 'QA-C Bay 7'
    await withLocation('qa-c-loc-held', { name }, () =>
      withAsset(
        'qa-c-loc-held-asset',
        { assetId: 'QA-C-LOC-HELD', name: 'QA-C pallet jack' },
        async () => {
          // Move the asset there through its edit form.
          await signInAt(page, '/assets/qa-c-loc-held-asset/edit')
          await page.getByRole('combobox', { name: /^Location/ }).click()
          await page.getByRole('option', { name, exact: true }).click()
          await page.getByRole('button', { name: 'Save changes' }).click()
          await expect(page.getByText('Saved QA-C pallet jack.')).toBeVisible()
          await expect
            .poll(
              async () =>
                (await db.doc('items/qa-c-loc-held-asset').get()).data()
                  ?.locationId as unknown,
            )
            .toBe('qa-c-loc-held')

          await open(page, 'Locations')
          await expect(cell(page, name, 3)).toHaveText('1')
          await rowAction(page, name, 'Delete')
          await expect(
            page.getByText(
              `${name} still holds 1 asset. Move them to another location first.`,
            ),
          ).toBeVisible()
          await expect(page.getByRole('alertdialog')).toHaveCount(0)

          // The seeded warehouse, with all it holds, is refused the same way.
          const held = await assetsAt('loc-b', 'Warehouse B')
          expect(held).toBeGreaterThan(1)
          await rowAction(page, 'Warehouse B', 'Delete')
          await expect(
            page.getByText(
              `Warehouse B still holds ${held} assets. Move them to another location first.`,
            ),
          ).toBeVisible()
          await expect(page.getByRole('alertdialog')).toHaveCount(0)

          expect((await db.doc('locations/qa-c-loc-held').get()).exists).toBe(true)
          expect((await db.doc('locations/loc-b').get()).exists).toBe(true)
        },
      ),
    )
  })

  test('delete is refused until the asset counts are known (LOC-08)', async ({
    page,
  }) => {
    const who = accounts.secondAdmin
    // An inactive staff record makes the rules refuse this account's reads.
    const lock = db.doc(`staff/${who.uid}`)

    // Sign in straight onto a page that does not load the assets, so that
    // they are first asked for on Locations.
    await page.goto('/settings')
    await signIn(page, who.email)
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()

    // A slow connection: the request that asks for the assets is held back.
    let release: () => void = () => undefined
    const held = new Promise<void>((resolve) => (release = resolve))
    let asked = false
    await page.route(
      '**/google.firestore.v1.Firestore/Listen/channel**',
      async (route) => {
        const body = decodeURIComponent(route.request().postData() ?? '')
        if (!asked && body.includes('"collectionId":"items"')) {
          asked = true
          await held
        }
        await route.continue()
      },
    )

    try {
      await open(page, 'Locations')
      await expect(rowOf(page, 'Warehouse B')).toBeVisible()
      await expect.poll(() => asked).toBe(true)

      // Still loading: not treated as "no assets".
      await rowAction(page, 'Warehouse B', 'Delete')
      await expect(
        page.getByText('Still checking what uses Warehouse B. Try again in a moment.'),
      ).toBeVisible()
      await expect(page.getByRole('alertdialog')).toHaveCount(0)

      // Then the assets fail to load altogether.
      await lock.set({ displayName: who.displayName, isActive: false })
      release()
      await expect(
        page.getByText(
          'Could not load what uses each location, so the counts are incomplete and Delete is off.',
        ),
      ).toBeVisible()
      await rowAction(page, 'Warehouse B', 'Delete')
      await expect(
        page.getByText(
          'Could not check what uses Warehouse B, so it cannot be deleted yet. Reload what failed and try again.',
        ),
      ).toBeVisible()
      await expect(page.getByRole('alertdialog')).toHaveCount(0)
      expect((await db.doc('locations/loc-b').get()).exists).toBe(true)

      // Loaded after all, the real answer is given.
      await lock.delete()
      await page.getByRole('button', { name: 'Try again' }).click()
      const count = await assetsAt('loc-b', 'Warehouse B')
      await expect(cell(page, 'Warehouse B', 3)).toHaveText(String(count))
      await rowAction(page, 'Warehouse B', 'Delete')
      await expect(
        page.getByText(`Warehouse B still holds ${count} assets.`, { exact: false }),
      ).toBeVisible()
      expect((await db.doc('locations/loc-b').get()).exists).toBe(true)
    } finally {
      release()
      await lock.delete()
    }
  })

  test('renaming a location keeps the assets that stored its name (LOC-09)', async ({
    page,
  }) => {
    await withLocation('qa-c-loc-rename', { name: 'QA-C Yard' }, () =>
      withAsset(
        'qa-c-loc-rename-asset',
        { assetId: 'QA-C-LOC-RENAME', name: 'QA-C yard crane', locationId: 'QA-C Yard' },
        async () => {
          await signInAsAdmin(page, accounts.admin.email)
          await open(page, 'Locations')
          await expect(cell(page, 'QA-C Yard', 3)).toHaveText('1')

          await rowAction(page, 'QA-C Yard', 'Edit')
          const dialog = page.getByRole('dialog', { name: 'Edit QA-C Yard' })
          await dialog.getByLabel('Name', { exact: true }).fill('QA-C Main depot')
          await dialog.getByRole('button', { name: 'Save' }).click()
          await expect(
            page.getByText(
              'Saved QA-C Main depot. 1 asset that used the old name now follow the location.',
            ),
          ).toBeVisible()

          // Still one asset after the rename, now held by the record's id.
          await expect(cell(page, 'QA-C Main depot', 3)).toHaveText('1')
          await expect
            .poll(
              async () =>
                (await db.doc('items/qa-c-loc-rename-asset').get()).data()
                  ?.locationId as unknown,
            )
            .toBe('qa-c-loc-rename')
          // An asset never changes without a history row.
          expect(await historyOf('qa-c-loc-rename-asset', 'update')).toMatchObject([
            { actorId: accounts.admin.uid, metadata: { fields: ['locationId'] } },
          ])

          await openAsset(page, 'QA-C-LOC-RENAME')
          await expect(
            page.getByRole('heading', { name: 'QA-C yard crane' }),
          ).toBeVisible()
          await expect(page.getByText('QA-C Main depot', { exact: true })).toBeVisible()
          await expect(page.getByText('QA-C Yard', { exact: true })).toHaveCount(0)
        },
      ),
    )
  })
})

test.describe('locations: the finer points', () => {
  test('a location needs a name that is not taken (LOC-03)', async ({ page }) => {
    const before = (await db.collection('locations').count().get()).data().count

    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'Locations')
    await page.getByRole('button', { name: 'Add location' }).click()
    const dialog = page.getByRole('dialog', { name: 'Add location' })
    const save = dialog.getByRole('button', { name: 'Add location' })

    await save.click()
    await expect(dialog.getByRole('alert')).toHaveText('Give the location a name.')

    await dialog.getByLabel('Name', { exact: true }).fill('main yard')
    await save.click()
    await expect(dialog.getByRole('alert')).toHaveText(
      'There is already a location called “Main yard”.',
    )

    await dialog.getByRole('button', { name: 'Cancel' }).click()
    expect((await db.collection('locations').count().get()).data().count).toBe(before)
  })

  test('an address can be cleared, and stays cleared after a reload (LOC-04)', async ({
    page,
  }) => {
    const name = 'QA-C Annexe'
    await withLocation(
      'qa-c-loc-clear',
      { name, address: 'Old Airport Road', notes: 'Closed on Fridays' },
      async () => {
        const record = db.doc('locations/qa-c-loc-clear')
        await signInAsAdmin(page, accounts.admin.email)
        await open(page, 'Locations')
        await expect(cell(page, name, 1)).toHaveText('Old Airport Road')

        await rowAction(page, name, 'Edit')
        const dialog = page.getByRole('dialog', { name: `Edit ${name}` })
        await expect(dialog.getByLabel(/^Address/)).toHaveValue('Old Airport Road')
        await dialog.getByLabel(/^Address/).fill('')
        await dialog.getByRole('button', { name: 'Save' }).click()
        await expect(page.getByText(`Saved ${name}.`)).toBeVisible()
        await expect(cell(page, name, 1)).toHaveText('—')
        // Cleared means the field is gone; what was not touched is kept.
        await expect
          .poll(async () => 'address' in ((await record.get()).data() ?? {}))
          .toBe(false)
        expect((await record.get()).data()).toEqual({
          name,
          notes: 'Closed on Fridays',
          isPrimary: false,
        })

        await page.reload()
        await expect(cell(page, name, 1)).toHaveText('—')
        await expect(cell(page, name, 2)).toHaveText('Closed on Fridays')
      },
    )
  })

  test('turning "Primary location" off leaves no primary (LOC-05)', async ({ page }) => {
    const main = db.doc('locations/loc-main')
    const before = (await main.get()).data() ?? {}
    expect(before.isPrimary).toBe(true)
    try {
      await signInAsAdmin(page, accounts.admin.email)
      await open(page, 'Locations')
      await expect(rowOf(page, 'Main yard').getByText('Primary')).toBeVisible()

      await rowAction(page, 'Main yard', 'Edit')
      const dialog = page.getByRole('dialog', { name: 'Edit Main yard' })
      const primary = dialog.getByRole('switch', { name: /Primary location/ })
      await expect(primary).toBeChecked()
      await primary.click()
      await dialog.getByRole('button', { name: 'Save' }).click()
      await expect(page.getByText('Saved Main yard.')).toBeVisible()

      await expect(table(page).getByText('Primary', { exact: true })).toHaveCount(0)
      await expect
        .poll(async () => (await main.get()).data()?.isPrimary as unknown)
        .toBe(false)
      const primaries = await db
        .collection('locations')
        .where('isPrimary', '==', true)
        .get()
      expect(primaries.size).toBe(0)

      // Nothing else is upset by it: the list still stands, with its counts,
      // and the location is still offered for an asset.
      await expect(page.getByRole('alert')).toHaveCount(0)
      await expect(cell(page, 'Main yard', 1)).toHaveText('Industrial Area, Doha')
      await expect(cell(page, 'Main yard', 3)).toHaveText(
        String(await assetsAt('loc-main', 'Main yard')),
      )
      await openAddAsset(page)
      expect(await optionsOf(page, /^Location/)).toEqual(
        expect.arrayContaining(['Main yard', 'Warehouse B']),
      )
    } finally {
      await main.set(before)
    }
  })
})
