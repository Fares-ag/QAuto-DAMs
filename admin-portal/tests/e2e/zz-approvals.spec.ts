// Approvals: the queue of pending assets and the decisions made on it.
// Cases APPR-xx of the QA catalogue (docs/qa/cases.json). The tests decide
// on pending assets of their own (ids "qa-b-appr-…"); the seeded queue is
// never approved or rejected, and where a test needs it out of the way it is
// set aside and put back.
import { expect, test, type Page } from '@playwright/test'

import { accounts, emulatorDb, signInAsAdmin } from './helpers'
import { historyOf, open, removeAsset } from './support'

const db = emulatorDb()

// The dev server builds the portal on the first request of a run, which on a
// busy machine can take longer than one test is allowed. Ask for it once
// before the tests, so the first of them is not the one that pays.
test.beforeAll(async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL })
  await page.goto('/login', { timeout: 25_000 }).catch(() => undefined)
  await page.close()
})

type AssetData = Record<string, unknown>

function pendingAsset(assetId: string, name: string, data: AssetData = {}): AssetData {
  return {
    assetId,
    name,
    categoryId: 'cat-equipment',
    departmentId: 'dept-workshop',
    status: 'pending',
    isAvailable: true,
    ...data,
  }
}

/** Assets of this file's own, by document id; removed with their history. */
async function withAssets(assets: Record<string, AssetData>, run: () => Promise<void>) {
  await Promise.all(
    Object.entries(assets).map(([id, data]) => db.doc(`items/${id}`).set(data)),
  )
  try {
    await run()
  } finally {
    await Promise.all(Object.keys(assets).map((id) => removeAsset(id)))
  }
}

const stored = async (id: string) => (await db.doc(`items/${id}`).get()).data() ?? {}
const statusOf = async (id: string) => (await stored(id)).status as unknown

/** Every asset waiting for a decision, read the way the page reads a status. */
async function waiting() {
  const everything = await db.collection('items').get()
  return everything.docs.filter((row) => {
    const status: unknown = row.data().status
    return typeof status === 'string' && status.trim().toLowerCase() === 'pending'
  })
}

const queue = (page: Page) => page.getByRole('table', { name: 'Pending assets' })
const rowFor = (page: Page, assetId: string) =>
  queue(page)
    .getByRole('row')
    .filter({ has: page.getByRole('link', { name: assetId, exact: true }) })
const rejectDialog = (page: Page) => page.getByRole('alertdialog')

async function openApprovals(page: Page) {
  await signInAsAdmin(page, accounts.admin.email)
  await open(page, 'Approvals')
  await expect(queue(page)).toBeVisible()
}

test.describe('the queue', () => {
  // The seeded queue, while a test has it set aside. Put back in a hook,
  // which runs even when the test fails or times out.
  let aside: { id: string; status: unknown }[] = []

  /** Leaves only the test's own assets waiting. */
  async function setSeededQueueAside(mine: string[]) {
    const others = (await waiting()).filter((row) => !mine.includes(row.id))
    aside = others.map((row) => ({ id: row.id, status: row.data().status as unknown }))
    await Promise.all(others.map((row) => row.ref.update({ status: 'qa-b-set-aside' })))
  }

  test.afterEach(async () => {
    await Promise.all(
      aside.map((row) => db.doc(`items/${row.id}`).update({ status: row.status })),
    )
    aside = []
  })

  test('the header counts what is waiting, down to "All caught up" (APPR-02, APPR-03)', async ({
    page,
  }) => {
    const ids = ['qa-b-appr-count-1', 'qa-b-appr-count-2']
    await withAssets(
      {
        [ids[0]]: pendingAsset('QA-B-COUNT-1', 'QA-B count one'),
        [ids[1]]: pendingAsset('QA-B-COUNT-2', 'QA-B count two'),
      },
      async () => {
        await openApprovals(page)
        const total = (await waiting()).length
        await expect(
          page.getByText(`${total} assets are waiting for approval.`, { exact: true }),
        ).toBeVisible()

        await setSeededQueueAside(ids)
        await expect(
          page.getByText('2 assets are waiting for approval.', { exact: true }),
        ).toBeVisible()

        await page.getByRole('button', { name: 'Approve QA-B count one' }).click()
        await expect(page.getByText('Approved QA-B count one.')).toBeVisible()
        await expect(
          page.getByText('1 asset is waiting for approval.', { exact: true }),
        ).toBeVisible()
        await expect(queue(page).getByRole('row')).toHaveCount(2)

        await page.getByRole('button', { name: 'Reject QA-B count two' }).click()
        await rejectDialog(page)
          .getByRole('button', { name: 'Reject', exact: true })
          .click()
        await expect(page.getByText('Rejected QA-B count two.')).toBeVisible()

        await expect(
          page.getByText('Nothing is waiting for approval.', { exact: true }),
        ).toBeVisible()
        await expect(page.getByText('All caught up')).toBeVisible()
        await expect(
          page.getByText('New assets added as Pending will appear here for a decision.'),
        ).toBeVisible()
        await expect.poll(() => statusOf(ids[0])).toBe('active')
        await expect.poll(() => statusOf(ids[1])).toBe('rejected')
      },
    )
  })
})

