// Users, roles and staff, end to end: the portal's forms, the callable Cloud
// Functions and the security rules, on the emulators. Results are checked in
// Firestore and Firebase Auth, not just on screen.
import { expect, test, type Page } from '@playwright/test'

import { FINANCE_PERMISSIONS, OPERATOR_PERMISSIONS } from '../../scripts/seed-data.mjs'
import {
  accounts,
  emulatorAuth,
  emulatorDb,
  emulatorPasswordSignIn,
  PASSWORD,
  signInAsAdmin,
  waitForDoc,
  waitForNoDoc,
} from './helpers'

const db = emulatorDb()
const auth = emulatorAuth()

async function open(page: Page, section: 'Users' | 'Roles' | 'Staff') {
  await signInAsAdmin(page, accounts.admin.email)
  await page.getByRole('link', { name: section, exact: true }).click()
  await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible()
}

async function choose(page: Page, label: string, option: string) {
  await page.getByRole('combobox', { name: label }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

const userDoc = async (uid: string) => (await db.doc(`users/${uid}`).get()).data() ?? {}

test.describe('users', () => {
  test('lists accounts with role and department names', async ({ page }) => {
    await open(page, 'Users')
    const row = page.getByRole('row').filter({ hasText: accounts.operator.email })
    await expect(row.getByRole('cell', { name: 'Operator', exact: true })).toBeVisible()
    await expect(row.getByText('Active')).toBeVisible()
  })

  test('creates an account and shows its temporary password once', async ({ page }) => {
    await open(page, 'Users')
    await page.getByRole('button', { name: 'Add user' }).click()

    // Nothing filled in: the form says what is missing.
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByText('Enter their name.')).toBeVisible()
    await expect(page.getByText('Choose a role.')).toBeVisible()

    await page.getByLabel('Name', { exact: true }).fill('Nora New')
    await page.getByLabel('Email', { exact: true }).fill('Nora.New@qauto.test')
    await choose(page, 'Role', 'Operator')
    await choose(page, 'Department', 'Fleet')
    await page.getByRole('button', { name: 'Create account' }).click()

    await expect(page.getByRole('heading', { name: 'Account created' })).toBeVisible()
    const password = await page.getByTestId('temporary-password').innerText()
    expect(password).toHaveLength(16)
    await page.getByRole('button', { name: 'Done' }).click()

    const row = page.getByRole('row').filter({ hasText: 'nora.new@qauto.test' })
    await expect(row.getByRole('cell', { name: 'Fleet', exact: true })).toBeVisible()

    const record = await auth.getUserByEmail('nora.new@qauto.test')
    const profile = await userDoc(record.uid)
    expect(profile.permissions).toEqual(OPERATOR_PERMISSIONS)
    expect(profile.roleId).toBe('opset')
    expect(profile.departmentId).toBe('dept-fleet')
  })

  test('refuses a second account with the same email', async ({ page }) => {
    await open(page, 'Users')
    await page.getByRole('button', { name: 'Add user' }).click()
    await page.getByLabel('Name', { exact: true }).fill('Copy Cat')
    await page.getByLabel('Email', { exact: true }).fill(accounts.operator.email)
    await choose(page, 'Role', 'Operator')
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByRole('alert')).toHaveText(
      'An account with this email already exists.',
    )
  })

  test('changes a role, name and department', async ({ page }) => {
    await open(page, 'Users')
    const target = accounts.roleTarget
    await page.getByRole('button', { name: `Actions for ${target.displayName}` }).click()
    await page.getByRole('menuitem', { name: 'Edit' }).click()

    await page.getByLabel('Name', { exact: true }).fill('Rana Renamed')
    await choose(page, 'Department', 'Finance')
    await choose(page, 'Role', 'Finance')
    await page.getByRole('button', { name: 'Save' }).click()

    const row = page.getByRole('row').filter({ hasText: target.email })
    await expect(row.getByText('Rana Renamed')).toBeVisible()
    await expect(row.getByRole('cell', { name: 'Finance', exact: true })).toHaveCount(2)

    const profile = await userDoc(target.uid)
    // Both spellings of each field, as the apps read either.
    expect(profile.name).toBe('Rana Renamed')
    expect(profile.displayName).toBe('Rana Renamed')
    expect(profile.department).toBe('dept-finance')
    expect(profile.departmentId).toBe('dept-finance')
    // The role change went through the function: permissions were rewritten.
    expect(profile.roleId).toBe('financeset')
    expect(profile.permissions).toEqual(FINANCE_PERMISSIONS)
  })

  test('disables and re-enables an account', async ({ page }) => {
    await open(page, 'Users')
    const target = accounts.disableTarget
    const row = page.getByRole('row').filter({ hasText: target.email })

    await page.getByRole('button', { name: `Actions for ${target.displayName}` }).click()
    await page.getByRole('menuitem', { name: 'Disable account' }).click()
    await page.getByRole('button', { name: 'Disable account' }).click()
    await expect(row.getByText('Disabled')).toBeVisible()
    expect((await auth.getUser(target.uid)).disabled).toBe(true)
    expect((await userDoc(target.uid)).isDisabled).toBe(true)

    await page.getByRole('button', { name: `Actions for ${target.displayName}` }).click()
    await page.getByRole('menuitem', { name: 'Enable account' }).click()
    await page.getByRole('button', { name: 'Enable account' }).click()
    await expect(row.getByText('Active')).toBeVisible()
    expect((await auth.getUser(target.uid)).disabled).toBe(false)
  })

  test("sets another account's password directly", async ({ page }) => {
    await open(page, 'Users')
    const target = accounts.passwordTarget
    await page.getByRole('button', { name: `Actions for ${target.displayName}` }).click()
    await page.getByRole('menuitem', { name: 'Set password' }).click()
    await page.getByRole('button', { name: 'Set password' }).click()

    await expect(page.getByRole('heading', { name: 'Password updated' })).toBeVisible()
    const password = await page.getByTestId('temporary-password').innerText()
    expect(password).toHaveLength(16)
    await page.getByRole('button', { name: 'Done' }).click()

    expect(await emulatorPasswordSignIn(target.email, PASSWORD)).toBeNull()
    expect(await emulatorPasswordSignIn(target.email, password)).not.toBeNull()
  })

  test('an administrator cannot disable or demote themselves', async ({ page }) => {
    await open(page, 'Users')
    const me = accounts.admin
    await page.getByRole('button', { name: `Actions for ${me.displayName}` }).click()
    await expect(page.getByRole('menuitem', { name: 'Disable account' })).toBeDisabled()
    await expect(page.getByRole('menuitem', { name: 'Set password' })).toBeDisabled()

    await page.getByRole('menuitem', { name: 'Edit' }).click()
    await expect(page.getByRole('combobox', { name: 'Role' })).toBeDisabled()
    await expect(page.getByText('You cannot change your own role.')).toBeVisible()
  })
})

