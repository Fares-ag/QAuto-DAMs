// Analytics: the time range, the asset figures, the activity figures and
// what the page says when it has nothing or cannot load (QA catalogue cases
// ANALYTICS-02 to ANALYTICS-10).
import { expect, test, type Page } from '@playwright/test'

import { accounts, emulatorDb, signIn, signInAsAdmin, statValue } from './helpers'
import { choose, open, withAsset } from './support'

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
  for (const section of ['Analytics', 'All assets']) {
    await page.getByRole('link', { name: section, exact: true }).click()
    await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible({
      timeout: 60_000,
    })
  }
  await page.close()
})

const RANGES = [
  { label: '7 days', param: '7d', words: 'last 7 days' },
  { label: '30 days', param: null, words: 'last 30 days' },
  { label: '90 days', param: '90d', words: 'last 90 days' },
  { label: '1 year', param: '1y', words: 'last 1 year' },
  { label: 'All time', param: 'all', words: 'all time' },
] as const

/** How the chosen range's link is marked for assistive technology. */
const CURRENT = /^(true|page)$/

const rangeLink = (page: Page, label: string) =>
  page.getByRole('group', { name: 'Time range' }).getByRole('link', { name: label })
/** A headline figure's box: its number and the line under it. */
const tile = (page: Page, label: string) =>
  page.getByRole('group', { name: label, exact: true })
const panel = (page: Page, title: string) =>
  page.getByRole('region', { name: title, exact: true })

/** Signs in and lands on `path`, in one page load. */
async function signInAt(page: Page, path: string) {
  await page.goto(path)
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await signIn(page, accounts.admin.email)
  await expect(page.getByRole('heading', { name: 'Analytics' })).toBeVisible()
}

/** Opens an asset's page from the asset list. */
async function openAsset(page: Page, assetId: string) {
  await open(page, 'All assets')
  await page.getByLabel('Search assets').fill(assetId)
  await page
    .getByRole('table', { name: 'Assets' })
    .getByRole('cell', { name: assetId, exact: true })
    .click()
  await expect(page).toHaveURL(/\/assets\/[^/?]+$/)
}

/** A figure as the tiles print it: "QAR 950", "QAR 12.5K", "QAR 3.2M". */
function compactQar(amount: number): string {
  if (amount >= 1_000_000) return `QAR ${(amount / 1_000_000).toFixed(1)}M`
  if (amount >= 1_000) return `QAR ${(amount / 1_000).toFixed(1)}K`
  return `QAR ${amount.toFixed(0)}`
}

