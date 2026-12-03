// The Users page. Cases from the QA catalogue (docs/qa/cases.json) that
// people.spec.ts and zz-p0.spec.ts do not already cover. Accounts and
// profiles made here start with "qa-a-" and are removed again.
import { expect, test, type Page } from '@playwright/test'

import {
  accounts,
  emulatorAuth,
  emulatorDb,
  emulatorPasswordSignIn,
  PASSWORD,
  signIn,
  signInAsAdmin,
} from './helpers'
import { choose, open, secondBrowser } from './support'

const db = emulatorDb()
const auth = emulatorAuth()

const table = (page: Page) => page.getByRole('table', { name: 'Users' })
/** The rows that hold a user (not the header). */
const userRows = (page: Page) =>
  table(page)
    .getByRole('row')
    .filter({ has: page.getByRole('cell') })
const rowOf = (page: Page, email: string) => userRows(page).filter({ hasText: email })

async function openUsers(page: Page, email = accounts.admin.email) {
  await signInAsAdmin(page, email)
  await open(page, 'Users')
}

async function openMenu(page: Page, email: string) {
  await rowOf(page, email)
    .getByRole('button', { name: /^Actions for/ })
    .click()
}

async function openAddUser(page: Page) {
  await page.getByRole('button', { name: 'Add user' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add user' })
  await expect(dialog).toBeVisible()
  return dialog
}

const authUser = (email: string) => auth.getUserByEmail(email).catch(() => null)

/** Removes an account a test made, with its profile. */
async function removeAccount(email: string) {
  const made = await authUser(email)
  if (made === null) return
  await auth.deleteUser(made.uid)
  await db.doc(`users/${made.uid}`).delete()
}

/** A profile of this file's own (no sign-in account behind it). */
async function withProfile(
  id: string,
  data: Record<string, unknown>,
  run: () => Promise<void>,
) {
  const profile = db.doc(`users/${id}`)
  await profile.set({ isActive: true, isDisabled: false, permissions: [], ...data })
  try {
    await run()
  } finally {
    await profile.delete()
  }
}

/** The password reset emails the Auth emulator has "sent" to an address. */
async function resetEmailsFor(email: string) {
  const host = process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099'
  const response = await fetch(`http://${host}/emulator/v1/projects/demo-qa/oobCodes`)
  const body = (await response.json()) as {
    oobCodes?: { email: string; requestType: string }[]
  }
  return (body.oobCodes ?? []).filter(
    (code) => code.email === email && code.requestType === 'PASSWORD_RESET',
  ).length
}

test.describe('the list', () => {
  /** Every user listed has the word somewhere in their row. */
  async function everyRowHas(page: Page, word: RegExp) {
    const rows = await userRows(page).allInnerTexts()
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) expect(row).toMatch(word)
  }

  test('search by name, email, department or role (USER-02)', async ({ page }) => {
    await withProfile(
      'qa-a-user02',
      {
        email: 'qa-a-user02@qauto.test',
        name: 'QA-A Searchable',
        displayName: 'QA-A Searchable',
        department: 'dept-fleet',
        departmentId: 'dept-fleet',
        roleId: 'viewerset',
        role: 'viewerset',
      },
      async () => {
        await openUsers(page)
        const search = page.getByLabel('Search users')
        await expect(rowOf(page, accounts.admin.email)).toBeVisible()

        // By name and by email.
        await search.fill('rana')
        await expect(rowOf(page, accounts.admin.email)).toHaveCount(0)
        await expect(rowOf(page, accounts.roleTarget.email)).toBeVisible()
        await everyRowHas(page, /rana/i)

        // By department: nobody is called Fleet.
        await search.fill('fleet')
        await expect(rowOf(page, 'qa-a-user02@qauto.test')).toBeVisible()
        await expect(rowOf(page, accounts.admin.email)).toHaveCount(0)
        await everyRowHas(page, /fleet/i)

        // By role, and (for Fatima Finance) by name.
        await search.fill('Finance')
        await expect(rowOf(page, accounts.finance.email)).toBeVisible()
        await expect(rowOf(page, accounts.admin.email)).toHaveCount(0)
        await expect(rowOf(page, 'qa-a-user02@qauto.test')).toHaveCount(0)
        await everyRowHas(page, /finance/i)
      },
    )
  })

  test('a search is kept in the address and survives a reload (USER-02)', async ({
    page,
  }) => {
    await openUsers(page)
    const search = page.getByLabel('Search users')
    await search.fill('rana')
    await expect(page).toHaveURL(/\/users\?q=rana$/)
    await search.fill('Finance')
    await expect(page).toHaveURL(/\/users\?q=Finance$/)
    await expect(rowOf(page, accounts.admin.email)).toHaveCount(0)

    await page.reload()
    await expect(search).toHaveValue('Finance')
    await expect(rowOf(page, accounts.finance.email)).toBeVisible()
    await expect(rowOf(page, accounts.admin.email)).toHaveCount(0)
    await everyRowHas(page, /finance/i)
    await expect(page).toHaveURL(/\/users\?q=Finance$/)
  })

  test('a search with no match explains itself (USER-03)', async ({ page }) => {
    await openUsers(page)
    await expect(rowOf(page, accounts.admin.email)).toBeVisible()
    await page.getByLabel('Search users').fill('zzzz-nothing')
    await expect(page.getByText('No users match this search')).toBeVisible()
    await expect(page.getByText('Try a different name or email.')).toBeVisible()
    await expect(rowOf(page, accounts.admin.email)).toHaveCount(0)
  })

  test('your own row is marked, and every column sorts (USER-04)', async ({ page }) => {
    await openUsers(page)
    const mine = rowOf(page, accounts.admin.email)
    await expect(mine.getByText('You', { exact: true })).toBeVisible()
    // Nobody else is marked.
    await expect(table(page).getByText('You', { exact: true })).toHaveCount(1)
    // The list starts with the one profile cached at sign-in; wait for the rest.
    await expect.poll(() => userRows(page).count()).toBeGreaterThan(5)

    // What a column holds, top to bottom, without the chips beside a value.
    const column = async (index: number) =>
      (
        await userRows(page).evaluateAll(
          (rows, at) => rows.map((row) => row.children[at]?.textContent ?? ''),
          index,
        )
      ).map((value) =>
        value
          .replace(/(You|Out of date|Unknown)$/, '')
          .trim()
          .toLowerCase(),
      )
    const inOrder = (values: string[], direction: 1 | -1) =>
      values.every(
        (value, index) =>
          index === 0 ||
          (direction === 1 ? values[index - 1] <= value : values[index - 1] >= value),
      )

    for (const [index, name] of [
      'Name',
      'Email',
      'Department',
      'Role',
      'Status',
    ].entries()) {
      const header = table(page).getByRole('columnheader', { name, exact: true })
      await header.getByRole('button', { name, exact: true }).click()
      await expect(header).toHaveAttribute('aria-sort', 'ascending')
      const ascending = await column(index)
      expect(ascending.length).toBeGreaterThan(5)
      expect(inOrder(ascending, 1), `${name}, A to Z: ${ascending.join(' | ')}`).toBe(
        true,
      )

      await header.getByRole('button', { name, exact: true }).click()
      await expect(header).toHaveAttribute('aria-sort', 'descending')
      const descending = await column(index)
      expect(inOrder(descending, -1), `${name}, Z to A: ${descending.join(' | ')}`).toBe(
        true,
      )
      // Only one column is sorted at a time.
      await expect(
        table(page).locator('[aria-sort="ascending"], [aria-sort="descending"]'),
      ).toHaveCount(1)
    }
  })

  test('a user on an old copy of their role is marked "Out of date" (USER-22)', async ({
    page,
  }) => {
    await openUsers(page)
    const row = rowOf(page, accounts.legacyAdmin.email)
    await expect(row.getByText('Admin', { exact: true })).toBeVisible()
    const chip = row.getByText('Out of date', { exact: true })
    await expect(chip).toBeVisible()
    await expect(chip).toHaveAttribute(
      'title',
      'The role was edited after it was given to this user. Open Roles and apply it.',
    )
    // An administrator whose copy is current has no chip.
    await expect(
      rowOf(page, accounts.secondAdmin.email).getByText('Out of date'),
    ).toHaveCount(0)
  })

  test('a user whose role no longer exists is marked "Unknown" (USER-23)', async ({
    page,
  }) => {
    await withProfile(
      'qa-a-user23',
      {
        email: 'qa-a-user23@qauto.test',
        name: 'QA-A Ghost Role',
        displayName: 'QA-A Ghost Role',
        roleId: 'ghost',
        role: 'ghost',
      },
      async () => {
        await openUsers(page)
        const row = rowOf(page, 'qa-a-user23@qauto.test')
        await expect(row.getByText('ghost', { exact: true })).toBeVisible()
        const chip = row.getByText('Unknown', { exact: true })
        await expect(chip).toBeVisible()
        await expect(chip).toHaveAttribute('title', 'This value does not match any role')

        await openMenu(page, 'qa-a-user23@qauto.test')
        await page.getByRole('menuitem', { name: 'Edit' }).click()
        const dialog = page.getByRole('dialog', { name: 'Edit user' })
        await expect(
          dialog.getByText(
            'Currently “ghost”, which is not one of the roles. Choose one to replace it.',
          ),
        ).toBeVisible()
        // No role is pre-selected for them.
        await expect(dialog.getByRole('combobox', { name: 'Role' })).toHaveText(
          'Choose a role',
        )
        await dialog.getByRole('button', { name: 'Cancel' }).click()
      },
    )
  })

  test('an account with no name still shows something useful (USER-31)', async ({
    page,
  }) => {
    await withProfile(
      'qa-a-user31',
      { email: 'qa-a-user31@qauto.test', roleId: 'opset', role: 'opset' },
      async () => {
        await openUsers(page)
        const row = rowOf(page, 'qa-a-user31@qauto.test')
        await expect(row.getByRole('cell').first()).toHaveText('qa-a-user31@qauto.test')
        await expect(table(page).getByText('qa-a-user31', { exact: true })).toHaveCount(0)

        // The row menu is named for them and opens.
        await page
          .getByRole('button', { name: 'Actions for qa-a-user31@qauto.test' })
          .click()
        await page.getByRole('menuitem', { name: 'Edit' }).click()
        const dialog = page.getByRole('dialog', { name: 'Edit user' })
        await expect(dialog.getByText('qa-a-user31@qauto.test')).toBeVisible()
        await dialog.getByRole('button', { name: 'Cancel' }).click()
      },
    )
  })

  test('an old-style administrator sees why Users cannot load (USER-32)', async ({
    page,
  }) => {
    await openUsers(page, accounts.legacyAdmin.email)
    await expect(
      page.getByText('You can browse, but changes will be refused.'),
    ).toBeVisible()
    const failure = page
      .getByRole('alert')
      .filter({ hasText: 'Could not load the users.' })
    await expect(failure).toBeVisible()
    await expect(failure.getByRole('button', { name: 'Try again' })).toBeVisible()
    // Not a table that reads as if there were no users at all. (It lists
    // the one profile they may read, their own.)
    await expect(page.getByText('No users yet')).toHaveCount(0)
    await expect(page.getByText('No users match this search')).toHaveCount(0)
    // Nobody else's row has leaked through.
    await expect(rowOf(page, accounts.admin.email)).toHaveCount(0)

    // Trying again is refused again, and still says so.
    await failure.getByRole('button', { name: 'Try again' }).click()
    await expect(failure).toBeVisible()
    await expect(rowOf(page, accounts.admin.email)).toHaveCount(0)
  })
})

test.describe('adding a user', () => {
  test('create an account with a password you choose (USER-06)', async ({
    page,
    browser,
    baseURL,
  }) => {
    const email = 'qa-a-user06@qauto.test'
    const theirs = await secondBrowser(browser, baseURL)
    try {
      await openUsers(page)
      const dialog = await openAddUser(page)
      await dialog.getByLabel('Name', { exact: true }).fill('QA-A Chosen Password')
      await dialog.getByLabel('Email', { exact: true }).fill(email)
      await choose(page, 'Role', 'Admin')
      await dialog.getByLabel(/^Password/).fill('Chosen-Pass-1')
      await dialog.getByRole('button', { name: 'Create account' }).click()

      const result = page.getByRole('dialog', { name: 'Account created' })
      await expect(result).toBeVisible()
      await expect(
        result.getByText('They sign in with the password you set.'),
      ).toBeVisible()
      await expect(result).toContainText(email)
      // No generated password, and the chosen one is not repeated either.
      await expect(page.getByTestId('temporary-password')).toHaveCount(0)
      await expect(result.getByRole('button', { name: /^Cop/ })).toHaveCount(0)
      await expect(result).not.toContainText('Chosen-Pass-1')
      await result.getByRole('button', { name: 'Done' }).click()
      await expect(rowOf(page, email)).toBeVisible()

      const made = await auth.getUserByEmail(email)
      expect(made.customClaims).toMatchObject({ admin: true })
      expect((await db.doc(`users/${made.uid}`).get()).data()).toMatchObject({
        email,
        displayName: 'QA-A Chosen Password',
        roleId: 'adminset',
        createdBy: accounts.admin.uid,
      })

      await theirs.page.goto('/')
      await signIn(theirs.page, email, 'Chosen-Pass-1')
      await expect(theirs.page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
      await expect(theirs.page.getByText('Welcome back, QA-A.')).toBeVisible()
    } finally {
      await theirs.context.close()
      await removeAccount(email)
    }
  })

  test('a short password is refused (USER-08)', async ({ page }) => {
    const email = 'qa-a-user08@qauto.test'
    try {
      await openUsers(page)
      const dialog = await openAddUser(page)
      await dialog.getByLabel('Name', { exact: true }).fill('QA-A Short Password')
      await dialog.getByLabel('Email', { exact: true }).fill(email)
      await choose(page, 'Role', 'Viewer')
      const password = dialog.getByLabel(/^Password/)
      await password.fill('short')
      await dialog.getByRole('button', { name: 'Create account' }).click()

      await expect(dialog.getByText('Use at least 8 characters.')).toBeVisible()
      await expect(password).toHaveAttribute('aria-invalid', 'true')
      // It is the only complaint, and the form stays open on it.
      await expect(dialog.getByRole('alert')).toHaveCount(1)
      await expect(page.getByRole('dialog', { name: 'Account created' })).toHaveCount(0)
      expect(await authUser(email)).toBeNull()
      expect((await db.collection('users').where('email', '==', email).get()).size).toBe(
        0,
      )
      await dialog.getByRole('button', { name: 'Cancel' }).click()
    } finally {
      await removeAccount(email)
    }
  })

  test('name, email and role are required (USER-09)', async ({ page }) => {
    const email = 'qa-a-user09@qauto.test'
    try {
      await openUsers(page)
      const dialog = await openAddUser(page)
      await dialog.getByRole('button', { name: 'Create account' }).click()
      const name = dialog.getByText('Enter their name.')
      const address = dialog.getByText('Enter a valid email address.')
      const role = dialog.getByText('Choose a role.')
      await expect(name).toBeVisible()
      await expect(address).toBeVisible()
      await expect(role).toBeVisible()

      // Each message goes as its field is put right, and only then.
      await dialog.getByLabel('Name', { exact: true }).fill('QA-A Required Fields')
      await expect(name).toHaveCount(0)
      await expect(address).toBeVisible()
      await expect(role).toBeVisible()

      await dialog.getByLabel('Email', { exact: true }).fill('not-an-email')
      await dialog.getByRole('button', { name: 'Create account' }).click()
      await expect(address).toBeVisible()
      await dialog.getByLabel('Email', { exact: true }).fill(email)
      await expect(address).toHaveCount(0)
      await expect(role).toBeVisible()

      await choose(page, 'Role', 'Viewer')
      await expect(role).toHaveCount(0)
      await expect(dialog.getByRole('alert')).toHaveCount(0)

      // Nothing was created by the refused attempts.
      expect(await authUser(email)).toBeNull()
      await dialog.getByRole('button', { name: 'Cancel' }).click()
    } finally {
      await removeAccount(email)
    }
  })

  test('only active departments are offered for a new user (USER-12)', async ({
    page,
  }) => {
    await openUsers(page)
    const dialog = await openAddUser(page)
    await dialog.getByRole('combobox', { name: /^Department/ }).click()
    const options = page.getByRole('listbox').getByRole('option')
    await expect(options.first()).toHaveText('No department')
    for (const department of ['Workshop', 'Fleet', 'Finance']) {
      await expect(options.filter({ hasText: department })).toHaveCount(1)
    }
    // IT is inactive in the seed.
    expect((await db.doc('departments/dept-it').get()).data()?.isActive).toBe(false)
    await expect(page.getByRole('option', { name: 'IT', exact: true })).toHaveCount(0)

    // Every department offered is an active one.
    const active = (await db.collection('departments').get()).docs
      .filter((row) => row.data().isActive !== false)
      .map((row) => row.data().name as string)
    const offered = (await options.allInnerTexts()).filter(
      (option) => option !== 'No department',
    )
    expect([...offered].sort()).toEqual([...active].sort())
    await page.keyboard.press('Escape')
    await dialog.getByRole('button', { name: 'Cancel' }).click()
  })

  test('"Copy" copies the temporary password (USER-13)', async ({ page, context }) => {
    const email = 'qa-a-user13@qauto.test'
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    try {
      await openUsers(page)
      const dialog = await openAddUser(page)
      await dialog.getByLabel('Name', { exact: true }).fill('QA-A Copy Password')
      await dialog.getByLabel('Email', { exact: true }).fill(email)
      await choose(page, 'Role', 'Viewer')
      await dialog.getByRole('button', { name: 'Create account' }).click()

      const result = page.getByRole('dialog', { name: 'Account created' })
      const password = await page.getByTestId('temporary-password').innerText()
      expect(password).toHaveLength(16)
      await result.getByRole('button', { name: 'Copy', exact: true }).click()
      await expect(result.getByRole('button', { name: 'Copied' })).toBeVisible()
      await expect(result.getByRole('button', { name: 'Copy', exact: true })).toHaveCount(
        0,
      )
      await result.getByRole('button', { name: 'Done' }).click()

      // Pasted into a text field, it is the password that was shown.
      const field = page.getByLabel('Search users')
      await field.focus()
      await page.keyboard.press('Control+v')
      await expect(field).toHaveValue(password)
      // And it is the account's password.
      expect(await emulatorPasswordSignIn(email, password)).not.toBeNull()
    } finally {
      await removeAccount(email)
    }
  })
})

test.describe('editing a user', () => {
  test('saving an edit with no changes just closes (USER-17)', async ({ page }) => {
    const target = accounts.operator
    const profile = db.doc(`users/${target.uid}`)
    const before = await profile.get()

    await openUsers(page)
    await openMenu(page, target.email)
    await page.getByRole('menuitem', { name: 'Edit' }).click()
    const dialog = page.getByRole('dialog', { name: 'Edit user' })
    await expect(dialog.getByLabel('Name', { exact: true })).toHaveValue(
      before.data()?.name as string,
    )
    await dialog.getByRole('button', { name: 'Save' }).click()

    await expect(dialog).toHaveCount(0)
    await expect(page.getByText(/^Saved /)).toHaveCount(0)
    await expect(page.getByRole('alert')).toHaveCount(0)
    // The profile was not written to at all.
    const after = await profile.get()
    expect(after.updateTime?.isEqual(before.updateTime!)).toBe(true)
    expect(after.data()).toEqual(before.data())
  })

  test('the email cannot be changed after the account is created (USER-19)', async ({
    page,
  }) => {
    const target = accounts.operator
    await openUsers(page)
    await openMenu(page, target.email)
    await page.getByRole('menuitem', { name: 'Edit' }).click()
    const dialog = page.getByRole('dialog', { name: 'Edit user' })
    // Shown under the title, as text.
    await expect(dialog.getByText(target.email, { exact: true })).toBeVisible()
    // The only thing to type in is the name.
    await expect(dialog.getByRole('textbox')).toHaveCount(1)
    await expect(dialog.getByRole('textbox')).toHaveAccessibleName('Name')
    await expect(dialog.getByLabel(/email/i)).toHaveCount(0)
    await dialog.getByRole('button', { name: 'Cancel' }).click()
  })
})

test.describe('passwords', () => {
  test("set another account's password to one you choose (USER-25)", async ({
    page,
    browser,
    baseURL,
  }) => {
    const target = accounts.passwordTarget
    // Earlier tests may have left it with a password nobody knows.
    await auth.updateUser(target.uid, { password: PASSWORD })
    const theirs = await secondBrowser(browser, baseURL)
    try {
      await openUsers(page)
      await openMenu(page, target.email)
      await page.getByRole('menuitem', { name: 'Set password' }).click()
      const dialog = page.getByRole('dialog', { name: 'Set password' })
      await dialog.getByLabel(/^New password/).fill('Chosen-Pass-2')
      await dialog.getByRole('button', { name: 'Set password' }).click()

      const result = page.getByRole('dialog', { name: 'Password updated' })
      await expect(
        result.getByText('They sign in with the password you set.'),
      ).toBeVisible()
      await expect(page.getByTestId('temporary-password')).toHaveCount(0)
      await result.getByRole('button', { name: 'Done' }).click()

      // The new password works: they are an operator, so the portal gets as
      // far as telling them it is not for them.
      await theirs.page.goto('/')
      await signIn(theirs.page, target.email, 'Chosen-Pass-2')
      await expect(
        theirs.page.getByRole('heading', { name: 'No access to the Admin portal' }),
      ).toBeVisible()
      await expect(theirs.page.getByText(`${target.email} is not set up`)).toBeVisible()
      await theirs.page.getByRole('button', { name: 'Sign out' }).click()
      await expect(theirs.page.getByRole('heading', { name: 'Sign in' })).toBeVisible()

      // The old one does not.
      await signIn(theirs.page, target.email, PASSWORD)
      await expect(theirs.page.getByRole('alert')).toHaveText(
        'Incorrect email or password.',
      )
      expect(await emulatorPasswordSignIn(target.email, PASSWORD)).toBeNull()
    } finally {
      await theirs.context.close()
      await auth.updateUser(target.uid, { password: PASSWORD })
    }
  })

  test('send a password reset email (USER-28)', async ({ page }) => {
    const target = accounts.operator
    const before = await resetEmailsFor(target.email)

    await openUsers(page)
    await page.getByRole('button', { name: `Actions for ${target.displayName}` }).click()
    await page.getByRole('menuitem', { name: 'Send password reset email' }).click()
    await expect(
      page.getByText(`Password reset email sent to ${target.email}.`),
    ).toBeVisible()
    // The emulator keeps the email instead of sending it.
    await expect.poll(() => resetEmailsFor(target.email)).toBe(before + 1)
    // Asking for a reset changes nothing about the account itself.
    expect(await emulatorPasswordSignIn(target.email, PASSWORD)).not.toBeNull()
  })
})

test.describe('disabling', () => {
  test('the disable and enable dialogs explain the effect (USER-30)', async ({
    page,
  }) => {
    const active = accounts.disableTarget
    const disabled = accounts.disabled
    await openUsers(page)

    await openMenu(page, active.email)
    await page.getByRole('menuitem', { name: 'Disable account' }).click()
    const disable = page.getByRole('alertdialog', {
      name: `Disable ${active.displayName}?`,
    })
    await expect(disable).toContainText(
      'They are signed out everywhere and cannot sign in to any app until the account is enabled again. Nothing is deleted.',
    )
    await expect(disable.getByRole('button', { name: 'Disable account' })).toBeVisible()
    await disable.getByRole('button', { name: 'Cancel' }).click()
    await expect(disable).toHaveCount(0)
    await expect(
      rowOf(page, active.email).getByText('Active', { exact: true }),
    ).toBeVisible()
    expect((await auth.getUser(active.uid)).disabled).toBe(false)
    expect((await db.doc(`users/${active.uid}`).get()).data()?.isDisabled).toBe(false)

    await openMenu(page, disabled.email)
    await page.getByRole('menuitem', { name: 'Enable account' }).click()
    const enable = page.getByRole('alertdialog', {
      name: `Enable ${disabled.displayName}?`,
    })
    await expect(enable).toContainText(
      'They will be able to sign in again with the role they had.',
    )
    await expect(enable.getByRole('button', { name: 'Enable account' })).toBeVisible()
    await enable.getByRole('button', { name: 'Cancel' }).click()
    await expect(enable).toHaveCount(0)
    await expect(
      rowOf(page, disabled.email).getByText('Disabled', { exact: true }),
    ).toBeVisible()
    expect((await auth.getUser(disabled.uid)).disabled).toBe(true)
    expect((await db.doc(`users/${disabled.uid}`).get()).data()?.isDisabled).toBe(true)
  })
})