test.describe('decisions', () => {
  test('reject several at once (APPR-05)', async ({ page }) => {
    const ids = ['qa-b-appr-many-1', 'qa-b-appr-many-2']
    const reason = 'QA-B: entered twice by mistake'
    await withAssets(
      {
        [ids[0]]: pendingAsset('QA-B-MANY-1', 'QA-B many one'),
        [ids[1]]: pendingAsset('QA-B-MANY-2', 'QA-B many two'),
      },
      async () => {
        await openApprovals(page)
        await rowFor(page, 'QA-B-MANY-1').getByRole('checkbox').check()
        await rowFor(page, 'QA-B-MANY-2').getByRole('checkbox').check()
        await page.getByRole('button', { name: 'Reject 2 selected' }).click()

        const dialog = page.getByRole('alertdialog', { name: 'Reject 2 assets?' })
        await expect(dialog).toBeVisible()
        await dialog.getByLabel(/^Reason/).fill(reason)
        await dialog.getByRole('button', { name: 'Reject', exact: true }).click()
        await expect(page.getByText('Rejected 2 assets.')).toBeVisible()
        await expect(rowFor(page, 'QA-B-MANY-1')).toHaveCount(0)
        await expect(rowFor(page, 'QA-B-MANY-2')).toHaveCount(0)
        // Nothing stays selected for the next decision.
        await expect(page.getByRole('button', { name: /selected$/ })).toHaveCount(0)

        for (const id of ids) {
          await expect.poll(() => statusOf(id)).toBe('rejected')
          const rows = await historyOf(id)
          expect(rows).toHaveLength(1)
          expect(rows[0]).toMatchObject({
            action: 'status_update',
            actorId: accounts.admin.uid,
            notes: reason,
            metadata: { status: 'rejected' },
          })
        }

        // The reason is there to read in the asset's history.
        await page.goto(`/assets/${ids[0]}`)
        const entry = page.getByRole('list', { name: 'History' }).getByRole('listitem')
        await expect(entry).toHaveCount(1)
        await expect(entry).toContainText('Status changed')
        await expect(entry).toContainText(reason)
        await expect(
          page.getByRole('paragraph').filter({ hasText: 'QA-B-MANY-1' }),
        ).toContainText('Rejected')
      },
    )
  })

  test('reject without a reason; the dialog says what happens next (APPR-06, APPR-09)', async ({
    page,
  }) => {
    const id = 'qa-b-appr-noreason'
    await withAssets(
      { [id]: pendingAsset('QA-B-NOREASON-1', 'QA-B no reason') },
      async () => {
        await openApprovals(page)
        await page.getByRole('button', { name: 'Reject QA-B no reason' }).click()

        const dialog = page.getByRole('alertdialog', { name: 'Reject QA-B no reason?' })
        await expect(dialog).toContainText(
          'Rejected assets stay in the inventory with the status Rejected.',
        )
        await expect(dialog).toContainText(
          'to bring one back, change its status on the asset’s page.',
        )
        // It does not promise that the asset returns to this list by itself.
        await expect(dialog).not.toContainText(/resubmit|again for approval|come back/i)
        await expect(dialog.getByLabel(/^Reason/)).toHaveValue('')

        await dialog.getByRole('button', { name: 'Reject', exact: true }).click()
        await expect(page.getByText('Rejected QA-B no reason.')).toBeVisible()
        await expect(rowFor(page, 'QA-B-NOREASON-1')).toHaveCount(0)

        await expect.poll(() => statusOf(id)).toBe('rejected')
        const rows = await historyOf(id)
        expect(rows).toHaveLength(1)
        expect(rows[0]).toMatchObject({
          action: 'status_update',
          metadata: { status: 'rejected' },
        })
        expect('notes' in (rows[0] ?? {})).toBe(false)
      },
    )
  })

  test('Approve and Reject cannot be pressed twice (APPR-08)', async ({ page }) => {
    const ids = ['qa-b-appr-twice-1', 'qa-b-appr-twice-2']
    await withAssets(
      {
        [ids[0]]: pendingAsset('QA-B-TWICE-1', 'QA-B twice one'),
        [ids[1]]: pendingAsset('QA-B-TWICE-2', 'QA-B twice two'),
      },
      async () => {
        await openApprovals(page)
        await expect(rowFor(page, 'QA-B-TWICE-2')).toBeVisible()

        // A slow network: writes are held back until the test lets them go.
        let release: () => void = () => undefined
        const released = new Promise<void>((resolve) => {
          release = resolve
        })
        await page.route(/\/Write\/channel/, async (route) => {
          await released
          await route.continue()
        })

        await page.getByRole('button', { name: 'Approve QA-B twice one' }).dblclick()

        // While the decision is saving, no other decision can be started.
        const other = rowFor(page, 'QA-B-TWICE-2')
        await expect(other.getByRole('button', { name: /^Approve/ })).toBeDisabled()
        await expect(other.getByRole('button', { name: /^Reject/ })).toBeDisabled()
        expect(await statusOf(ids[0])).toBe('pending')

        release()
        await expect(page.getByText('Approved QA-B twice one.')).toBeVisible()
        await expect(other.getByRole('button', { name: /^Approve/ })).toBeEnabled()
        await expect(other.getByRole('button', { name: /^Reject/ })).toBeEnabled()

        await expect.poll(() => statusOf(ids[0])).toBe('active')
        // Exactly one approval, and the neighbouring row was not caught by
        // the second click.
        expect(await historyOf(ids[0], 'status_update')).toHaveLength(1)
        expect(await historyOf(ids[1])).toHaveLength(0)
        expect(await statusOf(ids[1])).toBe('pending')

        await page.goto(`/assets/${ids[0]}`)
        const entries = page.getByRole('list', { name: 'History' }).getByRole('listitem')
        await expect(entries).toHaveCount(1)
        await expect(entries).toContainText('Status changed')
      },
    )
  })
})

