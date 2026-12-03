// The dashboard: its figures, charts and recent activity. Cases from the QA
// catalogue (docs/qa/cases.json). Numbers are read from Firestore or from the
// page before a change, never typed in, so other tests' records do not matter.
import { expect, test, type Locator, type Page } from '@playwright/test'

import { accounts, emulatorDb, signInAsAdmin, statValue, waitForDoc } from './helpers'
import { choose, historyOf, open, removeAsset, withAsset } from './support'

const db = emulatorDb()

const AGGREGATION_REQUESTS = '**/*:runAggregationQuery*'

const tile = (page: Page, label: string) =>
  page.getByRole('group', { name: label, exact: true })

/** The number on a tile, once it has loaded. */
async function tileNumber(page: Page, label: string) {
  await expect(statValue(page, label)).toHaveText(/^[\d,]+$/)
  return Number((await statValue(page, label).innerText()).replaceAll(',', ''))
}

/** The rows of a ranking card as [label, count], in the order shown. */
async function ranking(list: Locator): Promise<[string, number][]> {
  const rows = await list.getByRole('listitem').allInnerTexts()
  return rows.map((row) => {
    const lines = row
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
    return [lines[0] ?? '', Number((lines.at(-1) ?? '').replaceAll(',', ''))]
  })
}

/** A stored reference as text: what the apps wrote where an id belongs. */
const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

async function allItems() {
  return (await db.collection('items').get()).docs.map((row) => row.data())
}

/**
 * Goes to an address inside the portal the way following a link does: the
 * app stays loaded. (page.goto loads the whole app again, which a test only
 * needs when the case is about a reload.)
 */
async function visit(page: Page, path: string) {
  await page.evaluate((to) => window.history.pushState(null, '', to), path)
}

async function openIssuesOn(page: Page, assetDocId: string) {
  await visit(page, `/assets/${assetDocId}`)
  await page.getByRole('tab', { name: 'Issues' }).click()
}

test.describe('figures', () => {
  test('the welcome line uses the first name (DASH-03)', async ({ page }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await expect(
      page.getByText('Welcome back, Aisha. Here is the inventory right now.', {
        exact: true,
      }),
    ).toBeVisible()
  })

  test('Assigned, Unassigned and Tagged show their share of all assets (DASH-04)', async ({
    page,
  }) => {
    await signInAsAdmin(page, accounts.admin.email)
    const total = await tileNumber(page, 'Total assets')
    const assigned = await tileNumber(page, 'Assigned')
    const unassigned = await tileNumber(page, 'Unassigned')
    const tagged = await tileNumber(page, 'Tagged with QR')

    const items = await allItems()
    expect(total).toBe(items.length)
    expect(assigned).toBe(
      items.filter((item) => text(item.assignedTo ?? item.assignedStaff) !== '').length,
    )
    expect(tagged).toBe(
      items.filter((item) => text(item.qrCodeUrl) !== '' || item.isTagged === true)
        .length,
    )
    expect(assigned + unassigned).toBe(total)

    const share = (part: number) => `${Math.round((part / total) * 100)}% of all assets`
    await expect(tile(page, 'Assigned')).toContainText(share(assigned))
    await expect(tile(page, 'Unassigned')).toContainText(share(unassigned))
    await expect(tile(page, 'Tagged with QR')).toContainText(share(tagged))
  })

  test('the pending link disappears when nothing is pending (DASH-06)', async ({
    page,
  }) => {
    await withAsset('qa-a-dash06', { assetId: 'QA-A-DASH06', status: 'pending' }, () =>
      (async () => {
        const waiting = await db
          .collection('items')
          .where('status', '==', 'pending')
          .get()
        const others = waiting.docs.filter((row) => row.id !== 'qa-a-dash06')
        const historyBefore = new Set(
          (await db.collection('history').get()).docs.map((row) => row.id),
        )
        try {
          await signInAsAdmin(page, accounts.admin.email)
          expect(await tileNumber(page, 'Pending approval')).toBe(waiting.size)
          await expect(
            tile(page, 'Pending approval').getByRole('link', {
              name: 'Review pending assets',
            }),
          ).toBeVisible()

          await open(page, 'Approvals')
          await expect(
            page.getByRole('row').filter({ hasText: 'QA-A-DASH06' }),
          ).toBeVisible()
          await page.getByRole('checkbox', { name: 'Select all rows' }).click()
          await page.getByRole('button', { name: /^Approve \d+ selected$/ }).click()
          await expect(page.getByText(/^Approved \d+ assets?\.$/)).toBeVisible()
          await expect(page.getByText('Nothing is waiting for approval.')).toBeVisible()

          await open(page, 'Dashboard')
          await expect(statValue(page, 'Pending approval')).toHaveText('0')
          await expect(
            page.getByRole('link', { name: 'Review pending assets' }),
          ).toHaveCount(0)
          await expect
            .poll(
              async () =>
                (await db.collection('items').where('status', '==', 'pending').get())
                  .size,
            )
            .toBe(0)
        } finally {
          // The seeded queue goes back to waiting, without the rows this made.
          await Promise.all(others.map((row) => row.ref.set(row.data())))
          const history = await db.collection('history').get()
          await Promise.all(
            history.docs
              .filter(
                (row) =>
                  !historyBefore.has(row.id) &&
                  others.some((other) => other.id === row.data().itemId),
              )
              .map((row) => row.ref.delete()),
          )
        }
      })(),
    )
  })
})

