// The Roles page. Cases from the QA catalogue (docs/qa/cases.json) that
// people.spec.ts and zz-p0.spec.ts do not already cover. Roles, profiles and
// accounts made here start with "qa-a-" / "QA-A" and are removed again; a
// seeded role or account a test changes is put back as the seed made it.
import { expect, test, type Page } from '@playwright/test'

import { ADMIN_PERMISSIONS, FINANCE_PERMISSIONS } from '../../scripts/seed-data.mjs'
import { accounts, emulatorAuth, emulatorDb, signInAsAdmin, waitForDoc } from './helpers'
import { choose, historyOf, open, secondBrowser, withAsset } from './support'

const db = emulatorDb()
const auth = emulatorAuth()

/** How the page words each permission. */
const PERMISSION_WORDS: Record<string, string> = {
  admin: 'Administrator',
  '*': 'Everything (wildcard)',
  manage_items: 'Manage assets',
  manage_departments: 'Manage departments',
  manage_staff: 'Manage staff',
  view_reports: 'View reports',
  view_items: 'View assets',
  finance: 'Finance',
  edit_financial_fields: 'Edit financial fields',
  edit_asset_number: 'Edit asset number',
}

const OLD_PERMISSIONS = /users? (is|are) still on this role’s old permissions\./

const card = (page: Page, role: string) =>
  page.getByRole('listitem', { name: role, exact: true })
const permissionsOn = (page: Page, role: string) =>
  card(page, role).getByRole('list', { name: 'Permissions' }).getByRole('listitem')

async function openRoles(page: Page) {
  await signInAsAdmin(page, accounts.admin.email)
  await open(page, 'Roles')
  await expect(card(page, 'Admin')).toBeVisible()
}

/**
 * Goes to an address inside the portal the way following a link does: the
 * app stays loaded. (page.goto loads the whole app again, which a test only
 * needs when the case is about a reload or the address bar.)
 */
async function visit(page: Page, path: string) {
  await page.evaluate((to) => window.history.pushState(null, '', to), path)
}

async function openMenu(page: Page, role: string) {
  await card(page, role)
    .getByRole('button', { name: `Actions for ${role}` })
    .click()
}

async function editRole(page: Page, role: string) {
  await openMenu(page, role)
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  const dialog = page.getByRole('dialog', { name: `Edit ${role}` })
  await expect(dialog).toBeVisible()
  return dialog
}

