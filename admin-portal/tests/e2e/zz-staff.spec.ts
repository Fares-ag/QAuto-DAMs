// The Staff page, and what the rest of the portal does with staff records.
// Cases from the QA catalogue (docs/qa/cases.json) that people.spec.ts does
// not already cover. Records made here start with "qa-a-" / "QA-A" and are
// removed again; the seeded staff a test changes are put back.
import { expect, test, type Locator, type Page } from '@playwright/test'

import { OPERATOR_PERMISSIONS } from '../../scripts/seed-data.mjs'
import {
  accounts,
  emulatorAuth,
  emulatorDb,
  signInAsAdmin,
  waitForDoc,
  waitForNoDoc,
} from './helpers'
import { choose, open, withAsset } from './support'

const db = emulatorDb()
const auth = emulatorAuth()

const LOCKS_OUT =
  'This also blocks their sign-in account: an inactive staff record locks the account out of every app.'
const ACCOUNT_KEPT =
  'Their sign-in account is not deleted. Disable it on the Users page if they should no longer sign in.'
const EMAIL_HINT =
  'A contact address only. If they have a sign-in account, changing this does not change the email they sign in with.'

const table = (page: Page) => page.getByRole('table', { name: 'Staff' })
/** The rows that hold a person (not the header). */
const staffRows = (page: Page) =>
  table(page)
    .getByRole('row')
    .filter({ has: page.getByRole('cell') })
const rowOf = (page: Page, name: string) => staffRows(page).filter({ hasText: name })

/**
 * Goes to an address inside the portal the way following a link does: the
 * app stays loaded. (page.goto loads the whole app again, which a test only
 * needs when the case is about a reload or the address bar.)
 */
async function visit(page: Page, path: string) {
  await page.evaluate((to) => window.history.pushState(null, '', to), path)
}

async function openStaff(page: Page) {
  await signInAsAdmin(page, accounts.admin.email)
  await open(page, 'Staff')
  await expect(rowOf(page, 'Ahmed Khan')).toBeVisible()
}

async function chooseAction(page: Page, name: string, action: string) {
  await page.getByRole('button', { name: `Actions for ${name}` }).click()
  await page.getByRole('menuitem', { name: action, exact: true }).click()
}

async function openAddStaff(page: Page) {
  await page.getByRole('button', { name: 'Add staff member' }).click()
  const dialog = page.getByRole('dialog', { name: 'Add staff member' })
  await expect(dialog).toBeVisible()
  return dialog
}

/** A staff record of this file's own. */
async function withStaff(
  id: string,
  data: Record<string, unknown>,
  run: () => Promise<void>,
) {
  const record = db.doc(`staff/${id}`)
  await record.set({ isActive: true, ...data })
  try {
    await run()
  } finally {
    await record.delete()
  }
}

/** A staff member who also has a sign-in profile: the two share an id. */
async function withStaffLogin(id: string, name: string, run: () => Promise<void>) {
  const profile = db.doc(`users/${id}`)
  await profile.set({
    email: `${id}@qauto.test`,
    name,
    displayName: name,
    roleId: 'opset',
    role: 'opset',
    permissions: OPERATOR_PERMISSIONS,
    isActive: true,
    isDisabled: false,
  })
  try {
    await withStaff(
      id,
      {
        displayName: name,
        email: `${id}@qauto.test`,
        role: 'opset',
        permissionSetId: 'opset',
      },
      run,
    )
  } finally {
    await profile.delete()
  }
}

/** Whether a button is filled with red, as a person would see it. */
const isRed = (button: Locator) =>
  button.evaluate((element) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const context = canvas.getContext('2d')
    if (context === null) return false
    context.fillStyle = getComputedStyle(element).backgroundColor
    context.fillRect(0, 0, 1, 1)
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data
    return red > 150 && red > green * 1.8 && red > blue * 1.8
  })

/** The names offered by a dropdown that is open. */
const offered = (page: Page) => page.getByRole('listbox').getByRole('option')