test.describe('open issues', () => {
  test('counts an issue once reported, and not once resolved (DASH-07)', async ({
    page,
  }) => {
    await withAsset('qa-a-dash07', { assetId: 'QA-A-DASH07' }, async () => {
      try {
        await signInAsAdmin(page, accounts.admin.email)
        const before = await tileNumber(page, 'Open issues')

        await openIssuesOn(page, 'qa-a-dash07')
        await page.getByLabel('Issue title').fill('QA-A Brake light')
        await page.getByRole('button', { name: 'Report issue' }).click()
        const issues = page.getByRole('list', { name: 'Issues' })
        await expect(issues).toContainText('QA-A Brake light')
        await waitForDoc('issues', 'title', 'QA-A Brake light')

        // The dashboard, loaded afresh.
        await page.goto('/')
        expect(await tileNumber(page, 'Open issues')).toBe(before + 1)

        await openIssuesOn(page, 'qa-a-dash07')
        await issues.getByRole('button', { name: 'Resolve' }).click()
        await expect(issues).toContainText('Resolved')
        await waitForDoc(
          'issues',
          'title',
          'QA-A Brake light',
          (data) => data.status === 'closed',
        )

        await page.goto('/')
        expect(await tileNumber(page, 'Open issues')).toBe(before)
      } finally {
        const made = await db
          .collection('issues')
          .where('itemId', '==', 'qa-a-dash07')
          .get()
        await Promise.all(made.docs.map((row) => row.ref.delete()))
      }
    })
  })

  test('counts an issue written without a status (DASH-08)', async ({ page }) => {
    const issue = db.doc('issues/qa-a-dash08')
    try {
      await signInAsAdmin(page, accounts.admin.email)
      const before = await tileNumber(page, 'Open issues')

      await issue.set({ title: 'QA-A no status', itemId: 'qa-a-dash08-asset' })
      await page.reload()
      expect(await tileNumber(page, 'Open issues')).toBe(before + 1)
    } finally {
      await issue.delete()
    }
  })

  test('a failed count shows one clear message (DASH-09)', async ({ page }) => {
    // What the tile should read once counting works: every issue that is
    // not closed.
    const all = await db.collection('issues').get()
    const open = all.docs.filter((row) => row.data().status !== 'closed').length

    // Counting is refused from the start, so the dashboard's first try fails.
    await page.route(AGGREGATION_REQUESTS, (route) => route.abort())
    await signInAsAdmin(page, accounts.admin.email)
    const issues = tile(page, 'Open issues')
    await expect(issues.getByText('Could not load the count.')).toBeVisible()
    // Nothing else in the tile: no number, and no loading shimmer.
    await expect(issues.locator('[data-value]')).toHaveText('—')
    await expect(issues.locator('[data-slot="skeleton"]')).toHaveCount(0)
    // The rest of the dashboard is not affected.
    await tileNumber(page, 'Total assets')
    await expect(page.getByRole('alert')).toHaveCount(0)

    await page.unroute(AGGREGATION_REQUESTS)
    await issues.getByRole('button', { name: 'Try again' }).click()
    expect(await tileNumber(page, 'Open issues')).toBe(open)
    await expect(issues.getByText('Could not load the count.')).toHaveCount(0)
  })
})

