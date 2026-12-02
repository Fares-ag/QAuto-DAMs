// Regression tests for the bugs the QA pass found (docs/QA-PLAN.md). Each
// one failed before its fix. They put back whatever they change, because the
// specs that run after this one count on the seeded data.
import { expect, test, type Page } from '@playwright/test'

import { accounts, emulatorDb, signInAsAdmin, waitForDoc } from './helpers'

const db = emulatorDb()

async function open(page: Page, section: string) {
  await signInAsAdmin(page, accounts.admin.email)
  await page.getByRole('link', { name: section, exact: true }).click()
  await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible()
}

async function openAsset(page: Page, assetId: string) {
  await open(page, 'All assets')
  await page.getByLabel('Search assets').fill(assetId)
  await page
    .getByRole('table', { name: 'Assets' })
    .getByRole('cell', { name: assetId, exact: true })
    .click()
  await expect(page.getByText(assetId, { exact: true }).first()).toBeVisible()
}

test.describe('people', () => {
  test('an administrator cannot mark their own staff record inactive', async ({
    page,
  }) => {
    // An inactive staff record locks its sign-in account out of every app,
    // so doing this to yourself would be a lockout with no way back in.
    const me = accounts.admin
    const mine = db.doc(`staff/${me.uid}`)
    await mine.set({ displayName: me.displayName, email: me.email, isActive: true })
    try {
      await open(page, 'Staff')
      const row = page.getByRole('row').filter({ hasText: me.displayName })
      await expect(row.getByText('You', { exact: true })).toBeVisible()
      await page.getByRole('button', { name: `Actions for ${me.displayName}` }).click()
      await expect(page.getByRole('menuitem', { name: 'Mark inactive' })).toBeDisabled()
      // Everyone else can still be marked inactive.
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'Actions for Ahmed Khan' }).click()
      await expect(page.getByRole('menuitem', { name: 'Mark inactive' })).toBeEnabled()
      expect((await mine.get()).data()?.isActive).toBe(true)
    } finally {
      await mine.delete()
    }
  })

  test('a staff record with no display name shows a name, not its code', async ({
    page,
  }) => {
    // Records made outside the apps: the name under "name", the department
    // by its name.
    const record = db.doc('staff/qa-unnamed-staff')
    await record.set({
      name: 'Huda Saleh',
      email: 'huda@qauto.test',
      department: 'Fleet',
    })
    try {
      await open(page, 'Staff')
      const row = page.getByRole('row').filter({ hasText: 'Huda Saleh' })
      await expect(row.getByRole('cell', { name: 'Fleet', exact: true })).toBeVisible()
      await expect(page.getByText('qa-unnamed-staff')).toHaveCount(0)
    } finally {
      await record.delete()
    }
  })

  test('a password is measured without the spaces around it', async ({ page }) => {
    // The server trims it, so " abcdefg" would be stored as seven characters.
    await open(page, 'Users')
    await page.getByRole('button', { name: 'Add user' }).click()
    await page.getByLabel('Name', { exact: true }).fill('Padded Password')
    await page.getByLabel('Email').fill('padded@qauto.test')
    await page.getByRole('combobox', { name: 'Role' }).click()
    await page.getByRole('option', { name: 'Viewer', exact: true }).click()
    await page.getByLabel(/^Password/).fill(' abcdefg')
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByText('Use at least 8 characters.')).toBeVisible()
    const made = await db
      .collection('users')
      .where('email', '==', 'padded@qauto.test')
      .get()
    expect(made.size).toBe(0)
  })

  test('a generated password stays on screen until "Done"', async ({ page }) => {
    // It is shown once and cannot be looked up again, so a stray Escape or a
    // click outside must not throw it away.
    await open(page, 'Users')
    const target = accounts.passwordTarget
    await page.getByRole('button', { name: `Actions for ${target.displayName}` }).click()
    await page.getByRole('menuitem', { name: 'Set password' }).click()
    await page.getByRole('button', { name: 'Set password' }).click()

    const shown = page.getByTestId('temporary-password')
    await expect(shown).toBeVisible()
    await page.keyboard.press('Escape')
    await page.mouse.click(5, 5)
    await expect(shown).toBeVisible()
    await page.getByRole('button', { name: 'Done' }).click()
    await expect(shown).toHaveCount(0)
  })
})

