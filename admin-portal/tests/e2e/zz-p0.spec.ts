// The P0 cases of the QA catalogue (docs/qa/cases.json) that had no browser
// test, and the four issues that were still open after the first QA pass.
// The file name keeps it last: several of these change shared records
// (accounts, the approvals queue), and each puts back what it changed.
import { crc32 } from 'node:zlib'

import { expect, test, type Browser, type Page } from '@playwright/test'

import { ADMIN_PERMISSIONS } from '../../scripts/seed-data.mjs'
import {
  accounts,
  emulatorAuth,
  emulatorDb,
  signIn,
  signInAsAdmin,
  statValue,
  waitForDoc,
} from './helpers'

const db = emulatorDb()
const auth = emulatorAuth()

async function open(page: Page, section: string) {
  await page.getByRole('link', { name: section, exact: true }).click()
  await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible()
}

async function choose(page: Page, label: string, option: string) {
  await page.getByRole('combobox', { name: label, exact: true }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

/** A second browser, as another person at another desk. */
async function secondBrowser(browser: Browser, baseURL: string | undefined) {
  const context = await browser.newContext({ baseURL })
  return { context, page: await context.newPage() }
}

async function historyOf(itemId: string, action?: string) {
  const snapshot = await db.collection('history').where('itemId', '==', itemId).get()
  return snapshot.docs
    .map((document) => document.data())
    .filter((row) => action === undefined || row.action === action)
}

/** An asset of this file's own, removed with its history afterwards. */
async function withAsset(
  id: string,
  data: Record<string, unknown>,
  run: () => Promise<void>,
) {
  const asset = db.collection('items').doc(id)
  await asset.set({
    name: `P0 ${id}`,
    categoryId: 'cat-equipment',
    departmentId: 'dept-workshop',
    status: 'active',
    isAvailable: true,
    ...data,
  })
  try {
    await run()
  } finally {
    await removeAsset(id)
  }
}

async function removeAsset(id: string) {
  const history = await db.collection('history').where('itemId', '==', id).get()
  await Promise.all([
    ...history.docs.map((row) => row.ref.delete()),
    db.collection('items').doc(id).delete(),
  ])
}

/** Puts an account back to being an enabled administrator. */
async function restoreAdmin(uid: string) {
  await auth.updateUser(uid, { disabled: false })
  await auth.setCustomUserClaims(uid, { admin: true })
  await db.doc(`users/${uid}`).set(
    {
      roleId: 'adminset',
      role: 'adminset',
      permissions: ADMIN_PERMISSIONS,
      isDisabled: false,
      isActive: true,
    },
    { merge: true },
  )
}

// ── a minimal .xlsx, so the import can be tested with a real workbook ──────

function zip(files: Record<string, string>): Buffer {
  const local: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const [name, text] of Object.entries(files)) {
    const nameBytes = Buffer.from(name)
    const data = Buffer.from(text)
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt32LE(crc32(data), 14)
    header.writeUInt32LE(data.length, 18)
    header.writeUInt32LE(data.length, 22)
    header.writeUInt16LE(nameBytes.length, 26)
    local.push(header, nameBytes, data)

    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(20, 4)
    entry.writeUInt16LE(20, 6)
    entry.writeUInt32LE(crc32(data), 16)
    entry.writeUInt32LE(data.length, 20)
    entry.writeUInt32LE(data.length, 24)
    entry.writeUInt16LE(nameBytes.length, 28)
    entry.writeUInt32LE(offset, 42)
    central.push(entry, nameBytes)
    offset += header.length + nameBytes.length + data.length
  }
  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(files).length, 8)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, directory, end])
}

