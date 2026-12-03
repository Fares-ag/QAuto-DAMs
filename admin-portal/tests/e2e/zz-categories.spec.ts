// Categories: adding, making inactive, and what may be deleted (QA catalogue
// cases CAT-02 to CAT-07). Categories these tests add are called "QA-C …"
// and are removed again.
import { expect, test, type Page } from '@playwright/test'

import { accounts, emulatorDb, signIn, signInAsAdmin, waitForDoc } from './helpers'
import { open, withAsset } from './support'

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
  for (const section of ['Categories', 'All assets', 'Settings']) {
    await page.getByRole('link', { name: section, exact: true }).click()
    await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible({
      timeout: 60_000,
    })
  }
  await page.close()
})

const table = (page: Page) => page.getByRole('table', { name: 'Categories' })
const rowOf = (page: Page, name: string) =>
  table(page)
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name, exact: true }) })
/** Columns: Name, Description, Assets, Status. */
const cell = (page: Page, name: string, column: 1 | 2 | 3) =>
  rowOf(page, name).getByRole('cell').nth(column)

async function rowAction(page: Page, name: string, action: string) {
  await page.getByRole('button', { name: `Actions for ${name}`, exact: true }).click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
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

/** A category of this file's own, removed afterwards. */
async function withCategory(
  id: string,
  data: Record<string, unknown>,
  run: () => Promise<void>,
) {
  const category = db.collection('categories').doc(id)
  await category.set({ isActive: true, ...data })
  try {
    await run()
  } finally {
    await category.delete()
  }
}

async function removeCategoriesNamed(name: string) {
  const made = await db.collection('categories').where('name', '==', name).get()
  await Promise.all(made.docs.map((row) => row.ref.delete()))
}

/** How many assets are in a category, split by how they point at it. */
async function assetsIn(id: string, name: string) {
  const snapshot = await db.collection('items').get()
  let byId = 0
  let byName = 0
  for (const document of snapshot.docs) {
    const data = document.data()
    const stored: unknown = data.categoryId ?? data.category
    if (typeof stored !== 'string') continue
    if (stored.trim() === id) byId++
    else if (stored.trim().toLowerCase() === name.toLowerCase()) byName++
  }
  return { byId, byName, total: byId + byName }
}

test.describe('categories', () => {
  test('a new active category is listed and offered for assets (CAT-02)', async ({
    page,
  }) => {
    const name = 'QA-C Tools'
    try {
      await signInAsAdmin(page, accounts.admin.email)
      await open(page, 'Categories')
      await page.getByRole('button', { name: 'Add category' }).click()
      const dialog = page.getByRole('dialog', { name: 'Add category' })
      await dialog.getByLabel('Name', { exact: true }).fill(name)
      await dialog.getByLabel(/^Description/).fill('Hand and power tools')
      // New categories start active.
      await expect(dialog.getByRole('switch', { name: /Active/ })).toBeChecked()
      await dialog.getByRole('button', { name: 'Add category' }).click()

      await expect(page.getByText(`Added ${name}.`)).toBeVisible()
      await expect(cell(page, name, 1)).toHaveText('Hand and power tools')
      await expect(cell(page, name, 2)).toHaveText('0')
      await expect(cell(page, name, 3)).toHaveText('Active')
      expect((await waitForDoc('categories', 'name', name)).data).toEqual({
        name,
        description: 'Hand and power tools',
        isActive: true,
      })

      await openAddAsset(page)
      expect(await optionsOf(page, 'Category')).toContain(name)
    } finally {
      await removeCategoriesNamed(name)
    }
  })

  test('making a category inactive keeps it on its assets (CAT-04)', async ({ page }) => {
    const name = 'QA-C Rigs'
    await withCategory('qa-c-cat-inactive', { name }, () =>
      withAsset(
        'qa-c-cat-inactive-asset',
        {
          assetId: 'QA-C-CAT-OFF',
          name: 'QA-C test rig',
          categoryId: 'qa-c-cat-inactive',
        },
        async () => {
          await signInAsAdmin(page, accounts.admin.email)
          await open(page, 'Categories')
          await expect(cell(page, name, 2)).toHaveText('1')

          await rowAction(page, name, 'Edit')
          const dialog = page.getByRole('dialog', { name: `Edit ${name}` })
          const active = dialog.getByRole('switch', { name: /Active/ })
          await expect(active).toBeChecked()
          await active.click()
          await dialog.getByRole('button', { name: 'Save' }).click()
          await expect(page.getByText(`Saved ${name}.`)).toBeVisible()
          await expect(cell(page, name, 3)).toHaveText('Inactive')
          await expect(cell(page, name, 2)).toHaveText('1')
          await expect
            .poll(async () => (await db.doc('categories/qa-c-cat-inactive').get()).data())
            .toMatchObject({ name, isActive: false })

          // Not offered for a new asset…
          await openAddAsset(page)
          const offered = await optionsOf(page, 'Category')
          expect(offered).toContain('Equipment')
          expect(offered).not.toContain(name)

          // …but the asset that has it keeps it, on its page and in its form.
          await openAsset(page, 'QA-C-CAT-OFF')
          await expect(page.getByRole('heading', { name: 'QA-C test rig' })).toBeVisible()
          await expect(page.getByText(name, { exact: true })).toBeVisible()
          await page.getByRole('link', { name: 'Edit' }).click()
          await expect(page.getByRole('combobox', { name: 'Category' })).toHaveText(name)
          expect(
            (await db.doc('items/qa-c-cat-inactive-asset').get()).data()?.categoryId,
          ).toBe('qa-c-cat-inactive')
        },
      ),
    )
  })

  test('a category nothing uses can be deleted (CAT-05)', async ({ page }) => {
    const name = 'QA-C Temp'
    await withCategory('qa-c-cat-temp', { name }, async () => {
      await signInAsAdmin(page, accounts.admin.email)
      await open(page, 'Categories')
      await expect(cell(page, name, 2)).toHaveText('0')

      await rowAction(page, name, 'Delete')
      const dialog = page.getByRole('alertdialog', { name: `Delete ${name}?` })
      await expect(dialog).toContainText('No assets use it. This cannot be undone.')
      await dialog.getByRole('button', { name: 'Delete category' }).click()

      await expect(page.getByText(`Deleted ${name}.`)).toBeVisible()
      await expect(rowOf(page, name)).toHaveCount(0)
      await expect
        .poll(async () => (await db.doc('categories/qa-c-cat-temp').get()).exists)
        .toBe(false)
    })
  })

  test('a category in use cannot be deleted (CAT-06)', async ({ page }) => {
    const vehicles = await assetsIn('cat-vehicles', 'Vehicles')
    // The imported Toyota Hilux store "vehicles", the name: they count too.
    expect(vehicles.byName).toBeGreaterThan(0)

    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'Categories')
    await expect(cell(page, 'Vehicles', 2)).toHaveText(String(vehicles.total))

    await rowAction(page, 'Vehicles', 'Delete')
    await expect(
      page.getByText(
        `Vehicles is still used by ${vehicles.total} assets. Make it inactive instead, or move them to another category first.`,
      ),
    ).toBeVisible()
    await expect(page.getByRole('alertdialog')).toHaveCount(0)
    expect((await db.doc('categories/cat-vehicles').get()).exists).toBe(true)
  })

  test('delete is refused until the asset counts are known (CAT-07)', async ({
    page,
  }) => {
    const who = accounts.secondAdmin
    // An inactive staff record makes the rules refuse this account's reads.
    const lock = db.doc(`staff/${who.uid}`)

    // Sign in straight onto a page that does not load the assets, so that
    // they are first asked for on Categories.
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
      await open(page, 'Categories')
      await expect(rowOf(page, 'Vehicles')).toBeVisible()
      await expect.poll(() => asked).toBe(true)

      // Still loading: not offered as if nothing used the category.
      await rowAction(page, 'Vehicles', 'Delete')
      await expect(
        page.getByText('Still checking what uses Vehicles. Try again in a moment.'),
      ).toBeVisible()
      await expect(page.getByRole('alertdialog')).toHaveCount(0)

      // Then the assets fail to load altogether.
      await lock.set({ displayName: who.displayName, isActive: false })
      release()
      await expect(
        page.getByText(
          'Could not load what uses each category, so the counts are incomplete and Delete is off.',
        ),
      ).toBeVisible()
      await rowAction(page, 'Vehicles', 'Delete')
      await expect(
        page.getByText(
          'Could not check what uses Vehicles, so it cannot be deleted yet. Reload what failed and try again.',
        ),
      ).toBeVisible()
      await expect(page.getByRole('alertdialog')).toHaveCount(0)
      expect((await db.doc('categories/cat-vehicles').get()).exists).toBe(true)

      // Loaded after all, the real answer is given.
      await lock.delete()
      await page.getByRole('button', { name: 'Try again' }).click()
      const { total } = await assetsIn('cat-vehicles', 'Vehicles')
      await expect(cell(page, 'Vehicles', 2)).toHaveText(String(total))
      await rowAction(page, 'Vehicles', 'Delete')
      await expect(
        page.getByText(`Vehicles is still used by ${total} assets.`, { exact: false }),
      ).toBeVisible()
      expect((await db.doc('categories/cat-vehicles').get()).exists).toBe(true)
    } finally {
      release()
      await lock.delete()
    }
  })
})

test.describe('categories: the finer points', () => {
  test('a category needs a name that is not taken (CAT-03)', async ({ page }) => {
    const before = (await db.collection('categories').count().get()).data().count

    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'Categories')
    await page.getByRole('button', { name: 'Add category' }).click()
    const dialog = page.getByRole('dialog', { name: 'Add category' })
    const save = dialog.getByRole('button', { name: 'Add category' })

    await save.click()
    await expect(dialog.getByRole('alert')).toHaveText('Give the category a name.')

    await dialog.getByLabel('Name', { exact: true }).fill('vehicles')
    await save.click()
    await expect(dialog.getByRole('alert')).toHaveText(
      'There is already a category called “Vehicles”.',
    )

    await dialog.getByRole('button', { name: 'Cancel' }).click()
    expect((await db.collection('categories').count().get()).data().count).toBe(before)
  })
})
