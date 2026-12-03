// Data audit: the collection counts, their samples, and the asset
// data-quality findings (QA catalogue cases AUDIT-02 to AUDIT-07).
import { expect, test, type Page } from '@playwright/test'

import { accounts, emulatorDb, signIn, signInAsAdmin } from './helpers'
import { open, withAsset } from './support'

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
  for (const section of ['Data audit', 'Settings']) {
    await page.getByRole('link', { name: section, exact: true }).click()
    await expect(page.getByRole('heading', { name: section, exact: true })).toBeVisible({
      timeout: 60_000,
    })
  }
  await page.close()
})

/** The collections the page counts, as listed in src/routes/_app/audit.tsx. */
const COLLECTIONS = [
  'items',
  'history',
  'issues',
  'comments',
  'users',
  'staff',
  'permissionSets',
  'departments',
  'categories',
  'locations',
  'stocktakes',
  'assetCounter',
  'system',
  'subDepartments',
  'sub_departments',
  'vehicle_checkinout',
  'vehicle_maintenance',
]

const KNOWN_STATUSES = [
  'active',
  'pending',
  'inactive',
  'maintenance',
  'retired',
  'rejected',
]

const quality = (page: Page) => page.getByRole('region', { name: 'Asset data quality' })
/** A collection's line under "Collections": its name and its count. */
const entry = (page: Page, name: string) =>
  page
    .getByRole('region', { name: 'Collections' })
    .getByRole('button')
    .filter({ hasText: new RegExp(`^${name}(\\d|Could|$)`) })

/** The count a collection's line shows, once it is a number. */
async function shownCount(page: Page, name: string) {
  await expect(entry(page, name)).toHaveText(new RegExp(`^${name}[\\d,]+$`))
  const text = await entry(page, name).innerText()
  return Number(text.replace(name, '').replaceAll(',', '').trim())
}

const countOf = async (path: string) =>
  (await db.collection(path).count().get()).data().count

/** One finding as the page prints it: title, count and example asset IDs. */
async function findings(page: Page) {
  const lines = await quality(page).getByRole('listitem').allInnerTexts()
  return lines.map((text) => {
    const parts = text
      .split('\n')
      .map((part) => part.trim())
      .filter((part) => part !== '')
    const heading = /^(.+): ([\d,]+)$/.exec(parts[0] ?? '')
    const last = parts.at(-1) ?? ''
    return {
      title: heading?.[1] ?? '',
      count: Number((heading?.[2] ?? 'NaN').replaceAll(',', '')),
      more: last.endsWith(', …'),
      examples: last.replace(/, …$/, '').split(', '),
    }
  })
}

test.describe('data audit', () => {
  test("a collection's sample shows its first records (AUDIT-05)", async ({ page }) => {
    expect(await countOf('items')).toBeGreaterThan(5)
    expect(await countOf('stocktakes')).toBe(0)

    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'Data audit')

    await entry(page, 'items').click()
    const sample = page.getByRole('dialog', { name: 'items' })
    await expect(sample.getByText('The first few documents, as stored.')).toBeVisible()
    // No more than five, each under its document id, printed as stored.
    const records = sample.getByRole('listitem')
    await expect(records).toHaveCount(5)
    const firstId = (await records.first().locator('p').innerText()).trim()
    const stored = (await db.doc(`items/${firstId}`).get()).data() ?? {}
    const shown = JSON.parse(await records.first().locator('pre').innerText()) as Record<
      string,
      unknown
    >
    expect(shown.name).toEqual(stored.name)
    expect(shown.status).toEqual(stored.status)
    expect(shown.assetId).toEqual(stored.assetId)
    await sample.getByRole('button', { name: 'Close' }).click()
    await expect(sample).toHaveCount(0)

    // Dates are printed as text a person can read.
    await entry(page, 'users').click()
    const people = page.getByRole('dialog', { name: 'users' })
    await expect(people.getByRole('listitem')).toHaveCount(5)
    const profile = JSON.parse(
      await people.getByRole('listitem').first().locator('pre').innerText(),
    ) as Record<string, unknown>
    expect(String(profile.createdAt)).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/)
    await people.getByRole('button', { name: 'Close' }).click()
    await expect(people).toHaveCount(0)

    await expect(entry(page, 'stocktakes')).toHaveText('stocktakes0')
    await entry(page, 'stocktakes').click()
    const empty = page.getByRole('dialog', { name: 'stocktakes' })
    await expect(empty.getByText('The first few documents, as stored.')).toBeVisible()
    await expect(empty.getByText('This collection is empty.')).toBeVisible()
    await expect(empty.getByRole('listitem')).toHaveCount(0)
  })

  test('a load failure is reported instead of loading for ever (AUDIT-07)', async ({
    page,
  }) => {
    const who = accounts.secondAdmin
    // An inactive staff record makes the rules refuse this account's reads,
    // which is how the lists the checks need fail to load here.
    const lock = db.doc(`staff/${who.uid}`)
    try {
      // Sign in straight onto a page that loads none of those lists.
      await page.goto('/settings')
      await signIn(page, who.email)
      await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
      await lock.set({ displayName: who.displayName, isActive: false })

      await open(page, 'Data audit')
      const failure = quality(page).getByRole('alert')
      await expect(failure).toContainText(
        /Could not load the .+, so the checks cannot run\./,
      )
      await expect(failure).toContainText('assets')
      // Neither findings nor a clean bill of health are made up.
      await expect(quality(page).getByRole('listitem')).toHaveCount(0)
      await expect(quality(page).getByText(/Nothing to fix/)).toHaveCount(0)
      await expect(entry(page, 'items')).toHaveText('itemsCould not count')

      await lock.delete()
      await failure.getByRole('button', { name: 'Try again' }).click()
      await expect(quality(page).getByText('Assets with no name: 1')).toBeVisible()
      await expect(quality(page).getByRole('alert')).toHaveCount(0)
      await page.getByRole('button', { name: 'Refresh counts' }).click()
      expect(await shownCount(page, 'items')).toBe(await countOf('items'))
    } finally {
      await lock.delete()
    }
  })
})

