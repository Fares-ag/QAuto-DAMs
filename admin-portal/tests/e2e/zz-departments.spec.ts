// Departments: the counts, active and inactive, and the small form rules
// (QA catalogue cases DEPT-03 to DEPT-11). Departments these tests add are
// called "QA-C …" and are removed again.
import { expect, test, type Page } from '@playwright/test'

import {
  accounts,
  emulatorAuth,
  emulatorDb,
  signIn,
  signInAsAdmin,
  waitForDoc,
} from './helpers'
import { choose, open, removeAsset } from './support'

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
  for (const section of ['Departments', 'All assets', 'Staff', 'Users']) {
    await page.getByRole('link', { name: section, exact: true }).click()
    await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible({
      timeout: 60_000,
    })
  }
  await page.close()
})

const auth = emulatorAuth()

const table = (page: Page) => page.getByRole('table', { name: 'Departments' })
const rowOf = (page: Page, name: string) =>
  table(page)
    .getByRole('row')
    .filter({ has: page.getByRole('cell', { name, exact: true }) })
/** Columns: Name, Description, Assets, People, Status. */
const cell = (page: Page, name: string, column: 1 | 2 | 3 | 4) =>
  rowOf(page, name).getByRole('cell').nth(column)

async function rowAction(page: Page, name: string, action: string) {
  await page.getByRole('button', { name: `Actions for ${name}`, exact: true }).click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}

/** Text of a stored value that may be a string or a {name, id} map. */
function stored(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (value !== null && typeof value === 'object') {
    const map = value as Record<string, unknown>
    return stored(map.name ?? map.id)
  }
  return ''
}

/** Document ids in `path` that point at a department, by its id or by its name. */
async function idsPointingAt(path: string, id: string, name: string) {
  const snapshot = await db.collection(path).get()
  return snapshot.docs
    .filter((document) => {
      const data = document.data()
      const reference = stored(data.departmentId) || stored(data.department)
      return reference === id || reference.toLowerCase() === name.toLowerCase()
    })
    .map((document) => document.id)
}

/** The names a select offers, read with its list open. */
async function optionsOf(page: Page, label: string | RegExp) {
  await page.getByRole('combobox', { name: label }).click()
  const names = await page.getByRole('option').allInnerTexts()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('option')).toHaveCount(0)
  return names.map((name) => name.trim())
}

/** The form for a new asset, reached the way an administrator gets there. */
async function openAddAsset(page: Page) {
  await open(page, 'All assets')
  await page.getByRole('link', { name: 'Add asset' }).click()
  await expect(page.getByLabel('Asset ID', { exact: true })).toBeVisible()
}

/** A department of this file's own, removed afterwards. */
async function withDepartment(
  id: string,
  data: Record<string, unknown>,
  run: () => Promise<void>,
) {
  const department = db.collection('departments').doc(id)
  const name = typeof data.name === 'string' ? data.name : id
  await department.set({ nameLower: name.toLowerCase(), isActive: true, ...data })
  try {
    await run()
  } finally {
    await department.delete()
  }
}