test.describe('organisation', () => {
  test('renaming a department takes along the records that stored its name', async ({
    page,
  }) => {
    // Old and imported records hold the department's *name* where its id
    // belongs. They used to lose the department the moment it was renamed.
    const department = db.collection('departments').doc('qa-rename-dept')
    const asset = db.collection('items').doc('qa-rename-asset')
    const person = db.collection('staff').doc('qa-rename-staff')
    await department.set({ name: 'Tyre bay', nameLower: 'tyre bay', isActive: true })
    await asset.set({
      assetId: 'QA-RENAME-1',
      name: 'Wheel balancer',
      department: 'Tyre bay',
      categoryId: 'cat-equipment',
      status: 'active',
    })
    await person.set({
      displayName: 'Nadia Tyres',
      departmentId: 'tyre bay',
      isActive: true,
    })
    try {
      await open(page, 'Departments')
      const row = page.getByRole('row').filter({ hasText: 'Tyre bay' })
      await expect(row.getByRole('cell', { name: '1', exact: true })).toHaveCount(2)

      await page.getByRole('button', { name: 'Actions for Tyre bay' }).click()
      await page.getByRole('menuitem', { name: 'Edit' }).click()
      await page.getByLabel('Name', { exact: true }).fill('Tyre centre')
      await page.getByRole('button', { name: 'Save' }).click()
      await expect(page.getByText(/2 records that used the old name/)).toBeVisible()

      // Still one asset and one person after the rename.
      const renamed = page.getByRole('row').filter({ hasText: 'Tyre centre' })
      await expect(renamed.getByRole('cell', { name: '1', exact: true })).toHaveCount(2)

      await expect
        .poll(async () => (await asset.get()).data()?.departmentId as unknown)
        .toBe(department.id)
      expect((await person.get()).data()?.departmentId).toBe(department.id)
      // An asset never changes without a history row.
      const history = await db.collection('history').where('itemId', '==', asset.id).get()
      expect(history.docs.map((row) => row.data())).toMatchObject([
        { action: 'update', metadata: { fields: ['departmentId'] } },
      ])
    } finally {
      const history = await db.collection('history').where('itemId', '==', asset.id).get()
      await Promise.all([
        ...history.docs.map((row) => row.ref.delete()),
        asset.delete(),
        person.delete(),
        department.delete(),
      ])
    }
  })
})