/** A ranking panel's rows, as label and number. */
async function ranking(page: Page, title: string) {
  const rows = await page.getByRole('list', { name: title }).getByRole('listitem').all()
  const entries: { label: string; value: number }[] = []
  for (const row of rows) {
    const text = (await row.innerText()).trim()
    const match = /^([\s\S]*?)\s*([\d,]+)$/.exec(text)
    entries.push({
      label: (match?.[1] ?? text).trim(),
      value: Number((match?.[2] ?? 'NaN').replaceAll(',', '')),
    })
  }
  return entries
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

async function allAssets() {
  return (await db.collection('items').get()).docs.map((row) => row.data())
}

/** Runs with the history collection empty, then puts back what was there. */
async function withoutHistory(run: () => Promise<void>) {
  const snapshot = await db.collection('history').get()
  const saved = snapshot.docs.map((row) => ({ ref: row.ref, data: row.data() }))
  for (let start = 0; start < saved.length; start += 400) {
    const batch = db.batch()
    for (const row of saved.slice(start, start + 400)) batch.delete(row.ref)
    await batch.commit()
  }
  try {
    await run()
  } finally {
    for (let start = 0; start < saved.length; start += 400) {
      const batch = db.batch()
      for (const row of saved.slice(start, start + 400)) batch.set(row.ref, row.data)
      await batch.commit()
    }
  }
}

test.describe('analytics', () => {
  test('the time range is kept in the address and named on the figures (ANALYTICS-02)', async ({
    page,
  }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'Analytics')
    // Thirty days to begin with, and nothing in the address for it.
    await expect(rangeLink(page, '30 days')).toHaveAttribute('aria-current', CURRENT)
    await expect(page).toHaveURL(/\/analytics$/)

    for (const range of [RANGES[0], RANGES[2], RANGES[3], RANGES[4], RANGES[1]]) {
      await rangeLink(page, range.label).click()
      await expect(rangeLink(page, range.label)).toHaveAttribute('aria-current', CURRENT)
      // The others are not marked. (The default, 30 days, is left out of this:
      // its link always carries aria-current="page", whatever is chosen.)
      for (const other of RANGES) {
        if (other.label === range.label || other.param === null) continue
        await expect(rangeLink(page, other.label)).not.toHaveAttribute('aria-current')
      }
      await expect(page).toHaveURL(
        range.param === null
          ? /\/analytics$/
          : new RegExp(`/analytics\\?range=${range.param}$`),
      )
      await expect(tile(page, 'Activity')).toContainText(
        `History entries, ${range.words}`,
      )
      const capitalised = range.words.charAt(0).toUpperCase() + range.words.slice(1)
      await expect(tile(page, 'Check-outs')).toContainText(capitalised)
      await expect(tile(page, 'Check-ins')).toContainText(capitalised)
    }

    await rangeLink(page, '1 year').click()
    await expect(page).toHaveURL(/\/analytics\?range=1y$/)
    await page.reload()
    await expect(rangeLink(page, '1 year')).toHaveAttribute('aria-current', CURRENT)
    await expect(page).toHaveURL(/\/analytics\?range=1y$/)
    await expect(tile(page, 'Activity')).toContainText('History entries, last 1 year')
  })

  test('the asset tiles match the inventory (ANALYTICS-04)', async ({ page }) => {
    const assets = await allAssets()
    const prices = assets
      .map((asset) => asset.purchasePrice as unknown)
      .filter((price) => typeof price === 'number')
    const totalValue = prices.reduce((sum, price) => sum + price, 0)
    const currentValues = assets
      .map(
        (asset) =>
          (asset.customFields as { currentValue?: unknown } | undefined)?.currentValue,
      )
      .filter((value) => typeof value === 'number' && value > 0) as number[]
    const currentValue = currentValues.reduce((sum, value) => sum + value, 0)
    // The demo data has both kinds: priced assets, and imported ones that
    // only carry today's value.
    expect(prices.length).toBeGreaterThan(0)
    expect(currentValues.length).toBeGreaterThan(0)
    expect(prices.length).toBeLessThan(assets.length)

    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'Analytics')

    await expect(statValue(page, 'Total assets')).toHaveText(String(assets.length))
    await expect(statValue(page, 'Total value')).toHaveText(compactQar(totalValue))
    await expect(tile(page, 'Total value')).toContainText(
      `Purchase price of ${prices.length} priced assets`,
    )
    await expect(statValue(page, 'Average value')).toHaveText(
      compactQar(totalValue / prices.length),
    )
    await expect(tile(page, 'Average value')).toContainText(
      'Per asset that has a purchase price',
    )
    await expect(statValue(page, 'Current value')).toHaveText(compactQar(currentValue))
    await expect(tile(page, 'Current value')).toContainText(
      `Recorded for ${currentValues.length} assets; not included in total value`,
    )
  })

  test('activity, check-outs and check-ins count what was done (ANALYTICS-05)', async ({
    page,
  }) => {
    const figure = async (label: string) =>
      Number((await statValue(page, label).innerText()).replaceAll(',', ''))

    await withAsset(
      'qa-c-analytics-busy',
      { assetId: 'QA-C-ANALYTICS-BUSY', name: 'QA-C busy jack' },
      async () => {
        await signInAt(page, '/analytics?range=7d')
        const before = {
          activity: await figure('Activity'),
          checkOuts: await figure('Check-outs'),
          checkIns: await figure('Check-ins'),
        }

        // Out, back in, and a change of status.
        await openAsset(page, 'QA-C-ANALYTICS-BUSY')
        await page.getByRole('button', { name: 'Check out' }).click()
        await choose(page, 'Handed to', 'Ahmed Khan')
        await page.getByRole('dialog').getByRole('button', { name: 'Check out' }).click()
        await expect(page.getByText('Checked out to Ahmed Khan.')).toBeVisible()
        await page.getByRole('button', { name: 'Check in' }).click()
        await page.getByRole('dialog').getByRole('button', { name: 'Check in' }).click()
        await expect(page.getByText('QA-C busy jack is checked in.')).toBeVisible()
        await page.getByRole('button', { name: 'Change status' }).click()
        await page.getByRole('menuitem', { name: 'Maintenance', exact: true }).click()
        await expect(page.getByText('Status changed to Maintenance.')).toBeVisible()
        await expect
          .poll(
            async () =>
              (
                await db
                  .collection('history')
                  .where('itemId', '==', 'qa-c-analytics-busy')
                  .get()
              ).size,
          )
          .toBe(3)

        // The figures are read when the page loads: load it afresh.
        await page.goto('/analytics?range=7d')
        await expect(statValue(page, 'Activity')).toHaveText(String(before.activity + 3))
        await expect(statValue(page, 'Check-outs')).toHaveText(
          String(before.checkOuts + 1),
        )
        await expect(statValue(page, 'Check-ins')).toHaveText(String(before.checkIns + 1))

        // Today is on the daily chart, and the person is named, not shown as a code.
        await expect(panel(page, 'Daily activity')).toContainText(
          'History entries per day, last 7 days',
        )
        await expect(
          page.getByRole('img', { name: 'Daily activity, last 7 days' }),
        ).toBeVisible()
        const staff = await ranking(page, 'Most active staff')
        const me = staff.find((entry) => entry.label === accounts.admin.displayName)
        expect(me?.value).toBeGreaterThanOrEqual(3)
        expect(staff.map((entry) => entry.label)).not.toContain(accounts.admin.uid)
      },
    )
  })

  test('assets that store a department or category by name are grouped with the real one (ANALYTICS-08)', async ({
    page,
  }) => {
    const assets = await allAssets()
    const count = (key: string, legacy: string, id: string, name: string) =>
      assets.filter((asset) => {
        const reference = stored(asset[key]) || stored(asset[legacy])
        return reference === id || reference.toLowerCase() === name.toLowerCase()
      }).length
    const fleet = count('departmentId', 'department', 'dept-fleet', 'Fleet')
    const vehicles = count('categoryId', 'category', 'cat-vehicles', 'Vehicles')
    // More than the ones that point at the record by its id.
    expect(fleet).toBeGreaterThan(
      assets.filter((asset) => asset.departmentId === 'dept-fleet').length,
    )
    expect(vehicles).toBeGreaterThan(
      assets.filter((asset) => asset.categoryId === 'cat-vehicles').length,
    )

    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'Analytics')

    const departments = await ranking(page, 'Assets by department')
    expect(departments).toContainEqual({ label: 'Fleet', value: fleet })
    // One row each: no second "fleet" beside "Fleet".
    const departmentNames = departments.map((entry) => entry.label.toLowerCase())
    expect(new Set(departmentNames).size).toBe(departmentNames.length)
    expect(departments.map((entry) => entry.label)).not.toContain('fleet')
    expect(departments.map((entry) => entry.label)).not.toContain('dept-fleet')
    expect(departments.reduce((sum, entry) => sum + entry.value, 0)).toBe(assets.length)

    const categories = await ranking(page, 'Assets by category')
    expect(categories).toContainEqual({ label: 'Vehicles', value: vehicles })
    const categoryNames = categories.map((entry) => entry.label.toLowerCase())
    expect(new Set(categoryNames).size).toBe(categoryNames.length)
    expect(categories.map((entry) => entry.label)).not.toContain('vehicles')
    expect(categories.reduce((sum, entry) => sum + entry.value, 0)).toBe(assets.length)
  })

  test('a failure to load activity is reported, and the asset figures still show (ANALYTICS-10)', async ({
    page,
  }) => {
    const who = accounts.secondAdmin
    // An inactive staff record makes the rules refuse this account's reads,
    // which is how the history fails to load here.
    const lock = db.doc(`staff/${who.uid}`)
    const total = (await allAssets()).length
    try {
      await page.goto('/')
      await signIn(page, who.email)
      await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
      // The dashboard loads the assets and the lists they refer to: have
      // them in before the lock.
      await expect(statValue(page, 'Total assets')).toHaveText(String(total))
      await lock.set({ displayName: who.displayName, isActive: false })

      await open(page, 'Analytics')
      const failure = page
        .getByRole('alert')
        .filter({ hasText: 'Could not load the activity history.' })
      await expect(failure).toBeVisible()
      // Dashes and a plain sentence, not grey placeholders for ever.
      for (const label of ['Activity', 'Check-outs', 'Check-ins']) {
        await expect(statValue(page, label)).toHaveText('—')
      }
      for (const title of ['Monthly activity', 'Most active staff']) {
        await expect(panel(page, title)).toContainText(
          'Could not load this. Use “Try again” at the top of the page.',
        )
      }
      // What comes from the assets is all there.
      await expect(statValue(page, 'Total assets')).toHaveText(String(total))
      await expect(statValue(page, 'Total value')).toHaveText(/^QAR /)
      expect((await ranking(page, 'Assets by department')).length).toBeGreaterThan(0)
      expect((await ranking(page, 'Assets by category')).length).toBeGreaterThan(0)

      await lock.delete()
      await failure.getByRole('button', { name: 'Try again' }).click()
      await expect(statValue(page, 'Activity')).toHaveText(/^[\d,]+$/)
      await expect(statValue(page, 'Check-outs')).toHaveText(/^[\d,]+$/)
      await expect(failure).toHaveCount(0)
      await expect(panel(page, 'Monthly activity')).not.toContainText('Could not load')
    } finally {
      await lock.delete()
    }
  })
})