function workbook(rows: (string | number)[][]): Buffer {
  const column = (index: number) => String.fromCharCode(65 + index)
  const cell = (value: string | number, ref: string) =>
    typeof value === 'number'
      ? `<c r="${ref}"><v>${value}</v></c>`
      : `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`
  const sheet = rows
    .map(
      (row, r) =>
        `<row r="${r + 1}">${row.map((value, c) => cell(value, `${column(c)}${r + 1}`)).join('')}</row>`,
    )
    .join('')
  const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const pkg = 'http://schemas.openxmlformats.org/package/2006'
  return zip({
    '[Content_Types].xml': `${xml}<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
    '_rels/.rels': `${xml}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${xml}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Vehicles" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${xml}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `${xml}<worksheet xmlns="${main}"><sheetData>${sheet}</sheetData></worksheet>`,
  })
}

// ───────────────────────────────────────────────────────────────────────────

test.describe('access changes reach an open session', () => {
  const target = accounts.secondAdmin

  test('removing administrator access ends access to the portal (AUTH-32)', async ({
    page,
    browser,
    baseURL,
  }) => {
    const theirs = await secondBrowser(browser, baseURL)
    try {
      await signInAsAdmin(theirs.page, target.email)

      await signInAsAdmin(page, accounts.admin.email)
      await open(page, 'Users')
      await page
        .getByRole('button', { name: `Actions for ${target.displayName}` })
        .click()
      await page.getByRole('menuitem', { name: 'Edit' }).click()
      await choose(page, 'Role', 'Operator')
      await page.getByRole('button', { name: 'Save' }).click()

      // No reload in the other browser: it is moved out on its own.
      await expect(
        theirs.page.getByRole('heading', { name: 'No access to the Admin portal' }),
      ).toBeVisible({ timeout: 20_000 })
    } finally {
      await theirs.context.close()
      await restoreAdmin(target.uid)
    }
  })

  test('disabling an administrator ends their open session (AUTH-31)', async ({
    page,
    browser,
    baseURL,
  }) => {
    const theirs = await secondBrowser(browser, baseURL)
    try {
      await signInAsAdmin(theirs.page, target.email)

      await signInAsAdmin(page, accounts.admin.email)
      await open(page, 'Users')
      await page
        .getByRole('button', { name: `Actions for ${target.displayName}` })
        .click()
      await page.getByRole('menuitem', { name: 'Disable account' }).click()
      await page.getByRole('button', { name: 'Disable account' }).click()

      await expect(theirs.page.getByRole('heading', { name: 'Sign in' })).toBeVisible({
        timeout: 20_000,
      })
      await expect(
        theirs.page.getByText(
          'This account has been disabled. Contact your administrator.',
        ),
      ).toBeVisible()
    } finally {
      await theirs.context.close()
      await restoreAdmin(target.uid)
    }
  })
})