test.describe('the list', () => {
  test('search staff, kept in the address (STAFF-03)', async ({ page }) => {
    await openStaff(page)
    const search = page.getByLabel('Search staff')
    await search.fill('sara')
    await expect(rowOf(page, 'Ahmed Khan')).toHaveCount(0)
    await expect(rowOf(page, 'Sara Ali')).toBeVisible()
    for (const row of await staffRows(page).allInnerTexts()) expect(row).toMatch(/sara/i)
    await expect(page).toHaveURL(/\/staff\?q=sara$/)

    await page.reload()
    await expect(search).toHaveValue('sara')
    await expect(rowOf(page, 'Sara Ali')).toBeVisible()
    await expect(rowOf(page, 'Ahmed Khan')).toHaveCount(0)

    await search.fill('zzzz-nothing')
    await expect(page.getByText('No staff match this search')).toBeVisible()
    await expect(rowOf(page, 'Sara Ali')).toHaveCount(0)
  })

  test('a department stored by name on a staff record is recognised (STAFF-13)', async ({
    page,
  }) => {
    await withStaff(
      'qa-a-staff13',
      { displayName: 'QA-A Named Department', departmentId: 'Fleet' },
      async () => {
        await openStaff(page)
        await expect(
          rowOf(page, 'QA-A Named Department').getByRole('cell', {
            name: 'Fleet',
            exact: true,
          }),
        ).toBeVisible()

        await chooseAction(page, 'QA-A Named Department', 'Edit')
        const dialog = page.getByRole('dialog', { name: 'Edit staff member' })
        await expect(dialog.getByRole('combobox', { name: /^Department/ })).toHaveText(
          'Fleet',
        )
        await dialog.getByRole('button', { name: 'Cancel' }).click()
      },
    )
  })

  test('clearing the phone removes it (STAFF-15)', async ({ page }) => {
    await withStaff('qa-a-staff15', { displayName: 'QA-A Phone Owner' }, async () => {
      const stored = async () => (await db.doc('staff/qa-a-staff15').get()).data() ?? {}
      await openStaff(page)
      const phone = rowOf(page, 'QA-A Phone Owner').getByRole('cell').nth(3)
      await expect(phone).toHaveText('—')

      await chooseAction(page, 'QA-A Phone Owner', 'Edit')
      const dialog = page.getByRole('dialog', { name: 'Edit staff member' })
      await dialog.getByLabel(/^Phone/).fill('+974 5555 0199')
      await dialog.getByRole('button', { name: 'Save' }).click()
      await expect(phone).toHaveText('+974 5555 0199')
      await expect
        .poll(async () => (await stored()).phoneNumber as unknown)
        .toBe('+974 5555 0199')

      await chooseAction(page, 'QA-A Phone Owner', 'Edit')
      await expect(dialog.getByLabel(/^Phone/)).toHaveValue('+974 5555 0199')
      await dialog.getByLabel(/^Phone/).fill('')
      await dialog.getByRole('button', { name: 'Save' }).click()
      await expect(phone).toHaveText('—')
      // Gone from the record, not kept as an empty text.
      await expect.poll(async () => 'phoneNumber' in (await stored())).toBe(false)
    })
  })
})