test.describe('analytics: the finer points', () => {
  test('an unknown range in the address falls back to 30 days (ANALYTICS-03)', async ({
    page,
  }) => {
    await signInAt(page, '/analytics?range=bogus')
    await expect(rangeLink(page, '30 days')).toHaveAttribute('aria-current', CURRENT)
    for (const other of RANGES) {
      if (other.param === null) continue
      await expect(rangeLink(page, other.label)).not.toHaveAttribute('aria-current')
    }
    await expect(tile(page, 'Activity')).toContainText('History entries, last 30 days')
    await expect(statValue(page, 'Activity')).toHaveText(/^[\d,]+$/)
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

  test('"Daily activity" shows only for the shorter ranges (ANALYTICS-06)', async ({
    page,
  }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'Analytics')

    for (const range of RANGES) {
      await rangeLink(page, range.label).click()
      // Once the figures for this range are in.
      await expect(statValue(page, 'Activity')).toHaveText(/^[\d,]+$/)
      await expect(tile(page, 'Activity')).toContainText(range.words)
      await expect(panel(page, 'Monthly activity')).toContainText(
        `History entries per month, ${range.words}`,
      )
      const daily = panel(page, 'Daily activity')
      if (range.param === '1y' || range.param === 'all') {
        await expect(daily).toHaveCount(0)
      } else {
        await expect(daily).toContainText(`History entries per day, ${range.words}`)
        await expect(
          page.getByRole('img', { name: `Daily activity, ${range.words}` }),
        ).toBeVisible()
      }
    }
  })

  test('panels with nothing to show say so (ANALYTICS-07)', async ({ page }) => {
    await withoutHistory(async () => {
      await signInAsAdmin(page, accounts.admin.email)
      await open(page, 'Analytics')

      await expect(statValue(page, 'Activity')).toHaveText('0')
      await expect(panel(page, 'Monthly activity')).toContainText(
        'No activity in this range.',
      )
      await expect(panel(page, 'Monthly activity').getByRole('img')).toHaveCount(0)
      await expect(panel(page, 'Most active staff')).toContainText(
        'No activity in this range.',
      )
      await expect(panel(page, 'Most active staff')).toContainText(
        '0 people made changes, last 30 days',
      )
      await expect(page.getByRole('list', { name: 'Most active staff' })).toHaveCount(0)

      // A panel that has something shows it: the demo assets have locations.
      const locations = await ranking(page, 'Assets by location')
      expect(locations.map((entry) => entry.label)).toEqual(
        expect.arrayContaining(['Main yard', 'Warehouse B']),
      )
      await expect(panel(page, 'Assets by location')).not.toContainText(
        'No asset has a location yet.',
      )
    })
  })

  test('open issues shows the current count (ANALYTICS-09)', async ({ page }) => {
    await withAsset(
      'qa-c-analytics-issue',
      { assetId: 'QA-C-ANALYTICS-ISSUE', name: 'QA-C leaky compressor' },
      async () => {
        try {
          await signInAt(page, '/analytics')
          await expect(statValue(page, 'Open issues')).toHaveText(/^[\d,]+$/)
          const before = Number(await statValue(page, 'Open issues').innerText())
          await expect(tile(page, 'Open issues')).toContainText('Right now')

          await openAsset(page, 'QA-C-ANALYTICS-ISSUE')
          await page.getByRole('tab', { name: 'Issues' }).click()
          await page.getByLabel('Issue title').fill('QA-C oil under the tank')
          await page.getByRole('button', { name: 'Report issue' }).click()
          await expect(
            page
              .getByRole('list', { name: 'Issues' })
              .getByText('QA-C oil under the tank'),
          ).toBeVisible()
          await expect
            .poll(
              async () =>
                (
                  await db
                    .collection('issues')
                    .where('itemId', '==', 'qa-c-analytics-issue')
                    .get()
                ).size,
            )
            .toBe(1)

          await page.goto('/analytics')
          await expect(statValue(page, 'Open issues')).toHaveText(String(before + 1))
          await expect(tile(page, 'Open issues')).toContainText('Right now')
        } finally {
          const issues = await db
            .collection('issues')
            .where('itemId', '==', 'qa-c-analytics-issue')
            .get()
          await Promise.all(issues.docs.map((row) => row.ref.delete()))
        }
      },
    )
  })
})