test.describe('users', () => {
  test('a new operator account is kept out of the portal (USER-11)', async ({
    page,
    browser,
    baseURL,
  }) => {
    const email = 'p0.operator@qauto.test'
    const theirs = await secondBrowser(browser, baseURL)
    try {
      await signInAsAdmin(page, accounts.admin.email)
      await open(page, 'Users')
      await page.getByRole('button', { name: 'Add user' }).click()
      await page.getByLabel('Name', { exact: true }).fill('Pia Operator')
      await page.getByLabel('Email', { exact: true }).fill(email)
      await choose(page, 'Role', 'Operator')
      await page.getByRole('button', { name: 'Create account' }).click()
      await expect(page.getByRole('heading', { name: 'Account created' })).toBeVisible()
      const password = await page.getByTestId('temporary-password').innerText()
      await page.getByRole('button', { name: 'Done' }).click()

      await theirs.page.goto('/')
      await signIn(theirs.page, email, password)
      await expect(
        theirs.page.getByRole('heading', { name: 'No access to the Admin portal' }),
      ).toBeVisible()
    } finally {
      await theirs.context.close()
      const made = await auth.getUserByEmail(email).catch(() => null)
      if (made) {
        await auth.deleteUser(made.uid)
        await db.doc(`users/${made.uid}`).delete()
      }
    }
  })

  test('making someone an administrator lets them in and lets them change things (USER-18)', async ({
    page,
    browser,
    baseURL,
  }) => {
    const target = accounts.roleTarget
    const profile = db.doc(`users/${target.uid}`)
    const before = (await profile.get()).data() ?? {}
    const claims = (await auth.getUser(target.uid)).customClaims ?? {}
    const theirs = await secondBrowser(browser, baseURL)
    try {
      await signInAsAdmin(page, accounts.admin.email)
      await open(page, 'Users')
      await page
        .getByRole('row')
        .filter({ hasText: target.email })
        .getByRole('button', { name: /^Actions for/ })
        .click()
      await page.getByRole('menuitem', { name: 'Edit' }).click()
      await choose(page, 'Role', 'Admin')
      await page.getByRole('button', { name: 'Save' }).click()
      await expect
        .poll(async () => (await profile.get()).data()?.roleId as unknown)
        .toBe('adminset')

      await signInAsAdmin(theirs.page, target.email)
      await open(theirs.page, 'Departments')
      await theirs.page.getByRole('button', { name: 'Add department' }).click()
      await theirs.page.getByLabel('Name', { exact: true }).fill('P0 new admin dept')
      await theirs.page.getByRole('button', { name: 'Add department' }).last().click()
      // Written by the new administrator, so the rules accepted them too.
      await waitForDoc('departments', 'name', 'P0 new admin dept')
    } finally {
      await theirs.context.close()
      const made = await db
        .collection('departments')
        .where('name', '==', 'P0 new admin dept')
        .get()
      await Promise.all(made.docs.map((row) => row.ref.delete()))
      await profile.set(before)
      await auth.setCustomUserClaims(target.uid, claims)
    }
  })
})

test.describe('when the list of users cannot be loaded', () => {
  // This profile has no permissions list, so the rules refuse it the list
  // of users. Nothing may then be treated as unused.
  test('roles are not offered for deletion (ROLE-18)', async ({ page }) => {
    await signInAsAdmin(page, accounts.legacyAdmin.email)
    await open(page, 'Roles')
    await expect(page.getByText(/^Could not load/).first()).toBeVisible()
    await expect(page.getByText('No users hold this role')).toHaveCount(0)
    await page.getByRole('button', { name: 'Actions for Operator' }).click()
    await expect(
      page.getByRole('menuitem', { name: 'Delete (holders unknown)' }),
    ).toBeDisabled()
  })

  test('a department is not deleted while its use is unknown (DEPT-07)', async ({
    page,
  }) => {
    await signInAsAdmin(page, accounts.legacyAdmin.email)
    await open(page, 'Departments')
    // The page says so, rather than showing counts of 0.
    await expect(page.getByText(/Could not load what uses each department/)).toBeVisible()
    await page.getByRole('button', { name: 'Actions for Fleet' }).click()
    await page.getByRole('menuitem', { name: 'Delete' }).click()
    await expect(page.getByText(/Could not check what uses Fleet/)).toBeVisible()
    expect((await db.doc('departments/dept-fleet').get()).exists).toBe(true)
  })
})