test.describe('departments', () => {
  test('the Assets and People columns count every record that points at the department (DEPT-05)', async ({
    page,
  }) => {
    const expected: Record<string, { assets: number; people: number }> = {}
    for (const [id, name] of [
      ['dept-fleet', 'Fleet'],
      ['dept-workshop', 'Workshop'],
    ] as const) {
      const people = new Set([
        ...(await idsPointingAt('users', id, name)),
        ...(await idsPointingAt('staff', id, name)),
      ])
      expected[name] = {
        assets: (await idsPointingAt('items', id, name)).length,
        people: people.size,
      }
    }
    // The six Toyota Hilux store "fleet", the name, where the id belongs.
    const byId = await db
      .collection('items')
      .where('departmentId', '==', 'dept-fleet')
      .get()
    expect(expected.Fleet.assets).toBeGreaterThan(byId.size)

    const asset = db.doc('items/qa-c-dept-count-asset')
    const person = db.doc('users/qa-c-dept-count-user')
    const member = db.doc('staff/qa-c-dept-count-staff')
    try {
      await signInAsAdmin(page, accounts.admin.email)
      await open(page, 'Departments')
      for (const name of ['Fleet', 'Workshop']) {
        await expect(cell(page, name, 2)).toHaveText(String(expected[name].assets))
        await expect(cell(page, name, 3)).toHaveText(String(expected[name].people))
      }

      // One more of each kind, two of them by name: the row follows.
      await asset.set({
        assetId: 'QA-C-DEPT-COUNT',
        name: 'QA-C counted van',
        categoryId: 'cat-vehicles',
        departmentId: 'Fleet',
        status: 'active',
      })
      await person.set({
        email: 'qa-c-count@qauto.test',
        displayName: 'QA-C Counted User',
        departmentId: 'dept-fleet',
        isActive: true,
      })
      await member.set({
        displayName: 'QA-C Counted Staff',
        departmentId: 'fleet',
        isActive: true,
      })
      await expect(cell(page, 'Fleet', 2)).toHaveText(String(expected.Fleet.assets + 1))
      await expect(cell(page, 'Fleet', 3)).toHaveText(String(expected.Fleet.people + 2))
      await expect(cell(page, 'Workshop', 2)).toHaveText(String(expected.Workshop.assets))

      // The same number All assets gives for that department.
      await open(page, 'All assets')
      for (const name of ['Fleet', 'Workshop']) {
        const count = expected[name].assets + (name === 'Fleet' ? 1 : 0)
        await choose(page, 'Filter by department', name)
        await expect(
          page.getByText(new RegExp(`^${count} of [\\d,]+ assets$`)),
        ).toBeVisible()
      }

      // And the people are the ones Staff and Users list under it.
      await open(page, 'Staff')
      await expect(
        page
          .getByRole('table', { name: 'Staff' })
          .getByRole('row')
          .filter({ has: page.getByRole('cell', { name: 'Fleet', exact: true }) }),
      ).toHaveCount((await idsPointingAt('staff', 'dept-fleet', 'Fleet')).length)
      await open(page, 'Users')
      await expect(
        page
          .getByRole('table', { name: 'Users' })
          .getByRole('row')
          .filter({ has: page.getByRole('cell', { name: 'Fleet', exact: true }) }),
      ).toHaveCount((await idsPointingAt('users', 'dept-fleet', 'Fleet')).length)
    } finally {
      await Promise.all([asset.delete(), person.delete(), member.delete()])
    }
  })

  test('an inactive department is not offered for new work but stays on its assets (DEPT-10)', async ({
    page,
  }) => {
    const name = 'QA-C Body shop'
    await withDepartment('qa-c-dept-inactive', { name }, async () => {
      await db.doc('items/qa-c-dept-inactive-asset').set({
        assetId: 'QA-C-DEPT-OFF',
        name: 'QA-C spray booth',
        categoryId: 'cat-equipment',
        departmentId: 'qa-c-dept-inactive',
        status: 'active',
      })
      try {
        await signInAsAdmin(page, accounts.admin.email)
        await open(page, 'Departments')
        await rowAction(page, name, 'Mark inactive')
        await expect(page.getByText(`${name} is now inactive.`)).toBeVisible()
        await expect(cell(page, name, 4)).toHaveText('Inactive')
        await expect
          .poll(async () => (await db.doc('departments/qa-c-dept-inactive').get()).data())
          .toMatchObject({ isActive: false })

        // Not offered when adding an asset…
        await openAddAsset(page)
        const offered = await optionsOf(page, 'Department')
        expect(offered).toContain('Workshop')
        expect(offered).not.toContain(name)

        // …nor when assigning several at once.
        await open(page, 'All assets')
        await page.getByLabel('Search assets').fill('QA-C-DEPT-OFF')
        await page.getByRole('checkbox', { name: 'Select QA-C-DEPT-OFF' }).check()
        await page
          .getByRole('region', { name: 'Selected assets' })
          .getByRole('button', { name: 'Assign' })
          .click()
        const dialog = page.getByRole('dialog', { name: 'Assign 1 asset' })
        await expect(dialog).toBeVisible()
        const bulk = await optionsOf(page, 'Department')
        expect(bulk).toContain('Workshop')
        expect(bulk).not.toContain(name)
        await dialog.getByRole('button', { name: 'Cancel' }).click()

        // The asset that already has it still shows it, in the list, on its
        // page and in its edit form.
        await expect(
          page
            .getByRole('table', { name: 'Assets' })
            .getByRole('cell', { name, exact: true }),
        ).toBeVisible()
        await page
          .getByRole('table', { name: 'Assets' })
          .getByRole('cell', { name: 'QA-C-DEPT-OFF', exact: true })
          .click()
        await expect(
          page.getByRole('heading', { name: 'QA-C spray booth' }),
        ).toBeVisible()
        await expect(page.getByText(name, { exact: true })).toBeVisible()
        await page.getByRole('link', { name: 'Edit' }).click()
        await expect(page.getByRole('combobox', { name: 'Department' })).toHaveText(name)
        expect(
          (await db.doc('items/qa-c-dept-inactive-asset').get()).data()?.departmentId,
        ).toBe('qa-c-dept-inactive')
      } finally {
        await removeAsset('qa-c-dept-inactive-asset')
      }
    })
  })
})