test.describe('assets', () => {
  test('saving an edit does not undo a change made elsewhere meanwhile', async ({
    page,
  }) => {
    const { id } = await waitForDoc('items', 'assetId', 'QA-2025-0033')
    const asset = db.doc(`items/${id}`)
    const before = (await asset.get()).data() ?? {}
    try {
      await openAsset(page, 'QA-2025-0033')
      await page.getByRole('link', { name: 'Edit' }).click()
      await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible()

      // Somebody else (the Operator app, another admin) edits a field this
      // form has open but does not touch.
      await asset.update({ description: 'Moved to bay 4 by the workshop' })

      await page.getByLabel('Name', { exact: true }).fill('Edited in the portal')
      await page.getByRole('button', { name: 'Save changes' }).click()
      await expect(
        page.getByRole('heading', { name: 'Edited in the portal' }),
      ).toBeVisible()

      await expect
        .poll(async () => (await asset.get()).data()?.name as unknown)
        .toBe('Edited in the portal')
      expect((await asset.get()).data()?.description).toBe(
        'Moved to bay 4 by the workshop',
      )
    } finally {
      const history = await db.collection('history').where('itemId', '==', id).get()
      await Promise.all(history.docs.map((row) => row.ref.delete()))
      await asset.set(before)
    }
  })

  test('leaving a changed form asks first', async ({ page }) => {
    await openAsset(page, 'QA-2025-0034')
    await page.getByRole('link', { name: 'Edit' }).click()
    const name = page.getByLabel('Name', { exact: true })
    await name.fill('Half-typed change')

    await page.getByRole('link', { name: 'Dashboard' }).click()
    const question = page.getByRole('alertdialog', { name: 'Leave without saving?' })
    await expect(question).toBeVisible()
    await question.getByRole('button', { name: 'Cancel' }).click()
    await expect(name).toHaveValue('Half-typed change')

    await page.getByRole('link', { name: 'Dashboard' }).click()
    await question.getByRole('button', { name: 'Leave' }).click()
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
    // Nothing was saved.
    const stored = await waitForDoc('items', 'assetId', 'QA-2025-0034')
    expect(stored.data.name).not.toBe('Half-typed change')
  })

  test('an asset with no name is not offered its code as a name', async ({ page }) => {
    await openAsset(page, 'NO-NAME-1')
    await page.getByRole('link', { name: 'Edit' }).click()
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByRole('alert')).toContainText('Name is required.')
  })

  test('buttons act only on selected rows that are still on screen', async ({ page }) => {
    await open(page, 'All assets')
    await page.getByLabel('Search assets').fill('QA-2025-000')
    await page.getByRole('checkbox', { name: 'Select QA-2025-0003' }).check()
    await page.getByRole('checkbox', { name: 'Select QA-2025-0004' }).check()
    const bar = page.getByRole('region', { name: 'Selected assets' })
    await expect(bar).toContainText('2 assets selected')

    // Narrow the list so only one of them is left.
    await page.getByLabel('Search assets').fill('QA-2025-0003')
    await expect(bar).toContainText('1 asset selected')
    // And so neither is: no bar, nothing to act on by mistake.
    await page.getByLabel('Search assets').fill('Toyota')
    await expect(bar).toHaveCount(0)
  })

  test('a row opens from the keyboard', async ({ page }) => {
    await open(page, 'All assets')
    await page.getByLabel('Search assets').fill('QA-2025-0007')
    const row = page
      .getByRole('table', { name: 'Assets' })
      .getByRole('row')
      .filter({ hasText: 'QA-2025-0007' })
    await row.focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/\/assets\/[^/?]+$/)
    await expect(page.getByText('QA-2025-0007', { exact: true }).first()).toBeVisible()

    // The activity tabs move with the arrow keys.
    await page.getByRole('tab', { name: 'History' }).focus()
    await page.keyboard.press('ArrowRight')
    await expect(page.getByRole('tab', { name: 'Comments' })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await expect(page.getByRole('tabpanel')).toBeVisible()
  })

  test('a legacy "available" status reads as Active everywhere on the page', async ({
    page,
  }) => {
    await openAsset(page, 'OLD-001')
    await expect(page.getByText('available', { exact: true })).toHaveCount(0)
  })

  test('a reject reason is not carried over to the next asset', async ({ page }) => {
    await open(page, 'Approvals')
    await page.getByRole('button', { name: 'Reject Pickup truck 3' }).click()
    await page.getByLabel(/^Reason/).fill('Wrong department')
    await page.getByRole('button', { name: 'Cancel' }).click()

    await page.getByRole('button', { name: 'Reject Hydraulic lift 4' }).click()
    await expect(page.getByLabel(/^Reason/)).toHaveValue('')
    await page.getByRole('button', { name: 'Cancel' }).click()
    // Nothing was decided.
    await expect(
      page.getByRole('row').filter({ hasText: 'Pickup truck 3' }),
    ).toBeVisible()
  })
})