test.describe('data audit: the finer points', () => {
  test('"Refresh counts" counts again (AUDIT-02)', async ({ page }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'Data audit')
    const before = await shownCount(page, 'items')
    expect(before).toBe(await countOf('items'))

    await withAsset('qa-c-audit-count', { assetId: 'QA-C-AUDIT-COUNT' }, async () => {
      // Nothing changes until asked: the counts are not live.
      await expect(entry(page, 'items')).toHaveText(`items${before}`)

      // Hold the answers back for a moment, to see the button while it works.
      let release: () => void = () => undefined
      const held = new Promise<void>((resolve) => (release = resolve))
      await page.route(/runAggregationQuery/, async (route) => {
        await held
        await route.continue()
      })
      const refresh = page.getByRole('button', { name: 'Refresh counts' })
      try {
        await expect(refresh).toBeEnabled()
        await refresh.click()
        await expect(refresh).toBeDisabled()
      } finally {
        release()
      }
      await expect(refresh).toBeEnabled()
      await expect(entry(page, 'items')).toHaveText(`items${before + 1}`)
      await page.unroute(/runAggregationQuery/)
    })
  })

  test('each finding gives its count and a few example assets (AUDIT-03)', async ({
    page,
  }) => {
    const assets = (await db.collection('items').get()).docs.map((row) => row.data())
    const oddStatuses = assets.filter((asset) => {
      const status =
        typeof asset.status === 'string' ? asset.status.trim().toLowerCase() : ''
      return !KNOWN_STATUSES.includes(status === 'available' ? 'active' : status)
    })
    expect(oddStatuses.length).toBeGreaterThan(5)

    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'Data audit')
    await expect(quality(page).getByText('Assets with no name: 1')).toBeVisible()

    const found = await findings(page)
    expect(found.length).toBeGreaterThan(0)
    for (const finding of found) {
      // "{title}: {count}", then up to five asset IDs, then ", …" if there are more.
      expect(finding.title).not.toBe('')
      expect(finding.count).toBeGreaterThan(0)
      expect(finding.examples).toHaveLength(Math.min(finding.count, 5))
      expect(finding.more).toBe(finding.count > 5)
    }

    const byTitle = new Map(found.map((finding) => [finding.title, finding]))
    expect(byTitle.get('Assets with no name')).toMatchObject({
      count: 1,
      examples: ['NO-NAME-1'],
      more: false,
    })
    // The imported vehicles, whose status is "In Use".
    const statuses = byTitle.get('Statuses that are not a real status')
    expect(statuses).toMatchObject({ count: oddStatuses.length, more: true })
    const oddIds = oddStatuses.map((asset) => String(asset.assetId))
    for (const example of statuses?.examples ?? []) expect(oddIds).toContain(example)
    // And the same vehicles store their department and category by name.
    for (const title of [
      'Departments stored by name instead of by record',
      'Categories stored by name instead of by record',
    ]) {
      const finding = byTitle.get(title)
      expect(finding?.count).toBeGreaterThanOrEqual(6)
      expect(finding?.examples).toContain('100001')
    }
  })

  test('a duplicated asset ID is reported (AUDIT-04)', async ({ page }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'Data audit')
    await expect(quality(page).getByText('Assets with no name: 1')).toBeVisible()
    await expect(quality(page).getByText(/Asset IDs used more than once/)).toHaveCount(0)

    await withAsset(
      'qa-c-audit-duplicate',
      { assetId: 'QA-2025-0001', name: 'QA-C second scanner' },
      async () => {
        const duplicate = quality(page)
          .getByRole('listitem')
          .filter({ hasText: 'Asset IDs used more than once' })
        await expect(duplicate).toContainText('Asset IDs used more than once: 1')
        const found = (await findings(page)).find(
          (finding) => finding.title === 'Asset IDs used more than once',
        )
        expect(found).toMatchObject({ count: 1, examples: ['QA-2025-0001'], more: false })

        // After a reload too.
        await page.reload()
        await expect(duplicate).toContainText('Asset IDs used more than once: 1')
      },
    )
  })

  test('collections the account cannot read show no count (AUDIT-06)', async ({
    page,
  }) => {
    // This profile has no permissions list, so the rules refuse it the users.
    await signInAsAdmin(page, accounts.legacyAdmin.email)
    await open(page, 'Data audit')

    await expect(entry(page, 'users')).toHaveText('usersCould not count')
    for (const name of COLLECTIONS.filter((path) => path !== 'users')) {
      expect(await shownCount(page, name)).toBe(await countOf(name))
    }
    // The checks do not need the users, so they still run.
    await expect(quality(page).getByText('Assets with no name: 1')).toBeVisible()
    await expect(quality(page).getByRole('alert')).toHaveCount(0)

    // Its sample cannot be read either, and says so.
    await entry(page, 'users').click()
    await expect(
      page
        .getByRole('dialog', { name: 'users' })
        .getByText('These documents could not be read.'),
    ).toBeVisible()
  })
})