test.describe('categories', () => {
  test('renaming a category keeps the assets that stored its name (CAT-08)', async ({
    page,
  }) => {
    const category = db.collection('categories').doc('qa-p0-category')
    await category.set({ name: 'P0 trucks', isActive: true })
    await withAsset(
      'qa-p0-cat-asset',
      {
        assetId: 'QA-P0-CAT',
        name: 'P0 tipper',
        category: 'P0 trucks',
        categoryId: null,
      },
      async () => {
        try {
          await signInAsAdmin(page, accounts.admin.email)
          await open(page, 'Categories')
          const row = page.getByRole('row').filter({ hasText: 'P0 trucks' })
          await expect(row.getByRole('cell', { name: '1', exact: true })).toBeVisible()

          await page.getByRole('button', { name: 'Actions for P0 trucks' }).click()
          await page.getByRole('menuitem', { name: 'Edit' }).click()
          await page.getByLabel('Name', { exact: true }).fill('P0 lorries')
          await page.getByRole('button', { name: 'Save' }).click()

          const renamed = page.getByRole('row').filter({ hasText: 'P0 lorries' })
          await expect(
            renamed.getByRole('cell', { name: '1', exact: true }),
          ).toBeVisible()
          await expect
            .poll(
              async () =>
                (await db.doc('items/qa-p0-cat-asset').get()).data()
                  ?.categoryId as unknown,
            )
            .toBe(category.id)

          await open(page, 'All assets')
          await page.getByLabel('Search assets').fill('QA-P0-CAT')
          await expect(
            page
              .getByRole('table', { name: 'Assets' })
              .getByRole('cell', { name: 'P0 lorries', exact: true }),
          ).toBeVisible()
        } finally {
          await category.delete()
        }
      },
    )
  })
})

test.describe('asset page', () => {
  test('change status (ASSET-06)', async ({ page }) => {
    await withAsset('qa-p0-status', { assetId: 'QA-P0-STATUS' }, async () => {
      await signInAsAdmin(page, accounts.admin.email)
      await page.goto('/assets/qa-p0-status')
      await page.getByRole('button', { name: 'Change status' }).click()
      await page.getByRole('menuitem', { name: 'Maintenance', exact: true }).click()
      await expect(page.getByText('Status changed to Maintenance.')).toBeVisible()

      // The menu no longer offers the status the asset now has.
      await page.getByRole('button', { name: 'Change status' }).click()
      await expect(
        page.getByRole('menuitem', { name: 'Maintenance', exact: true }),
      ).toHaveCount(0)
      await page.keyboard.press('Escape')

      await expect(page.getByRole('list', { name: 'History' })).toContainText(
        'Status changed',
      )
      const rows = await historyOf('qa-p0-status', 'status_update')
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        actorId: accounts.admin.uid,
        metadata: { status: 'maintenance' },
      })
    })
  })

  test('generate a QR code (ASSET-12)', async ({ page }) => {
    await withAsset('qa-p0-qr', { assetId: 'QA-P0-QR', isTagged: false }, async () => {
      await signInAsAdmin(page, accounts.admin.email)
      const tagged = Number(await statValue(page, 'Tagged with QR').innerText())

      await page.goto('/assets/qa-p0-qr')
      await page.getByRole('button', { name: 'Generate QR code' }).click()
      await expect(
        page.getByText('QR code saved. The asset now counts as tagged.'),
      ).toBeVisible()
      await expect(page.getByRole('button', { name: 'Regenerate' })).toBeVisible()
      const saved = await waitForDoc(
        'items',
        'assetId',
        'QA-P0-QR',
        (data) => typeof data.qrCodeUrl === 'string',
      )
      expect(saved.id).toBe('qa-p0-qr')

      await open(page, 'Dashboard')
      await expect(statValue(page, 'Tagged with QR')).toHaveText(String(tagged + 1))
    })
  })

  test('a second check-out of the same asset is refused (ASSET-20)', async ({ page }) => {
    await withAsset('qa-p0-custody', { assetId: 'QA-P0-CUSTODY' }, async () => {
      await signInAsAdmin(page, accounts.admin.email)
      // A second tab of the same person, opened before either checks it out.
      const second = await page.context().newPage()
      for (const tab of [page, second]) {
        await tab.goto('/assets/qa-p0-custody')
        await tab.getByRole('button', { name: 'Check out' }).click()
      }
      await choose(page, 'Handed to', 'Ahmed Khan')
      await choose(second, 'Handed to', 'Sara Ali')

      await page.getByRole('button', { name: 'Check out' }).last().click()
      await expect(page.getByText(/Checked out to Ahmed Khan/).first()).toBeVisible()

      await second.getByRole('button', { name: 'Check out' }).last().click()
      await expect(second.getByRole('alert')).toContainText(
        'This asset is already checked out to Ahmed Khan. Check it in first.',
      )
      expect(await historyOf('qa-p0-custody', 'check_out')).toHaveLength(1)
      expect((await db.doc('items/qa-p0-custody').get()).data()).toMatchObject({
        checkedOutToName: 'Ahmed Khan',
      })
    })
  })

  test('a reminder can be added from the asset page (ASSET-40)', async ({ page }) => {
    await withAsset('qa-p0-reminder', { assetId: 'QA-P0-REMINDER' }, async () => {
      await signInAsAdmin(page, accounts.admin.email)
      await page.goto('/assets/qa-p0-reminder')
      const section = page.getByRole('region', { name: 'Reminders' })
      await expect(section.getByText('No reminders yet.')).toBeVisible()

      await section.getByRole('button', { name: 'Add reminder' }).click()
      // A reminder needs a title; the message sits at the field.
      await page.getByRole('button', { name: 'Add reminder' }).last().click()
      await expect(page.getByText('Say what the reminder is for.')).toBeVisible()

      await page.getByLabel('Reminder', { exact: true }).fill('Renew the insurance')
      await page.getByLabel(/^Date/).fill('2031-03-09')
      await page.getByLabel(/^Notes/).fill('Policy 4471')
      await page.getByRole('button', { name: 'Add reminder' }).last().click()

      await expect(section.getByText('Renew the insurance')).toBeVisible()
      await expect(section.getByText('Policy 4471')).toBeVisible()
      await expect(section.getByText(/Mar 09, 2031/)).toBeVisible()
      // The shape the Operator app reads: a list under customFields.
      const saved = (await db.doc('items/qa-p0-reminder').get()).data()
      const reminders = (saved?.customFields as { reminders?: unknown[] }).reminders
      expect(reminders).toMatchObject([
        { title: 'Renew the insurance', notes: 'Policy 4471' },
      ])
    })
  })
})