test.describe('the staff form', () => {
  test('checks name, email and role (STAFF-08)', async ({ page }) => {
    const email = 'qa-a-staff08@qauto.test'
    await openStaff(page)
    const dialog = await openAddStaff(page)
    const save = dialog.getByRole('button', { name: 'Add staff member' })

    await save.click()
    await expect(dialog.getByText('Enter their name.')).toBeVisible()

    await dialog.getByLabel('Name', { exact: true }).fill('QA-A Form Checks')
    await dialog.getByLabel(/^Email/).fill('nope')
    await save.click()
    await expect(
      dialog.getByText('Enter a valid email address, or leave it empty.'),
    ).toBeVisible()
    await expect(dialog.getByText('Enter their name.')).toHaveCount(0)

    await dialog.getByLabel(/^Email/).fill('')
    await dialog.getByRole('checkbox', { name: /Also create a sign-in account/ }).check()
    await save.click()
    await expect(
      dialog.getByText('A sign-in account needs a valid email address.'),
    ).toBeVisible()

    await dialog.getByLabel(/^Email/).fill(email)
    await save.click()
    await expect(dialog.getByText('Choose a role.')).toBeVisible()
    await expect(
      dialog.getByText('A sign-in account needs a valid email address.'),
    ).toHaveCount(0)
    await expect(dialog.getByRole('alert')).toHaveCount(1)

    // None of the refused attempts added anyone.
    await expect(dialog).toBeVisible()
    expect(
      (await db.collection('staff').where('displayName', '==', 'QA-A Form Checks').get())
        .size,
    ).toBe(0)
    expect(await auth.getUserByEmail(email).catch(() => null)).toBeNull()
    await dialog.getByRole('button', { name: 'Cancel' }).click()
  })

  test('a sign-in account with an email already in use is refused (STAFF-09)', async ({
    page,
  }) => {
    const taken = accounts.operator
    const named = () =>
      db.collection('staff').where('displayName', '==', 'QA-A Taken Email').get()
    try {
      await openStaff(page)
      const people = await staffRows(page).count()
      const dialog = await openAddStaff(page)
      await dialog.getByLabel('Name', { exact: true }).fill('QA-A Taken Email')
      await dialog
        .getByRole('checkbox', { name: /Also create a sign-in account/ })
        .check()
      await dialog.getByLabel(/^Email/).fill(taken.email)
      await choose(page, 'Role', 'Viewer')
      await dialog.getByRole('button', { name: 'Add staff member' }).click()

      await expect(dialog.getByRole('alert')).toHaveText(
        'An account with this email already exists.',
      )
      await expect(dialog).toBeVisible()
      await expect(page.getByRole('dialog', { name: 'Account created' })).toHaveCount(0)
      // No staff record, and the account that has the email is untouched.
      expect((await named()).size).toBe(0)
      expect((await db.doc(`staff/${taken.uid}`).get()).exists).toBe(false)
      expect((await auth.getUserByEmail(taken.email)).uid).toBe(taken.uid)
      expect((await db.doc(`users/${taken.uid}`).get()).data()?.roleId).toBe('opset')

      await dialog.getByRole('button', { name: 'Cancel' }).click()
      await expect(staffRows(page)).toHaveCount(people)
    } finally {
      await Promise.all((await named()).docs.map((row) => row.ref.delete()))
    }
  })

  test('editing a staff email says it does not change the sign-in email (STAFF-14)', async ({
    page,
  }) => {
    await withStaffLogin('qa-a-staff14', 'QA-A Email Hint', async () => {
      await openStaff(page)
      await expect(
        rowOf(page, 'QA-A Email Hint').getByRole('cell', { name: 'Yes', exact: true }),
      ).toBeVisible()

      await chooseAction(page, 'QA-A Email Hint', 'Edit')
      const edit = page.getByRole('dialog', { name: 'Edit staff member' })
      await expect(edit.getByLabel(/^Email/)).toHaveValue('qa-a-staff14@qauto.test')
      await expect(edit.getByText(EMAIL_HINT)).toBeVisible()
      await edit.getByRole('button', { name: 'Cancel' }).click()
      await expect(edit).toHaveCount(0)

      // It is about editing: someone being added has no sign-in email yet.
      const add = await openAddStaff(page)
      await expect(add.getByText(EMAIL_HINT)).toHaveCount(0)
      await add.getByRole('button', { name: 'Cancel' }).click()
    })
  })
})