test.describe('departments: the finer points', () => {
  test('a department needs a name (DEPT-03)', async ({ page }) => {
    const before = (await db.collection('departments').count().get()).data().count

    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'Departments')
    await page.getByRole('button', { name: 'Add department' }).click()
    const dialog = page.getByRole('dialog', { name: 'Add department' })
    const save = dialog.getByRole('button', { name: 'Add department' })

    await save.click()
    await expect(dialog.getByRole('alert')).toHaveText('Give the department a name.')

    await dialog.getByLabel('Name', { exact: true }).fill('   ')
    await save.click()
    await expect(dialog.getByRole('alert')).toHaveText('Give the department a name.')
    await expect(dialog).toBeVisible()

    await dialog.getByRole('button', { name: 'Cancel' }).click()
    expect((await db.collection('departments').count().get()).data().count).toBe(before)
  })

  test('an inactive department can be marked active again (DEPT-04)', async ({
    page,
  }) => {
    const name = 'QA-C Annex'
    await withDepartment('qa-c-dept-annex', { name, isActive: false }, async () => {
      await signInAsAdmin(page, accounts.admin.email)
      // While inactive it is not offered for a new asset.
      await openAddAsset(page)
      expect(await optionsOf(page, 'Department')).not.toContain(name)

      await open(page, 'Departments')
      await expect(cell(page, name, 4)).toHaveText('Inactive')
      // The seeded inactive department offers the same action.
      await page.getByRole('button', { name: 'Actions for IT', exact: true }).click()
      await expect(page.getByRole('menuitem', { name: 'Mark active' })).toBeVisible()
      await page.keyboard.press('Escape')

      await rowAction(page, name, 'Mark active')
      await expect(page.getByText(`${name} is active again.`)).toBeVisible()
      await expect(cell(page, name, 4)).toHaveText('Active')
      await expect
        .poll(async () => (await db.doc('departments/qa-c-dept-annex').get()).data())
        .toMatchObject({ isActive: true })

      await openAddAsset(page)
      expect(await optionsOf(page, 'Department')).toContain(name)
    })
  })

  test('someone who is both a user and a staff member counts once (DEPT-06)', async ({
    page,
  }) => {
    const email = 'qa-c-both@qauto.test'
    try {
      await signInAsAdmin(page, accounts.admin.email)
      await open(page, 'Departments')
      const before = Number(await cell(page, 'Workshop', 3).innerText())

      await open(page, 'Staff')
      await page.getByRole('button', { name: 'Add staff member' }).click()
      const dialog = page.getByRole('dialog', { name: 'Add staff member' })
      await dialog.getByLabel('Name', { exact: true }).fill('QA-C Both Records')
      await dialog.getByLabel(/^Email/).fill(email)
      await choose(page, 'Department (optional)', 'Workshop')
      await dialog
        .getByRole('checkbox', { name: /Also create a sign-in account/ })
        .check()
      await choose(page, 'Role', 'Viewer')
      await dialog.getByRole('button', { name: 'Add staff member' }).click()
      await expect(page.getByRole('heading', { name: 'Account created' })).toBeVisible()
      await page.getByRole('button', { name: 'Done' }).click()

      // One person, two records with the same id, both in Workshop.
      const account = await auth.getUserByEmail(email)
      const profile = (await db.doc(`users/${account.uid}`).get()).data() ?? {}
      const member = (await db.doc(`staff/${account.uid}`).get()).data() ?? {}
      expect(stored(profile.departmentId) || stored(profile.department)).toBe(
        'dept-workshop',
      )
      expect(member.departmentId).toBe('dept-workshop')

      await open(page, 'Departments')
      await expect(cell(page, 'Workshop', 3)).toHaveText(String(before + 1))
    } finally {
      const made = await auth.getUserByEmail(email).catch(() => null)
      if (made) {
        await auth.deleteUser(made.uid)
        await Promise.all([
          db.doc(`users/${made.uid}`).delete(),
          db.doc(`staff/${made.uid}`).delete(),
        ])
      }
    }
  })

  test('a description can be added and cleared (DEPT-09)', async ({ page }) => {
    const name = 'QA-C Paint shop'
    await withDepartment('qa-c-dept-describe', { name }, async () => {
      const record = db.doc('departments/qa-c-dept-describe')
      await signInAsAdmin(page, accounts.admin.email)
      await open(page, 'Departments')
      await expect(cell(page, name, 1)).toHaveText('—')

      await rowAction(page, name, 'Edit')
      const dialog = page.getByRole('dialog', { name: `Edit ${name}` })
      await dialog.getByLabel(/^Description/).fill('Panels and respray')
      await dialog.getByRole('button', { name: 'Save' }).click()
      await expect(page.getByText(`Saved ${name}.`)).toBeVisible()
      await expect(cell(page, name, 1)).toHaveText('Panels and respray')
      await expect
        .poll(async () => (await record.get()).data()?.description as unknown)
        .toBe('Panels and respray')

      await rowAction(page, name, 'Edit')
      await expect(dialog.getByLabel(/^Description/)).toHaveValue('Panels and respray')
      await dialog.getByLabel(/^Description/).fill('')
      await dialog.getByRole('button', { name: 'Save' }).click()
      await expect(dialog).toHaveCount(0)
      await expect(cell(page, name, 1)).toHaveText('—')
      // Cleared means the field is gone, not stored as empty text.
      await expect
        .poll(async () => 'description' in ((await record.get()).data() ?? {}))
        .toBe(false)
      expect((await record.get()).data()).toMatchObject({ name, isActive: true })
    })
  })

  test('the search box narrows the list (DEPT-11)', async ({ page }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'Departments')
    await expect(rowOf(page, 'Workshop')).toBeVisible()

    const search = page.getByLabel('Search departments')
    await search.fill('fin')
    await expect(rowOf(page, 'Finance')).toBeVisible()
    await expect(table(page)).toHaveAttribute('aria-rowcount', '2')
    await expect(rowOf(page, 'Workshop')).toHaveCount(0)

    // The description is searched too: IT is "Closed in 2024".
    await search.fill('closed in')
    await expect(rowOf(page, 'IT')).toBeVisible()
    await expect(table(page)).toHaveAttribute('aria-rowcount', '2')

    await search.fill('zzzz-nothing')
    await expect(page.getByText('Nothing matches this search')).toBeVisible()
    await expect(page.getByText('Try a different word.')).toBeVisible()
    await expect(table(page)).toHaveAttribute('aria-rowcount', '1')

    await search.fill('')
    await expect(rowOf(page, 'Workshop')).toBeVisible()
    expect((await waitForDoc('departments', 'name', 'Finance')).id).toBe('dept-finance')
  })
})