test.describe('add and edit asset', () => {
  test('a new asset starts as Pending and waits in Approvals (FORM-02)', async ({
    page,
  }) => {
    let createdId = ''
    try {
      await signInAsAdmin(page, accounts.admin.email)
      const pending = Number(await statValue(page, 'Pending approval').innerText())

      await page.goto('/assets/new')
      await page.getByLabel('Asset ID', { exact: true }).fill('QA-P0-NEW')
      await page.getByLabel('Name', { exact: true }).fill('P0 wheel aligner')
      await choose(page, 'Category', 'Equipment')
      await choose(page, 'Department', 'Workshop')
      await page.getByRole('button', { name: 'Add asset' }).click()

      await expect(page.getByRole('heading', { name: 'P0 wheel aligner' })).toBeVisible()
      await expect(page.getByText('Pending', { exact: true }).first()).toBeVisible()
      const created = await waitForDoc('items', 'assetId', 'QA-P0-NEW')
      createdId = created.id
      expect(created.data.status).toBe('pending')
      expect(await historyOf(created.id, 'create')).toHaveLength(1)
      await expect(page.getByRole('list', { name: 'History' })).toContainText(
        'Item created',
      )

      await open(page, 'Approvals')
      await expect(
        page.getByRole('row').filter({ hasText: 'P0 wheel aligner' }),
      ).toBeVisible()
      await open(page, 'Dashboard')
      await expect(statValue(page, 'Pending approval')).toHaveText(String(pending + 1))
    } finally {
      if (createdId) await removeAsset(createdId)
    }
  })

  test('a validation problem points at the field (FORM-27)', async ({ page }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await page.goto('/assets/new')
    await page.getByLabel('Asset ID', { exact: true }).fill('QA-P0-INVALID')
    // Name is left empty; the submit button is at the bottom of a long form.
    await page.getByRole('button', { name: 'Add asset' }).click()

    const name = page.getByLabel('Name', { exact: true })
    await expect(name).toBeFocused()
    await expect(name).toHaveAttribute('aria-invalid', 'true')
    await expect(name).toBeInViewport()
    const message = page.getByText('Name is required.')
    await expect(message).toBeInViewport()

    // Typing in the field clears its message.
    await name.fill('Something')
    await expect(message).toHaveCount(0)

    // A second kind of problem, further down: a number that is not one.
    await choose(page, 'Category', 'Equipment')
    await choose(page, 'Department', 'Workshop')
    const price = page.getByLabel(/^Purchase price/)
    await price.fill('lots')
    await page.getByRole('button', { name: 'Add asset' }).click()
    await expect(price).toBeFocused()
    await expect(price).toHaveAttribute('aria-invalid', 'true')
    expect(
      (await db.collection('items').where('assetId', '==', 'QA-P0-INVALID').get()).size,
    ).toBe(0)

    // Leave without tripping the unsaved-changes prompt for the next test.
    await page.getByRole('button', { name: 'Cancel' }).click()
  })
})