test.describe('active and inactive', () => {
  test('mark an inactive staff member active again (STAFF-04)', async ({ page }) => {
    const yusuf = db.doc('staff/staff-yusuf')
    const before = (await yusuf.get()).data() ?? {}
    expect(before.isActive).toBe(false)
    try {
      await withAsset('qa-a-staff04', { assetId: 'QA-A-STAFF04' }, async () => {
        await openStaff(page)
        await expect(rowOf(page, 'Yusuf Noor').getByText('Inactive')).toBeVisible()
        await chooseAction(page, 'Yusuf Noor', 'Mark active')
        const dialog = page.getByRole('alertdialog', { name: 'Mark Yusuf Noor active?' })
        await expect(dialog).toContainText('They can be assigned assets again.')
        await dialog.getByRole('button', { name: 'Mark active' }).click()

        await expect(page.getByText('Yusuf Noor is active again.')).toBeVisible()
        await expect(
          rowOf(page, 'Yusuf Noor').getByText('Active', { exact: true }),
        ).toBeVisible()
        await expect
          .poll(async () => (await yusuf.get()).data()?.isActive as unknown)
          .toBe(true)

        // He is offered again, both when handing an asset over and when
        // assigning one.
        await visit(page, '/assets/qa-a-staff04')
        await page.getByRole('button', { name: 'Check out' }).click()
        await page.getByRole('combobox', { name: 'Handed to' }).click()
        await expect(offered(page).filter({ hasText: 'Yusuf Noor' })).toHaveCount(1)
        await page.keyboard.press('Escape')
        await page.getByRole('button', { name: 'Cancel' }).click()

        await page.getByRole('link', { name: 'Edit' }).click()
        await page.getByRole('combobox', { name: /^Assigned to/ }).click()
        await expect(offered(page).filter({ hasText: 'Yusuf Noor' })).toHaveCount(1)
        await page.keyboard.press('Escape')
        await page.getByRole('button', { name: 'Cancel' }).click()
      })
    } finally {
      await yusuf.set(before)
    }
  })

  test('marking someone with a sign-in account inactive warns that it locks them out (STAFF-05)', async ({
    page,
  }) => {
    await withStaffLogin('qa-a-staff05', 'QA-A Login Holder', async () => {
      await openStaff(page)
      await chooseAction(page, 'QA-A Login Holder', 'Mark inactive')
      const dialog = page.getByRole('alertdialog', {
        name: 'Mark QA-A Login Holder inactive?',
      })
      await expect(dialog).toContainText(
        'They stop appearing when assigning assets. Their record and history are kept.',
      )
      // The extra warning, in bold.
      const warning = dialog.getByRole('strong')
      await expect(warning).toHaveText(LOCKS_OUT)
      expect(
        Number(await warning.evaluate((element) => getComputedStyle(element).fontWeight)),
      ).toBeGreaterThanOrEqual(600)
      // And the button that goes ahead is red.
      const confirm = dialog.getByRole('button', { name: 'Mark inactive' })
      expect(await isRed(confirm)).toBe(true)

      await dialog.getByRole('button', { name: 'Cancel' }).click()
      await expect(dialog).toHaveCount(0)
      expect((await db.doc('staff/qa-a-staff05').get()).data()?.isActive).toBe(true)

      // Someone without a sign-in account gets neither.
      await chooseAction(page, 'Ahmed Khan', 'Mark inactive')
      const plain = page.getByRole('alertdialog', { name: 'Mark Ahmed Khan inactive?' })
      await expect(plain).toContainText('They stop appearing when assigning assets.')
      await expect(plain.getByText(LOCKS_OUT)).toHaveCount(0)
      expect(await isRed(plain.getByRole('button', { name: 'Mark inactive' }))).toBe(
        false,
      )
      await plain.getByRole('button', { name: 'Cancel' }).click()
      expect((await db.doc('staff/staff-ahmed').get()).data()?.isActive).toBe(true)
    })
  })

  test('inactive staff are not offered when assigning or checking out (STAFF-10)', async ({
    page,
  }) => {
    expect((await db.doc('staff/staff-yusuf').get()).data()?.isActive).toBe(false)
    await withAsset('qa-a-staff10a', { assetId: 'QA-A-STAFF10A' }, () =>
      withAsset(
        'qa-a-staff10b',
        { assetId: 'QA-A-STAFF10B', assignedTo: 'staff-yusuf' },
        async () => {
          await signInAsAdmin(page, accounts.admin.email)

          // Assigning: the edit form of an asset nobody has.
          await visit(page, '/assets/qa-a-staff10a/edit')
          const assignedTo = page.getByRole('combobox', { name: /^Assigned to/ })
          await assignedTo.click()
          await expect(offered(page).filter({ hasText: 'Ahmed Khan' })).toHaveCount(1)
          await expect(offered(page).filter({ hasText: 'Sara Ali' })).toHaveCount(1)
          await expect(offered(page).filter({ hasText: 'Yusuf Noor' })).toHaveCount(0)
          await page.keyboard.press('Escape')
          await page.getByRole('button', { name: 'Cancel' }).click()

          // Checking out.
          await page.getByRole('button', { name: 'Check out' }).click()
          await page.getByRole('combobox', { name: 'Handed to' }).click()
          await expect(offered(page).filter({ hasText: 'Ahmed Khan' })).toHaveCount(1)
          await expect(offered(page).filter({ hasText: 'Yusuf Noor' })).toHaveCount(0)
          await page.keyboard.press('Escape')
          await page.getByRole('button', { name: 'Cancel' }).click()

          // An asset he already has still says so, on its page and in its form.
          await visit(page, '/assets/qa-a-staff10b')
          await expect(page.getByText('Yusuf Noor', { exact: true })).toBeVisible()
          await page.getByRole('link', { name: 'Edit' }).click()
          await expect(assignedTo).toHaveText('Yusuf Noor')
          await page.getByRole('button', { name: 'Cancel' }).click()
        },
      ),
    )
  })
})