test.describe('roles', () => {
  const viewer = () => userDoc(accounts.viewer.uid)

  test('an edited role reaches the users who already hold it', async ({ page }) => {
    await open(page, 'Roles')
    const card = page.getByRole('listitem', { name: 'Viewer' })
    await expect(card.getByText('Held by 1 user')).toBeVisible()

    await card.getByRole('button', { name: 'Actions for Viewer' }).click()
    await page.getByRole('menuitem', { name: 'Edit' }).click()
    await page.getByRole('checkbox', { name: /^Manage assets/ }).check()
    await page.getByRole('button', { name: 'Save' }).click()

    await expect(page.getByText('applied it to 1 user')).toBeVisible()
    await expect(
      card.getByRole('list', { name: 'Permissions' }).getByText('Manage assets'),
    ).toBeVisible()
    expect((await viewer()).permissions).toEqual(['view_items', 'manage_items'])
  })

  test('flags holders left on old permissions and repairs them', async ({ page }) => {
    await db.doc(`users/${accounts.viewer.uid}`).update({ permissions: ['stale'] })

    await open(page, 'Roles')
    const card = page.getByRole('listitem', { name: 'Viewer' })
    await expect(
      card.getByText('1 user is still on this role’s old permissions.'),
    ).toBeVisible()

    await card.getByRole('button', { name: 'Apply to users' }).click()
    await expect(page.getByText('Applied Viewer to 1 user.')).toBeVisible()
    await expect(card.getByText('still on this role’s old permissions')).toHaveCount(0)
    expect((await viewer()).permissions).not.toContain('stale')
  })

  test('adds a role and deletes it; a role in use cannot be deleted', async ({
    page,
  }) => {
    await open(page, 'Roles')
    await page.getByRole('button', { name: 'Add role' }).click()
    await page.getByLabel('Name', { exact: true }).fill('Auditor')
    await page.getByRole('checkbox', { name: /^View reports/ }).check()
    await page.getByRole('button', { name: 'Create role' }).click()

    const card = page.getByRole('listitem', { name: 'Auditor' })
    await expect(card.getByText('No users hold this role')).toBeVisible()

    // A second role with the same name is refused.
    await page.getByRole('button', { name: 'Add role' }).click()
    await page.getByLabel('Name', { exact: true }).fill('auditor')
    await page.getByRole('button', { name: 'Create role' }).click()
    await expect(page.getByRole('alert')).toContainText('already a role called "Auditor"')
    await page.getByRole('button', { name: 'Cancel' }).click()

    await card.getByRole('button', { name: 'Actions for Auditor' }).click()
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    await page.getByRole('button', { name: 'Delete role' }).click()
    await expect(card).toHaveCount(0)

    await page.getByRole('button', { name: 'Actions for Operator' }).click()
    await expect(page.getByRole('menuitem', { name: 'Delete (in use)' })).toBeDisabled()
  })

  test('an administrator cannot strip admin from their own role', async ({ page }) => {
    await open(page, 'Roles')
    await page.getByRole('button', { name: 'Actions for Admin' }).click()
    await page.getByRole('menuitem', { name: 'Edit' }).click()
    await page.getByRole('checkbox', { name: /^Administrator/ }).uncheck()
    await page.getByRole('checkbox', { name: /^Everything/ }).uncheck()
    await page.getByRole('button', { name: 'Save' }).click()

    await expect(page.getByRole('alert')).toContainText('You hold this role.')
    const role = (await db.doc('permissionSets/adminset').get()).data() ?? {}
    expect(role.permissions).toContain('admin')
  })
})