test.describe('breakdowns', () => {
  test('"Assets by status" lists every status, including unrecognised ones (DASH-10)', async ({
    page,
  }) => {
    await signInAsAdmin(page, accounts.admin.email)
    const total = await tileNumber(page, 'Total assets')
    const card = page.getByRole('region', { name: 'Assets by status' })
    const shown = await ranking(card)

    // What Firestore holds: real statuses by their name ("available" is an
    // old word for active), anything else as it was stored.
    const known = ['active', 'pending', 'inactive', 'maintenance', 'retired', 'rejected']
    const counts = new Map<string, number>()
    for (const item of await allItems()) {
      const stored = text(item.status)
      const status =
        stored.toLowerCase() === 'available' ? 'active' : stored.toLowerCase()
      const label = known.includes(status)
        ? status.charAt(0).toUpperCase() + status.slice(1)
        : stored
      counts.set(label, (counts.get(label) ?? 0) + 1)
    }
    expect(new Map(shown)).toEqual(counts)
    expect(shown.reduce((sum, [, count]) => sum + count, 0)).toBe(total)

    // The imported vehicles' "In Use" is not a status; it keeps its spelling.
    expect(counts.get('In Use')).toBeGreaterThan(0)
    await expect(
      card.getByRole('listitem').filter({ hasText: 'In Use' }).getByTitle(/./),
    ).toHaveAttribute('title', 'Not a recognised status')

    // The ring has one slice per row. It is decoration for a screen reader,
    // so it can only be found by what the chart library draws.
    await expect(card.locator('svg path.recharts-sector')).toHaveCount(shown.length)
  })

  test('departments and categories are ranked by name, largest first (DASH-11, DASH-12)', async ({
    page,
  }) => {
    await signInAsAdmin(page, accounts.admin.email)
    const departments = page.getByRole('list', { name: 'Assets by department' })
    const categories = page.getByRole('list', { name: 'Top categories' })
    await expect(departments.getByRole('listitem').first()).toBeVisible()
    const noDepartmentBefore =
      (await ranking(departments)).find(([label]) => label === 'Unassigned')?.[1] ?? 0

    // Nine assets in departments nobody has heard of (four of them in
    // categories nobody has heard of) and two with no department, so there
    // are more groups than either card shows.
    const ids = Array.from({ length: 11 }, (_, index) => `qa-a-rank-${index}`)
    try {
      await Promise.all(
        ids.map((id, index) =>
          db.doc(`items/${id}`).set({
            assetId: `QA-A-RANK-${index}`,
            name: `QA-A ranking asset ${index}`,
            status: 'active',
            categoryId: index < 4 ? `QA-A category ${index}` : 'cat-equipment',
            ...(index < 9 ? { departmentId: `QA-A department ${index}` } : {}),
          }),
        ),
      )
      await expect
        .poll(async () => (await ranking(departments)).length, {
          message: 'the eight largest departments',
        })
        .toBe(8)

      const items = await allItems()
      const countOf = (field: 'department' | 'category', names: string[]) =>
        items.filter((item) =>
          names.includes(text(item[`${field}Id`] || item[field]).toLowerCase()),
        ).length
      const largestFirst = (rows: [string, number][]) =>
        rows.every(([, count], index) => index === 0 || count <= rows[index - 1][1])

      const byDepartment = await ranking(departments)
      expect(largestFirst(byDepartment)).toBe(true)
      // By name, never by the stored id, and "fleet" stored as a name counts
      // towards Fleet rather than making a row of its own.
      const labels = byDepartment.map(([label]) => label)
      expect(labels).toContain('Fleet')
      expect(labels).not.toContain('fleet')
      expect(labels.filter((label) => label.startsWith('dept-'))).toEqual([])
      expect(countOf('department', ['fleet'])).toBeGreaterThan(0)
      expect(new Map(byDepartment).get('Fleet')).toBe(
        countOf('department', ['dept-fleet', 'fleet']),
      )
      // Every asset without a department is in the one row.
      expect(byDepartment.filter(([label]) => label === 'Unassigned')).toEqual([
        ['Unassigned', noDepartmentBefore + 2],
      ])

      const byCategory = await ranking(categories)
      expect(byCategory).toHaveLength(5)
      expect(largestFirst(byCategory)).toBe(true)
      const categoryLabels = byCategory.map(([label]) => label)
      expect(categoryLabels).toContain('Vehicles')
      expect(categoryLabels).not.toContain('vehicles')
      expect(categoryLabels.filter((label) => label.startsWith('cat-'))).toEqual([])
      expect(countOf('category', ['vehicles'])).toBeGreaterThan(0)
      expect(new Map(byCategory).get('Vehicles')).toBe(
        countOf('category', ['cat-vehicles', 'vehicles']),
      )
    } finally {
      await Promise.all(ids.map((id) => removeAsset(id)))
    }
  })
})