test.describe('deleting', () => {
  test('deleting someone with a sign-in account says the account is kept (STAFF-07)', async ({
    page,
  }) => {
    await withStaffLogin('qa-a-staff07', 'QA-A Account Kept', async () => {
      await openStaff(page)
      await chooseAction(page, 'QA-A Account Kept', 'Delete')
      const dialog = page.getByRole('alertdialog', { name: 'Delete QA-A Account Kept?' })
      await expect(dialog.getByRole('strong')).toHaveText(ACCOUNT_KEPT)
      await dialog.getByRole('button', { name: 'Cancel' }).click()
      await expect(dialog).toHaveCount(0)
      expect((await db.doc('staff/qa-a-staff07').get()).exists).toBe(true)

      // Someone without a sign-in account: nothing to say about one.
      await chooseAction(page, 'Ahmed Khan', 'Delete')
      const plain = page.getByRole('alertdialog', { name: 'Delete Ahmed Khan?' })
      await expect(plain).toContainText('Their staff record is removed.')
      await expect(plain.getByText(ACCOUNT_KEPT)).toHaveCount(0)
      await plain.getByRole('button', { name: 'Cancel' }).click()
      expect((await db.doc('staff/staff-ahmed').get()).exists).toBe(true)

      // Going ahead removes the staff record and leaves the account's profile.
      await chooseAction(page, 'QA-A Account Kept', 'Delete')
      await dialog.getByRole('button', { name: 'Delete staff member' }).click()
      await expect(page.getByText('Removed QA-A Account Kept from staff.')).toBeVisible()
      await waitForNoDoc('staff', 'displayName', 'QA-A Account Kept')
      expect((await db.doc('users/qa-a-staff07').get()).exists).toBe(true)
    })
  })

  test("assets keep showing a deleted staff member's reference (STAFF-11)", async ({
    page,
  }) => {
    await withStaff('qa-a-staff11', { displayName: 'QA-A Leaver' }, () =>
      withAsset(
        'qa-a-staff11-asset',
        { assetId: 'QA-A-STAFF11', assignedTo: 'qa-a-staff11' },
        async () => {
          await signInAsAdmin(page, accounts.admin.email)
          await visit(page, '/assets/qa-a-staff11-asset')
          await expect(page.getByText('QA-A Leaver', { exact: true })).toBeVisible()

          await open(page, 'Staff')
          await chooseAction(page, 'QA-A Leaver', 'Delete')
          const dialog = page.getByRole('alertdialog', { name: 'Delete QA-A Leaver?' })
          await expect(dialog).toContainText(
            'Assets assigned to them keep showing the stored reference until they are reassigned.',
          )
          await dialog.getByRole('button', { name: 'Delete staff member' }).click()
          await expect(page.getByText('Removed QA-A Leaver from staff.')).toBeVisible()
          await expect(rowOf(page, 'QA-A Leaver')).toHaveCount(0)
          await waitForNoDoc('staff', 'displayName', 'QA-A Leaver')

          // The asset still points at them; nothing rewrote it.
          expect(
            (await waitForDoc('items', 'assetId', 'QA-A-STAFF11')).data.assignedTo,
          ).toBe('qa-a-staff11')
          await visit(page, '/assets/qa-a-staff11-asset')
          await expect(page.getByText('qa-a-staff11', { exact: true })).toBeVisible()
          await page.getByRole('link', { name: 'Edit' }).click()
          await expect(page.getByRole('combobox', { name: /^Assigned to/ })).toHaveText(
            'qa-a-staff11 (not found)',
          )
          await page.getByRole('button', { name: 'Cancel' }).click()
        },
      ),
    )
  })
})