async function openAddRole(page: Page) {
  await page.getByRole('button', { name: 'Add role' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add role' })
  await expect(dialog).toBeVisible()
  return dialog
}

const roleData = async (id: string) =>
  (await db.doc(`permissionSets/${id}`).get()).data() ?? {}

/** The users whose profile points at a role, by its id or (older) its name. */
async function holdersOf(roleId: string) {
  const name = String((await roleData(roleId)).name ?? '')
    .trim()
    .toLowerCase()
  const users = await db.collection('users').get()
  return users.docs.flatMap((row) => {
    const data = row.data()
    const stored = [data.roleId, data.role, data.permissionSetId].find(
      (value) => typeof value === 'string' && value !== '',
    ) as string | undefined
    const reference = stored?.trim() ?? ''
    if (reference === roleId) return [{ id: row.id, byName: false }]
    if (reference !== '' && reference.toLowerCase() === name)
      return [{ id: row.id, byName: true }]
    return []
  })
}

const heldBy = (count: number) =>
  count === 0
    ? 'No users hold this role'
    : `Held by ${count} ${count === 1 ? 'user' : 'users'}`

/** A role of this file's own. */
async function withRole(
  id: string,
  data: { name: string; description?: string; permissions: string[] },
  run: () => Promise<void>,
) {
  const role = db.doc(`permissionSets/${id}`)
  await role.set(data)
  try {
    await run()
  } finally {
    await role.delete()
  }
}

async function removeRolesNamed(name: string) {
  const made = await db.collection('permissionSets').where('name', '==', name).get()
  await Promise.all(made.docs.map((row) => row.ref.delete()))
}

test.describe('the list of roles', () => {
  test('each role shows its permissions and who holds it (ROLE-01)', async ({ page }) => {
    await openRoles(page)
    for (const id of ['adminset', 'financeset', 'opset', 'viewerset']) {
      const role = await roleData(id)
      const name = role.name as string
      const permissions = role.permissions as string[]
      await expect(card(page, name)).toBeVisible()
      // In plain words, never as the stored codes.
      await expect(permissionsOn(page, name)).toHaveText(
        permissions.map((permission) => PERMISSION_WORDS[permission]),
      )
      await expect(card(page, name)).toContainText(heldBy((await holdersOf(id)).length))
      await expect(card(page, name)).toHaveCount(1)
      // Only the role that makes its holders administrators wears the badge.
      await expect(
        card(page, name).getByRole('heading').getByText('Administrator', { exact: true }),
      ).toHaveCount(id === 'adminset' ? 1 : 0)
    }
  })

  test('a role with nobody on it and nothing in it says so, and cannot be applied (ROLE-16, ROLE-17)', async ({
    page,
  }) => {
    try {
      await openRoles(page)
      const dialog = await openAddRole(page)
      await dialog.getByLabel('Name', { exact: true }).fill('QA-A Empty')
      // No permission is ticked.
      await dialog.getByRole('button', { name: 'Create role' }).click()
      await expect(page.getByText('Created the QA-A Empty role.')).toBeVisible()

      const made = card(page, 'QA-A Empty')
      await expect(
        made.getByText('No permissions. Holders cannot use any app.'),
      ).toBeVisible()
      await expect(made.getByText('No users hold this role')).toBeVisible()
      await expect(made.getByRole('list', { name: 'Permissions' })).toHaveCount(0)
      expect((await waitForDoc('permissionSets', 'name', 'QA-A Empty')).data).toEqual({
        name: 'QA-A Empty',
        permissions: [],
      })

      await openMenu(page, 'QA-A Empty')
      await expect(page.getByRole('menuitem', { name: 'Apply to users' })).toBeDisabled()
      // Nobody holds it, so it can be deleted.
      await expect(
        page.getByRole('menuitem', { name: 'Delete', exact: true }),
      ).toBeEnabled()
      await page.keyboard.press('Escape')
    } finally {
      await removeRolesNamed('QA-A Empty')
    }
  })

  test('a role named on a staff record cannot be deleted (ROLE-12)', async ({ page }) => {
    const email = 'qa-a-role12@qauto.test'
    try {
      await openRoles(page)
      const dialog = await openAddRole(page)
      await dialog.getByLabel('Name', { exact: true }).fill('QA-A Temp')
      await dialog.getByRole('checkbox', { name: /^View assets/ }).check()
      await dialog.getByRole('button', { name: 'Create role' }).click()
      await expect(card(page, 'QA-A Temp')).toBeVisible()
      const role = await waitForDoc('permissionSets', 'name', 'QA-A Temp')

      // Someone joins with that role on their staff record and their account…
      await open(page, 'Staff')
      await page.getByRole('button', { name: 'Add staff member' }).click()
      const staffForm = page.getByRole('dialog', { name: 'Add staff member' })
      await staffForm.getByLabel('Name', { exact: true }).fill('QA-A Temp Holder')
      await staffForm
        .getByRole('checkbox', { name: /Also create a sign-in account/ })
        .check()
      await staffForm.getByLabel('Email', { exact: true }).fill(email)
      await choose(page, 'Role', 'QA-A Temp')
      await staffForm.getByRole('button', { name: 'Add staff member' }).click()
      await page
        .getByRole('dialog', { name: 'Account created' })
        .getByRole('button', { name: 'Done' })
        .click()
      const account = await auth.getUserByEmail(email)
      await expect
        .poll(
          async () =>
            (await db.doc(`staff/${account.uid}`).get()).data()?.role as unknown,
        )
        .toBe(role.id)

      // …and is then given another role, on the account only.
      await open(page, 'Users')
      await page
        .getByRole('row')
        .filter({ hasText: email })
        .getByRole('button', { name: /^Actions for/ })
        .click()
      await page.getByRole('menuitem', { name: 'Edit' }).click()
      await choose(page, 'Role', 'Operator')
      await page.getByRole('button', { name: 'Save' }).click()
      await expect
        .poll(
          async () =>
            (await db.doc(`users/${account.uid}`).get()).data()?.roleId as unknown,
        )
        .toBe('opset')

      await open(page, 'Roles')
      const temp = card(page, 'QA-A Temp')
      await expect(temp).toContainText(
        'No users hold this role · named on 1 staff record',
      )
      await openMenu(page, 'QA-A Temp')
      await expect(page.getByRole('menuitem', { name: 'Delete (in use)' })).toBeDisabled()
      await page.keyboard.press('Escape')
      expect((await db.doc(`permissionSets/${role.id}`).get()).exists).toBe(true)
    } finally {
      const account = await auth.getUserByEmail(email).catch(() => null)
      if (account) {
        await auth.deleteUser(account.uid)
        await db.doc(`users/${account.uid}`).delete()
        await db.doc(`staff/${account.uid}`).delete()
      }
      await removeRolesNamed('QA-A Temp')
    }
  })
})

test.describe('adding and editing a role', () => {
  test('a role needs a name that is not taken (ROLE-03)', async ({ page }) => {
    const before = (await db.collection('permissionSets').get()).size
    try {
      await openRoles(page)
      const dialog = await openAddRole(page)
      await dialog.getByRole('button', { name: 'Create role' }).click()
      await expect(dialog.getByRole('alert')).toHaveText('Give the role a name.')

      await dialog.getByLabel('Name', { exact: true }).fill('finance')
      await dialog.getByRole('button', { name: 'Create role' }).click()
      await expect(dialog.getByRole('alert')).toHaveText(
        'There is already a role called "Finance".',
      )
      // Spaces around the name do not get it past the check.
      await dialog.getByLabel('Name', { exact: true }).fill('  FINANCE ')
      await dialog.getByRole('button', { name: 'Create role' }).click()
      await expect(dialog.getByRole('alert')).toHaveText(
        'There is already a role called "Finance".',
      )
      await expect(dialog).toBeVisible()
      await dialog.getByRole('button', { name: 'Cancel' }).click()

      await expect(card(page, 'Finance')).toHaveCount(1)
      expect((await db.collection('permissionSets').get()).size).toBe(before)
    } finally {
      const made = await db.collection('permissionSets').get()
      await Promise.all(
        made.docs
          .filter(
            (row) =>
              row.id !== 'financeset' &&
              String(row.data().name).trim().toLowerCase() === 'finance',
          )
          .map((row) => row.ref.delete()),
      )
    }
  })

  test('add and remove a custom permission (ROLE-04)', async ({ page }) => {
    await withRole(
      'qa-a-role04',
      { name: 'QA-A Custom', permissions: ['view_items'] },
      async () => {
        const stored = async () => (await roleData('qa-a-role04')).permissions as unknown
        await openRoles(page)

        let dialog = await editRole(page, 'QA-A Custom')
        const other = dialog.getByLabel(/^Other permissions/)
        await other.fill('approve_writeoffs')
        await other.press('Enter')
        // Enter adds the permission as a chip; it does not save the role.
        await expect(dialog).toBeVisible()
        await expect(other).toHaveValue('')
        await expect(
          dialog.getByRole('listitem').filter({ hasText: 'approve_writeoffs' }),
        ).toBeVisible()
        expect(await stored()).toEqual(['view_items'])
        await dialog.getByRole('button', { name: 'Save' }).click()
        await expect(page.getByText('Saved the QA-A Custom role.')).toBeVisible()

        await expect(permissionsOn(page, 'QA-A Custom')).toHaveText([
          'View assets',
          'approve_writeoffs',
        ])
        await expect.poll(stored).toEqual(['view_items', 'approve_writeoffs'])

        dialog = await editRole(page, 'QA-A Custom')
        await dialog.getByRole('button', { name: 'Remove approve_writeoffs' }).click()
        await expect(dialog.getByText('approve_writeoffs', { exact: true })).toHaveCount(
          0,
        )
        await dialog.getByRole('button', { name: 'Save' }).click()
        await expect(dialog).toHaveCount(0)

        await expect(permissionsOn(page, 'QA-A Custom')).toHaveText(['View assets'])
        await expect.poll(stored).toEqual(['view_items'])
      },
    )
  })

  test('making a role an administrator role warns first (ROLE-05)', async ({ page }) => {
    const before = await roleData('viewerset')
    const holders = (await holdersOf('viewerset')).length
    expect(holders).toBeGreaterThan(0)
    const warning = `This makes all ${holders} ${holders === 1 ? 'holder' : 'holders'} of this role a full administrator.`

    await openRoles(page)
    const dialog = await editRole(page, 'Viewer')
    await expect(dialog.getByText(warning)).toHaveCount(0)

    await dialog.getByRole('checkbox', { name: /^Administrator/ }).check()
    await expect(dialog.getByText(warning)).toBeVisible()
    // Nothing has been saved by ticking it.
    expect(await roleData('viewerset')).toEqual(before)
    await dialog.getByRole('checkbox', { name: /^Administrator/ }).uncheck()
    await expect(dialog.getByText(warning)).toHaveCount(0)
    // The wildcard makes an administrator just the same.
    await dialog.getByRole('checkbox', { name: /^Everything/ }).check()
    await expect(dialog.getByText(warning)).toBeVisible()

    await dialog.getByRole('button', { name: 'Cancel' }).click()
    await expect(dialog).toHaveCount(0)
    expect(await roleData('viewerset')).toEqual(before)
    await expect(card(page, 'Viewer').getByRole('heading')).toHaveText('Viewer')
  })

  test('a role cannot be renamed while users point at it by name (ROLE-11)', async ({
    page,
  }) => {
    const before = await roleData('adminset')
    const byName = (await holdersOf('adminset')).filter((holder) => holder.byName).length
    // Layla Legacy's profile says "Admin", not the role's id.
    expect(byName).toBeGreaterThan(0)

    await openRoles(page)
    const dialog = await editRole(page, 'Admin')
    await dialog.getByLabel('Name', { exact: true }).fill('Administrators')
    await dialog.getByRole('button', { name: 'Save' }).click()
    await expect(dialog.getByRole('alert')).toHaveText(
      `${byName === 1 ? '1 user points' : `${byName} users point`} at this role by its name. Re-select their role on the Users page before renaming it.`,
    )
    await expect(dialog).toBeVisible()
    await dialog.getByRole('button', { name: 'Cancel' }).click()

    await expect(card(page, 'Admin')).toBeVisible()
    await expect(card(page, 'Administrators')).toHaveCount(0)
    expect(await roleData('adminset')).toEqual(before)
  })

  test("a role's description can be cleared (ROLE-13)", async ({ page }) => {
    await withRole(
      'qa-a-role13',
      {
        name: 'QA-A Described',
        description: 'QA-A words to take away',
        permissions: ['view_items'],
      },
      async () => {
        await openRoles(page)
        const described = card(page, 'QA-A Described')
        await expect(described.getByText('QA-A words to take away')).toBeVisible()

        const dialog = await editRole(page, 'QA-A Described')
        await expect(dialog.getByLabel(/^Description/)).toHaveValue(
          'QA-A words to take away',
        )
        await dialog.getByLabel(/^Description/).fill('')
        await dialog.getByRole('button', { name: 'Save' }).click()
        await expect(page.getByText('Saved the QA-A Described role.')).toBeVisible()
        await expect(described.getByText('QA-A words to take away')).toHaveCount(0)
        // The field is gone from the record, not saved as an empty text.
        await expect
          .poll(() => roleData('qa-a-role13'))
          .toEqual({
            name: 'QA-A Described',
            permissions: ['view_items'],
          })

        await page.reload()
        await expect(described).toBeVisible()
        await expect(described.getByRole('paragraph')).toHaveText([
          'No users hold this role',
        ])
        await expect(page.getByText('QA-A words to take away')).toHaveCount(0)
      },
    )
  })
})

test.describe('applying a role to its users', () => {
  test('"Apply to users" repairs an old-style administrator (ROLE-08)', async ({
    page,
    browser,
    baseURL,
  }) => {
    const legacy = accounts.legacyAdmin
    const profile = db.doc(`users/${legacy.uid}`)
    const before = (await profile.get()).data() ?? {}
    const claims = (await auth.getUser(legacy.uid)).customClaims ?? null
    const theirs = await secondBrowser(browser, baseURL)
    try {
      await withAsset('qa-a-role08', { assetId: 'QA-A-ROLE08' }, async () => {
        await openRoles(page)
        const admin = card(page, 'Admin')
        await expect(admin.getByText(OLD_PERMISSIONS)).toBeVisible()
        await admin.getByRole('button', { name: 'Apply to users' }).click()
        await expect(page.getByText(/^Applied Admin to \d+ users?\.$/)).toBeVisible()
        await expect(admin.getByText(OLD_PERMISSIONS)).toHaveCount(0)

        // Her profile now carries the role's permissions, and she the claim.
        const repaired = (await profile.get()).data() ?? {}
        expect(repaired.permissions).toEqual(ADMIN_PERMISSIONS)
        expect(repaired.role).toBe('Admin')
        expect((await auth.getUser(legacy.uid)).customClaims).toMatchObject({
          admin: true,
        })

        await signInAsAdmin(theirs.page, legacy.email)
        await expect(theirs.page.getByText('Welcome back, Layla.')).toBeVisible()
        await expect(
          theirs.page.getByText('You can browse, but changes will be refused.'),
        ).toHaveCount(0)

        await visit(theirs.page, '/assets/qa-a-role08')
        await theirs.page.getByRole('button', { name: 'Change status' }).click()
        await theirs.page.getByRole('menuitem', { name: 'Retired', exact: true }).click()
        await expect(theirs.page.getByText('Status changed to Retired.')).toBeVisible()
        await expect
          .poll(async () => (await historyOf('qa-a-role08', 'status_update')).length)
          .toBe(1)
        expect(await historyOf('qa-a-role08', 'status_update')).toMatchObject([
          { actorId: legacy.uid, metadata: { status: 'retired' } },
        ])
        // And the list of users, which was refused her before, loads.
        await open(theirs.page, 'Users')
        await expect(
          theirs.page.getByRole('row').filter({ hasText: legacy.email }),
        ).toBeVisible()
      })
    } finally {
      await theirs.context.close()
      await auth.setCustomUserClaims(legacy.uid, claims)
      await profile.set(before)
    }
  })

  test('users linked to a role through the older field are updated too (ROLE-09)', async ({
    page,
  }) => {
    const profile = db.doc('users/qa-a-role09-user')
    await withRole(
      'qa-a-role09',
      { name: 'QA-A Older Field', permissions: ['view_items'] },
      async () => {
        // No roleId and no role: only the older permissionSetId.
        await profile.set({
          email: 'qa-a-role09@qauto.test',
          name: 'QA-A Older Holder',
          displayName: 'QA-A Older Holder',
          permissionSetId: 'qa-a-role09',
          permissions: ['view_items'],
          isActive: true,
          isDisabled: false,
        })
        try {
          await openRoles(page)
          const older = card(page, 'QA-A Older Field')
          await expect(older.getByText('Held by 1 user')).toBeVisible()

          const dialog = await editRole(page, 'QA-A Older Field')
          await expect(dialog).toContainText('1 user holds this role.')
          await dialog.getByRole('checkbox', { name: /^View reports/ }).check()
          await dialog.getByRole('button', { name: 'Save' }).click()
          await expect(
            page.getByText('Saved the QA-A Older Field role and applied it to 1 user.'),
          ).toBeVisible()

          await expect
            .poll(async () => (await profile.get()).data()?.permissions as unknown)
            .toEqual(['view_items', 'view_reports'])
          expect((await profile.get()).data()).toMatchObject({
            permissionSetId: 'qa-a-role09',
            updatedBy: accounts.admin.uid,
          })
          await expect(older.getByText('Held by 1 user')).toBeVisible()
          await expect(older.getByText(OLD_PERMISSIONS)).toHaveCount(0)

          await open(page, 'Users')
          const row = page.getByRole('row').filter({ hasText: 'qa-a-role09@qauto.test' })
          await expect(
            row.getByRole('cell', { name: 'QA-A Older Field', exact: true }),
          ).toBeVisible()
          await expect(row.getByText('Out of date')).toHaveCount(0)
          await expect(row.getByText('Unknown')).toHaveCount(0)
        } finally {
          await profile.delete()
        }
      },
    )
  })
})

test.describe('default roles', () => {
  test('"Create default roles" restores a missing standard role (ROLE-14)', async ({
    page,
  }) => {
    const finance = db.doc('permissionSets/financeset')
    const before = (await finance.get()).data() ?? {}
    const button = page.getByRole('button', { name: 'Create default roles' })
    try {
      await openRoles(page)
      await expect(card(page, 'Finance')).toBeVisible()
      // Admin, Finance and Operator all exist: nothing to create.
      await expect(button).toHaveCount(0)

      // The page follows the roles live, so it needs no reload to notice.
      await finance.delete()
      await expect(card(page, 'Finance')).toHaveCount(0)
      await button.click()
      await expect(page.getByText('Created Finance.', { exact: true })).toBeVisible()

      await expect(button).toHaveCount(0)
      await expect(card(page, 'Finance')).toBeVisible()
      await expect(permissionsOn(page, 'Finance')).toHaveText(
        FINANCE_PERMISSIONS.map((permission) => PERMISSION_WORDS[permission]),
      )
      const made = await waitForDoc('permissionSets', 'name', 'Finance')
      expect(made.data.permissions).toEqual(FINANCE_PERMISSIONS)
      // Only the missing one was created.
      for (const name of ['Admin', 'Operator']) {
        expect(
          (await db.collection('permissionSets').where('name', '==', name).get()).size,
        ).toBe(1)
      }
    } finally {
      await removeRolesNamed('Finance')
      await finance.set(before)
    }
  })
})