test.describe('activity', () => {
  test('"Activity, last 7 days" charts today\'s changes and links to Analytics (DASH-13)', async ({
    page,
  }) => {
    await withAsset('qa-a-dash13', { assetId: 'QA-A-DASH13' }, async () => {
      await signInAsAdmin(page, accounts.admin.email)
      await visit(page, '/assets/qa-a-dash13')
      await page.getByRole('button', { name: 'Change status' }).click()
      await page.getByRole('menuitem', { name: 'Maintenance', exact: true }).click()
      await expect(page.getByText('Status changed to Maintenance.')).toBeVisible()
      await expect
        .poll(async () => (await historyOf('qa-a-dash13', 'status_update')).length)
        .toBe(1)

      await page.goto('/')
      const card = page.getByRole('region', { name: 'Activity, last 7 days' })
      const chart = card.getByRole('img', { name: 'Activity over the last 7 days' })
      await expect(chart).toBeVisible()

      // Today's point is the last one; pointing at it shows its number.
      const midnight = new Date()
      midnight.setHours(0, 0, 0, 0)
      const today = await db
        .collection('history')
        .where('timestamp', '>=', midnight)
        .get()
      expect(today.size).toBeGreaterThan(0)
      await chart.locator('.recharts-line-dot').last().hover()
      await expect(chart.locator('.recharts-tooltip-wrapper')).toContainText(
        new RegExp(`Actions\\s*:\\s*${today.size}$`),
      )

      await card.getByRole('link', { name: 'Open analytics' }).click()
      await expect(
        page.getByRole('heading', { level: 1, name: 'Analytics' }),
      ).toBeVisible()
      await expect(page).toHaveURL(/\/analytics$/)
    })
  })

  test('"Recent activity" lists the newest changes with names (DASH-14)', async ({
    page,
  }) => {
    await withAsset(
      'qa-a-dash14a',
      { assetId: 'QA-A-DASH14A', name: 'QA-A grinder' },
      () =>
        withAsset(
          'qa-a-dash14b',
          { assetId: 'QA-A-DASH14B', name: 'QA-A torque wrench' },
          async () => {
            await signInAsAdmin(page, accounts.admin.email)
            await visit(page, '/assets/qa-a-dash14a')
            await page.getByRole('button', { name: 'Change status' }).click()
            await page.getByRole('menuitem', { name: 'Maintenance', exact: true }).click()
            await expect(page.getByText('Status changed to Maintenance.')).toBeVisible()

            await visit(page, '/assets/qa-a-dash14b')
            await page.getByRole('button', { name: 'Check out' }).click()
            await choose(page, 'Handed to', 'Sara Ali')
            await page.getByRole('button', { name: 'Check out' }).last().click()
            await expect(page.getByText('Checked out to Sara Ali.')).toBeVisible()
            await expect
              .poll(async () => (await historyOf('qa-a-dash14b', 'check_out')).length)
              .toBe(1)

            await page.goto('/')
            const rows = page
              .getByRole('list', { name: 'Recent activity' })
              .getByRole('listitem')
            const when = /[A-Z][a-z]{2} \d{2}, \d{4}, \d{2}:\d{2} [AP]M$/
            // Newest first: the check-out was made after the status change.
            await expect(rows.nth(0)).toContainText('Checked out to Sara Ali')
            await expect(rows.nth(0)).toContainText('QA-A torque wrench')
            await expect(rows.nth(0)).toContainText('Aisha Admin')
            await expect(rows.nth(0)).toContainText(when)
            await expect(rows.nth(1)).toContainText('Status changed')
            await expect(rows.nth(1)).toContainText('QA-A grinder')
            await expect(rows.nth(1)).toContainText('Aisha Admin')
            await expect(rows.nth(1)).toContainText(when)
            expect(await rows.count()).toBeLessThanOrEqual(10)
          },
        ),
    )
  })

  test('"Recent activity" shows at most ten rows, and says so when nothing has happened (DASH-14, DASH-15)', async ({
    page,
  }) => {
    // Whatever history other tests left is set aside and put back as it was.
    const kept = (await db.collection('history').get()).docs
    const made = Array.from({ length: 12 }, (_, index) =>
      db.doc(`history/qa-a-dash15-${index}`),
    )
    try {
      await Promise.all(kept.map((row) => row.ref.delete()))
      await signInAsAdmin(page, accounts.admin.email)
      const card = page.getByRole('region', { name: 'Recent activity' })
      await expect(card.getByText('Nothing has happened yet.')).toBeVisible()
      await expect(card.getByRole('listitem')).toHaveCount(0)

      await Promise.all(
        made.map((row, index) =>
          row.set({
            itemId: 'qa-a-dash15-asset',
            action: 'update',
            actorId: accounts.admin.uid,
            metadata: { name: `QA-A change ${index}` },
            timestamp: new Date(Date.now() - index * 60_000),
          }),
        ),
      )
      await page.reload()
      const rows = card.getByRole('listitem')
      await expect(rows).toHaveCount(10)
      await expect(rows.first()).toContainText('QA-A change 0')
      await expect(rows.last()).toContainText('QA-A change 9')
    } finally {
      await Promise.all(made.map((row) => row.delete()))
      await Promise.all(kept.map((row) => row.ref.set(row.data())))
    }
  })

  test('recent activity never shows a raw account code (DASH-16)', async ({ page }) => {
    await withAsset('qa-a-dash16', { assetId: 'QA-A-DASH16', name: 'QA-A jack' }, () =>
      (async () => {
        // removeAsset takes this row away with the asset.
        await db.doc('history/qa-a-dash16-row').set({
          itemId: 'qa-a-dash16',
          action: 'update',
          actorId: 'ghost-user',
          metadata: { fields: ['name'] },
          timestamp: new Date(),
        })
        await signInAsAdmin(page, accounts.admin.email)
        const row = page
          .getByRole('list', { name: 'Recent activity' })
          .getByRole('listitem')
          .filter({ hasText: 'QA-A jack' })
        await expect(row).toContainText('Item updated')
        await expect(row).toContainText('Unknown user')
        await expect(page.getByText('ghost-user')).toHaveCount(0)

        // The same words as the History tab on the asset.
        await visit(page, '/assets/qa-a-dash16')
        const history = page.getByRole('list', { name: 'History' })
        await expect(history).toContainText('Unknown user')
        await expect(page.getByText('ghost-user')).toHaveCount(0)
      })(),
    )
  })
})