test.describe('approvals', () => {
  test('approve several at once (APPR-04)', async ({ page }) => {
    const ids = ['qa-p0-appr-1', 'qa-p0-appr-2']
    await withAsset(ids[0], { assetId: 'QA-P0-A1', status: 'pending' }, () =>
      withAsset(ids[1], { assetId: 'QA-P0-A2', status: 'pending' }, async () => {
        const waiting = await db
          .collection('items')
          .where('status', '==', 'pending')
          .get()
        const others = waiting.docs.filter((row) => !ids.includes(row.id))
        try {
          await signInAsAdmin(page, accounts.admin.email)
          await open(page, 'Approvals')
          await expect(
            page.getByRole('row').filter({ hasText: 'QA-P0-A1' }),
          ).toBeVisible()
          await page.getByRole('checkbox', { name: 'Select all rows' }).click()
          await page.getByRole('button', { name: /^Approve \d+ selected$/ }).click()
          await expect(page.getByText(/^Approved \d+ assets\.$/)).toBeVisible()
          await expect(page.getByText('Nothing is waiting for approval.')).toBeVisible()

          for (const id of ids) {
            await expect
              .poll(
                async () => (await db.doc(`items/${id}`).get()).data()?.status as unknown,
              )
              .toBe('active')
            expect(await historyOf(id, 'status_update')).toMatchObject([
              { actorId: accounts.admin.uid, metadata: { status: 'active' } },
            ])
          }
        } finally {
          // The seeded queue goes back to waiting.
          await Promise.all(
            others.map(async (row) => {
              await row.ref.update({ status: 'pending' })
              const added = await db
                .collection('history')
                .where('itemId', '==', row.id)
                .where('action', '==', 'status_update')
                .get()
              await Promise.all(added.docs.map((entry) => entry.ref.delete()))
            }),
          )
        }
      }),
    )
  })
})

