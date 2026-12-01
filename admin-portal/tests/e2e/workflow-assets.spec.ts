// Asset workflows, end to end: add, edit, finance edit with signature,
// check-out and check-in, approvals, bulk assign, comments and issues, delete.
// Every result is checked in Firestore, because the Operator and Finance apps
// read the same documents.
import { expect, test, type Page } from '@playwright/test'

import { accounts, emulatorDb, signInAsAdmin, waitForDoc, waitForNoDoc } from './helpers'

const db = emulatorDb()

async function openAsset(page: Page, assetId: string) {
  await signInAsAdmin(page, accounts.admin.email)
  await page.getByRole('link', { name: 'All assets' }).click()
  await page.getByLabel('Search assets').fill(assetId)
  await page
    .getByRole('table', { name: 'Assets' })
    .getByRole('cell', { name: assetId, exact: true })
    .click()
  await expect(page.getByText(assetId, { exact: true }).first()).toBeVisible()
}

async function choose(page: Page, label: string, option: string) {
  await page.getByRole('combobox', { name: label, exact: true }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}

async function historyOf(itemId: string, action: string) {
  const snapshot = await db
    .collection('history')
    .where('itemId', '==', itemId)
    .where('action', '==', action)
    .get()
  return snapshot.docs.map((document) => document.data())
}

async function sign(page: Page) {
  const box = await page.locator('canvas').boundingBox()
  if (!box) throw new Error('no signature box')
  await page.mouse.move(box.x + 30, box.y + 40)
  await page.mouse.down()
  await page.mouse.move(box.x + 120, box.y + 90, { steps: 6 })
  await page.mouse.move(box.x + 200, box.y + 50, { steps: 6 })
  await page.mouse.up()
}

test.describe('assets', () => {
  test('adds an asset with the suggested ID, and refuses a duplicate', async ({
    page,
  }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await page.getByRole('link', { name: 'All assets' }).click()
    await page.getByRole('link', { name: 'Add asset' }).click()

    // The suggestion continues the seeded QA-2025-0001…0040 sequence.
    await page.getByRole('button', { name: 'Use the next ID: QA-2025-0041' }).click()
    await expect(page.getByLabel('Asset ID', { exact: true })).toHaveValue('QA-2025-0041')
    await page.getByLabel('Name', { exact: true }).fill('Tyre changer')
    await choose(page, 'Category', 'Equipment')
    await choose(page, 'Department', 'Workshop')
    await page.getByRole('button', { name: 'Add asset' }).click()

    await expect(page.getByRole('heading', { name: 'Tyre changer' })).toBeVisible()
    const created = await waitForDoc('items', 'assetId', 'QA-2025-0041')
    expect(created.data).toMatchObject({
      name: 'Tyre changer',
      categoryId: 'cat-equipment',
      departmentId: 'dept-workshop',
      status: 'pending',
      isAvailable: true,
      isTagged: false,
      isWrittenOff: false,
    })
    // The asset and its "created" row are written together.
    const rows = await historyOf(created.id, 'create')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      actorId: accounts.admin.uid,
      metadata: { assetId: 'QA-2025-0041', name: 'Tyre changer' },
    })

    await page.goto('/assets/new')
    await page.getByLabel('Asset ID', { exact: true }).fill('qa-2025-0001')
    await page.getByLabel('Name', { exact: true }).fill('Copy')
    await choose(page, 'Category', 'Equipment')
    await choose(page, 'Department', 'Workshop')
    await page.getByRole('button', { name: 'Add asset' }).click()
    await expect(page.getByRole('alert')).toContainText('is already used by')
  })

  test('an edit writes only what changed, and repairs a name-style reference', async ({
    page,
  }) => {
    // An old Excel-import row: departmentId "fleet", categoryId "vehicles".
    await openAsset(page, '100001')
    await page.getByRole('link', { name: 'Edit' }).click()
    await page.getByLabel('Name', { exact: true }).fill('Toyota Hilux (pool)')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.getByRole('heading', { name: 'Toyota Hilux (pool)' })).toBeVisible()

    const saved = await waitForDoc(
      'items',
      'assetId',
      '100001',
      (data) => data.name === 'Toyota Hilux (pool)',
    )
    expect(saved.data.departmentId).toBe('dept-fleet')
    expect(saved.data.categoryId).toBe('cat-vehicles')
    // Fields that were not touched keep their stored values.
    expect(saved.data.status).toBe('In Use')
    expect(saved.data.customFields).toMatchObject({ currentValue: 81000 })
    const rows = await historyOf(saved.id, 'update')
    expect(rows[0]?.metadata).toEqual({ fields: ['name', 'categoryId', 'departmentId'] })
  })

  test('changing a finance field needs a signature', async ({ page }) => {
    await openAsset(page, 'QA-2025-0010')
    await page.getByRole('link', { name: 'Edit' }).click()
    await page.getByLabel(/^Purchase price/).fill('9999')
    await page.getByRole('button', { name: 'Save changes' }).click()

    await expect(
      page.getByRole('heading', { name: 'Sign the finance change' }),
    ).toBeVisible()
    await expect(page.getByRole('button', { name: 'Sign and save' })).toBeDisabled()
    await sign(page)
    await page.getByRole('button', { name: 'Sign and save' }).click()

    const saved = await waitForDoc(
      'items',
      'assetId',
      'QA-2025-0010',
      (data) => data.purchasePrice === 9999,
    )
    const finance = await historyOf(saved.id, 'finance_edit')
    expect(finance).toHaveLength(1)
    expect(finance[0]?.metadata).toEqual({ updatedFields: ['purchasePrice'] })
    expect(String(finance[0]?.signatureUrl)).toContain('signatures')
  })

  test('check-out records who has it and when it is due; check-in clears it', async ({
    page,
  }) => {
    await openAsset(page, 'QA-2025-0011')
    await page.getByRole('button', { name: 'Check out' }).click()
    await choose(page, 'Handed to', 'Ahmed Khan')
    await page.getByLabel(/^Due back/).fill('2030-01-15')
    await page.getByRole('button', { name: 'Check out' }).last().click()

    await expect(
      page.getByText(/Checked out to Ahmed Khan · due Jan 15, 2030/),
    ).toBeVisible()
    const out = await waitForDoc(
      'items',
      'assetId',
      'QA-2025-0011',
      (data) => data.checkedOutBy === accounts.admin.uid,
    )
    expect(out.data).toMatchObject({
      checkedOutToId: 'staff-ahmed',
      checkedOutToName: 'Ahmed Khan',
      isAvailable: false,
    })
    expect((await historyOf(out.id, 'check_out'))[0]?.metadata).toMatchObject({
      staffId: 'staff-ahmed',
      staffName: 'Ahmed Khan',
    })

    // A second check-out is refused while someone holds it.
    await page.getByRole('button', { name: 'Check in' }).click()
    await page.getByRole('button', { name: 'Check in' }).last().click()
    await expect(page.getByRole('button', { name: 'Check out' })).toBeVisible()
    const back = await waitForDoc(
      'items',
      'assetId',
      'QA-2025-0011',
      (data) => data.isAvailable === true,
    )
    expect('checkedOutBy' in back.data).toBe(false)
    expect('dueBackAt' in back.data).toBe(false)
    expect((await historyOf(back.id, 'check_in'))[0]?.metadata).toMatchObject({
      staffName: 'Ahmed Khan',
      wasOverdue: false,
    })
    await expect(page.getByRole('list', { name: 'History' })).toContainText(
      'Checked out to Ahmed Khan',
    )
  })

  test('comments and issues', async ({ page }) => {
    await openAsset(page, 'QA-2025-0012')

    await page.getByRole('tab', { name: 'Comments' }).click()
    await page.getByLabel('New comment').fill('Needs a new cable')
    await page.getByRole('button', { name: 'Add comment' }).click()
    const comments = page.getByRole('list', { name: 'Comments' })
    await expect(comments).toContainText('Needs a new cable')
    // The author is shown by name, not as a raw uid.
    await expect(comments).toContainText('Aisha Admin')

    await page.getByRole('tab', { name: 'Issues' }).click()
    await page.getByLabel('Issue title').fill('Screen cracked')
    await page.getByRole('button', { name: 'Report issue' }).click()
    const issues = page.getByRole('list', { name: 'Issues' })
    await expect(issues).toContainText('Screen cracked')
    await issues.getByRole('button', { name: 'Resolve' }).click()
    // A resolved issue stays visible.
    await expect(issues).toContainText('Resolved')
    const issue = await waitForDoc(
      'issues',
      'title',
      'Screen cracked',
      (data) => data.status === 'closed',
    )
    expect(issue.data.reportedBy).toBe(accounts.admin.uid)
  })

  test('approvals: approve one, reject one with a reason', async ({ page }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await page.getByRole('link', { name: 'Approvals' }).click()
    await expect(page.getByRole('heading', { name: 'Approvals' })).toBeVisible()

    await page.getByRole('button', { name: 'Approve Diagnostic scanner 1' }).click()
    await expect(page.getByText('Approved Diagnostic scanner 1.')).toBeVisible()
    await waitForDoc(
      'items',
      'assetId',
      'QA-2025-0001',
      (data) => data.status === 'active',
    )

    await page.getByRole('button', { name: 'Reject Laptop 2' }).click()
    await page.getByLabel(/^Reason/).fill('Duplicate entry')
    await page.getByRole('button', { name: 'Reject', exact: true }).click()
    const rejected = await waitForDoc(
      'items',
      'assetId',
      'QA-2025-0002',
      (data) => data.status === 'rejected',
    )
    const rows = await historyOf(rejected.id, 'status_update')
    expect(rows[0]).toMatchObject({
      notes: 'Duplicate entry',
      metadata: { status: 'rejected' },
    })
    await expect(page.getByRole('row').filter({ hasText: 'Laptop 2' })).toHaveCount(0)
  })

  test('bulk assign moves the selected assets', async ({ page }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await page.getByRole('link', { name: 'All assets' }).click()
    await page.getByLabel('Search assets').fill('QA-2025-002')
    await expect(page.getByText(/^10 of \d+ assets$/)).toBeVisible()
    await page.getByRole('checkbox', { name: 'Select all rows' }).check()
    await expect(page.getByText('10 assets selected')).toBeVisible()

    await page.getByRole('button', { name: 'Assign', exact: true }).click()
    await choose(page, 'Assigned to', 'Sara Ali')
    await page.getByRole('button', { name: 'Apply' }).click()
    await expect(page.getByText('Updated 10 assets.')).toBeVisible()

    await waitForDoc(
      'items',
      'assetId',
      'QA-2025-0025',
      (data) => data.assignedTo === 'staff-sara',
    )
    const moved = await db
      .collection('items')
      .where('assignedTo', '==', 'staff-sara')
      .get()
    expect(moved.size).toBeGreaterThanOrEqual(10)
  })

  test('deletes an asset, leaving a history row that names it', async ({ page }) => {
    await openAsset(page, 'QA-2025-0040')
    await page.getByRole('button', { name: 'Delete asset' }).first().click()
    await page.getByRole('button', { name: 'Delete asset' }).last().click()
    await expect(page.getByRole('heading', { name: 'All assets' })).toBeVisible()

    await waitForNoDoc('items', 'assetId', 'QA-2025-0040')
    const rows = await historyOf('item-040', 'delete')
    expect(rows[0]?.metadata).toMatchObject({ assetId: 'QA-2025-0040' })
  })
})