test.describe('the table', () => {
  test('the asset ID opens the asset (APPR-10)', async ({ page }) => {
    const id = 'qa-b-appr-link'
    await withAssets(
      { [id]: pendingAsset('QA-B-LINK-1', 'QA-B linked hoist') },
      async () => {
        await openApprovals(page)
        await queue(page).getByRole('link', { name: 'QA-B-LINK-1', exact: true }).click()
        await expect(page).toHaveURL(new RegExp(`/assets/${id}$`))
        await expect(
          page.getByRole('heading', { name: 'QA-B linked hoist' }),
        ).toBeVisible()
        await expect(
          page.getByRole('paragraph').filter({ hasText: 'QA-B-LINK-1' }),
        ).toContainText('Pending')
      },
    )
  })

  test('pending assets written with different capitals are listed (APPR-11)', async ({
    page,
  }) => {
    const id = 'qa-b-appr-capital'
    await withAssets(
      { [id]: pendingAsset('QA-B-CAPITAL-1', 'QA-B capital P', { status: 'Pending' }) },
      async () => {
        await openApprovals(page)
        await expect(rowFor(page, 'QA-B-CAPITAL-1')).toBeVisible()

        await page.getByRole('button', { name: 'Approve QA-B capital P' }).click()
        await expect(page.getByText('Approved QA-B capital P.')).toBeVisible()
        await expect(rowFor(page, 'QA-B-CAPITAL-1')).toHaveCount(0)
        await expect.poll(() => statusOf(id)).toBe('active')
        expect(await historyOf(id, 'status_update')).toMatchObject([
          { actorId: accounts.admin.uid, metadata: { status: 'active' } },
        ])
      },
    )
  })
})