test.describe('import', () => {
  test('a workbook is reviewed, imported, and the assets are complete (IMPORT-02, 04, 05)', async ({
    page,
  }) => {
    const plates = [1, 2, 3, 4, 5].map((n) => `P0-IMP-${n}`)
    const file = workbook([
      ['Plate', 'Name', 'Model', 'Assigned to', 'Value'],
      ...plates.map((plate, index) => [
        plate,
        `P0 pickup ${index + 1}`,
        'Hilux 2.4',
        'Yard team',
        50000 + index,
      ]),
    ])
    try {
      await signInAsAdmin(page, accounts.admin.email)
      await open(page, 'Import')
      await page.getByLabel('Excel workbook').setInputFiles({
        name: 'p0-vehicles.xlsx',
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: file,
      })

      // The review step: what will be imported, before anything is written.
      const summary = page.getByRole('region', { name: 'Summary' })
      await expect(summary).toContainText('p0-vehicles.xlsx')
      await expect(page.getByTestId('import-count')).toHaveText('5')
      await expect(page.getByTestId('skipped-count')).toHaveText('0')
      const preview = page.getByRole('table', { name: 'Rows to import' })
      await expect(
        preview.getByRole('cell', { name: 'P0-IMP-1', exact: true }),
      ).toBeVisible()
      await expect(preview).toContainText('P0 pickup 1')
      await expect(preview).toContainText('Hilux 2.4')
      await expect(preview).toContainText('Yard team')
      await expect(preview).toContainText(/QAR/)
      expect(
        (await db.collection('items').where('assetId', '==', 'P0-IMP-1').get()).size,
      ).toBe(0)

      await choose(page, 'Department', 'Fleet')
      await choose(page, 'Category', 'Vehicles')
      await choose(page, 'Status', 'Active')
      await page.getByRole('button', { name: /^Import 5 assets$/ }).click()
      const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'))
      await expect(dialog).toContainText('Import 5 assets?')
      await expect(dialog).toContainText('Fleet, category Vehicles, with status Active')
      await dialog.getByRole('button', { name: 'Import', exact: true }).click()

      const result = page.getByRole('region', { name: 'Import result' })
      await expect(result).toContainText('Imported 5')
      await expect(result).toContainText('p0-vehicles.xlsx')

      // Each asset is complete and has its "created" row.
      for (const [index, plate] of plates.entries()) {
        const made = await waitForDoc('items', 'assetId', plate)
        expect(made.data).toMatchObject({
          name: `P0 pickup ${index + 1}`,
          description: 'Hilux 2.4',
          departmentId: 'dept-fleet',
          categoryId: 'cat-vehicles',
          status: 'active',
          assignedTo: 'Yard team',
          customFields: { currentValue: 50000 + index },
        })
        expect(await historyOf(made.id, 'create')).toMatchObject([
          { actorId: accounts.admin.uid, metadata: { assetId: plate } },
        ])
      }

      await page.getByRole('link', { name: 'View all assets' }).click()
      await page.getByLabel('Search assets').fill('P0-IMP-')
      const table = page.getByRole('table', { name: 'Assets' })
      for (const plate of plates) {
        await expect(table.getByRole('cell', { name: plate, exact: true })).toBeVisible()
      }
    } finally {
      for (const plate of plates) {
        const made = await db.collection('items').where('assetId', '==', plate).get()
        await Promise.all(made.docs.map((row) => removeAsset(row.id)))
      }
    }
  })
})

test.describe('QR labels', () => {
  test('the labels follow the order the table shows (LABEL-10)', async ({ page }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'QR labels')
    const table = page.getByRole('table', { name: 'Assets to label' })
    const preview = page.getByRole('complementary', { name: 'Label preview' })
    await expect(table.getByRole('row').nth(1)).toBeVisible()

    // The preview is the first label that will print. Sorted by name, Z to
    // A, it has to be the row now at the top of the table.
    const sortByName = table.getByRole('button', { name: 'Name' })
    await sortByName.click()
    await sortByName.click()
    await expect(table.getByRole('columnheader', { name: 'Name' })).toHaveAttribute(
      'aria-sort',
      'descending',
    )
    const firstId = await table
      .getByRole('row')
      .nth(1)
      .getByRole('cell')
      .nth(1)
      .innerText()
    await expect(preview).toContainText(firstId)

    await sortByName.click()
    const backId = await table
      .getByRole('row')
      .nth(1)
      .getByRole('cell')
      .nth(1)
      .innerText()
    await expect(preview).toContainText(backId)
  })
})

test.describe('app shell', () => {
  test('says so while offline, and stops saying it once back (SHELL-18)', async ({
    page,
    context,
  }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await expect(page.getByText('You are offline.')).toHaveCount(0)
    await context.setOffline(true)
    await expect(page.getByText('You are offline.')).toBeVisible()
    await expect(page.getByText(/anything you save waits/)).toBeVisible()
    await context.setOffline(false)
    await expect(page.getByText('You are offline.')).toHaveCount(0)
  })
})