test.describe('staff', () => {
  test('adds, edits, deactivates and deletes a staff member', async ({ page }) => {
    await open(page, 'Staff')
    await page.getByRole('button', { name: 'Add staff member' }).click()
    await page.getByLabel('Name', { exact: true }).fill('Tariq Temp')
    await choose(page, 'Department', 'Workshop')
    await page.getByRole('button', { name: 'Add staff member' }).last().click()

    const row = page.getByRole('row').filter({ hasText: 'Tariq Temp' })
    await expect(row.getByRole('cell', { name: 'Workshop', exact: true })).toBeVisible()
    await expect(row.getByText('Active')).toBeVisible()

    const created = await waitForDoc('staff', 'displayName', 'Tariq Temp')
    expect(created.data).toMatchObject({
      displayName: 'Tariq Temp',
      departmentId: 'dept-workshop',
      isActive: true,
    })

    await page.getByRole('button', { name: 'Actions for Tariq Temp' }).click()
    await page.getByRole('menuitem', { name: 'Edit' }).click()
    await page.getByLabel(/^Phone/).fill('+974 5555 0101')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(row.getByText('+974 5555 0101')).toBeVisible()

    await page.getByRole('button', { name: 'Actions for Tariq Temp' }).click()
    await page.getByRole('menuitem', { name: 'Mark inactive' }).click()
    await page.getByRole('button', { name: 'Mark inactive' }).click()
    await expect(row.getByText('Inactive')).toBeVisible()
    await waitForDoc(
      'staff',
      'displayName',
      'Tariq Temp',
      (data) => data.isActive === false,
    )

    await page.getByRole('button', { name: 'Actions for Tariq Temp' }).click()
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    await page.getByRole('button', { name: 'Delete staff member' }).click()
    await expect(row).toHaveCount(0)
    await waitForNoDoc('staff', 'displayName', 'Tariq Temp')
  })

  test('can create a sign-in account along with the staff record', async ({ page }) => {
    await open(page, 'Staff')
    await page.getByRole('button', { name: 'Add staff member' }).click()
    await page.getByLabel('Name', { exact: true }).fill('Lina Login')
    await page.getByRole('checkbox', { name: /Also create a sign-in account/ }).check()

    // A sign-in account needs an email and a role.
    await page.getByRole('button', { name: 'Add staff member' }).last().click()
    await expect(
      page.getByText('A sign-in account needs a valid email address.'),
    ).toBeVisible()

    await page.getByLabel('Email', { exact: true }).fill('lina@qauto.test')
    await choose(page, 'Role', 'Operator')
    await page.getByRole('button', { name: 'Add staff member' }).last().click()

    await expect(page.getByRole('heading', { name: 'Account created' })).toBeVisible()
    await page.getByRole('button', { name: 'Done' }).click()

    const row = page.getByRole('row').filter({ hasText: 'Lina Login' })
    await expect(row.getByRole('cell', { name: 'Yes' })).toBeVisible()

    // The staff record and the profile share the account's uid.
    const record = await auth.getUserByEmail('lina@qauto.test')
    expect((await db.doc(`staff/${record.uid}`).get()).data()).toMatchObject({
      displayName: 'Lina Login',
      role: 'opset',
      permissionSetId: 'opset',
    })
    expect((await userDoc(record.uid)).permissions).toEqual(OPERATOR_PERMISSIONS)
  })
})
