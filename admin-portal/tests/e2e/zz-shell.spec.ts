// The app shell: sidebar, navigation drawer, search (Ctrl+K), theme, account
// menu and the fallback pages. Cases from the QA catalogue (docs/qa/cases.json).
import { expect, test, type Page } from '@playwright/test'

import { accounts, emulatorDb, signInAsAdmin } from './helpers'
import { open, removeAsset } from './support'

const db = emulatorDb()

const SECTIONS = [
  'Dashboard',
  'All assets',
  'Approvals',
  'QR labels',
  'Import',
  'Users',
  'Roles',
  'Staff',
  'Departments',
  'Locations',
  'Categories',
  'Reports',
  'Analytics',
  'Data audit',
  'Settings',
]

const SEARCH_PLACEHOLDER = 'Search assets by ID or name, or jump to a page…'

const palette = (page: Page) => page.getByRole('dialog', { name: 'Search' })
const paletteInput = (page: Page) => page.getByPlaceholder(SEARCH_PLACEHOLDER)
const isDark = (page: Page) =>
  page.evaluate(() => document.documentElement.classList.contains('dark'))

test.describe('navigation', () => {
  test('every sidebar link opens its page (SHELL-01)', async ({ page }) => {
    await signInAsAdmin(page, accounts.admin.email)
    const sidebar = page.getByRole('navigation', { name: 'Main' })
    // The links the case lists are the links the sidebar has, in that order.
    await expect(sidebar.getByRole('link')).toHaveText(SECTIONS)

    for (const section of SECTIONS) {
      const link = sidebar.getByRole('link', { name: section, exact: true })
      await link.click()
      await expect(
        page.getByRole('heading', { level: 1, name: section, exact: true }),
      ).toBeVisible()
      await expect(link).toHaveAttribute('aria-current', 'page')
      // Only one link is marked as the current page.
      await expect(sidebar.locator('[aria-current="page"]')).toHaveCount(1)
      await expect(
        page.getByRole('heading', { name: 'This page hit a problem' }),
      ).toHaveCount(0)
      await expect(page.getByRole('heading', { name: 'Page not found' })).toHaveCount(0)
      await expect(page.getByText(/^Could not load/)).toHaveCount(0)
    }
  })

  test('the navigation drawer works on a narrow screen (SHELL-02)', async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 800 })
    await signInAsAdmin(page, accounts.admin.email)

    // No sidebar at this width: the links are behind a button.
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden()
    const drawer = page.getByRole('dialog', { name: 'Navigation' })
    await expect(drawer).toBeHidden()

    await page.getByRole('button', { name: 'Open navigation' }).click()
    await expect(drawer).toBeVisible()
    await expect(drawer.getByRole('link')).toHaveText(SECTIONS)

    await drawer.getByRole('link', { name: 'Staff', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Staff' })).toBeVisible()
    await expect(drawer).toBeHidden()

    await page.getByRole('button', { name: 'Open navigation' }).click()
    await expect(drawer).toBeVisible()
    await drawer.getByRole('button', { name: 'Close' }).click()
    await expect(drawer).toBeHidden()
    // Closing it went nowhere.
    await expect(page.getByRole('heading', { level: 1, name: 'Staff' })).toBeVisible()
  })

  test('an unknown address shows "Page not found" (SHELL-13)', async ({ page }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await page.goto('/this-page-does-not-exist')
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible()
    await expect(
      page.getByText('That address does not match any page in the Admin portal.'),
    ).toBeVisible()

    await page.getByRole('link', { name: 'Go to the dashboard' }).click()
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/)
  })
})

test.describe('search', () => {
  test('the search button in the top bar opens the search (SHELL-04)', async ({
    page,
  }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await expect(palette(page)).toBeHidden()
    await page
      .getByRole('banner')
      .getByRole('button', { name: /^Search assets…/ })
      .click()
    await expect(palette(page)).toBeVisible()
    await expect(paletteInput(page)).toBeVisible()
    await expect(paletteInput(page)).toBeFocused()
  })

  test('search closes with Esc or the same shortcut, and focus is back on the page (SHELL-05)', async ({
    page,
  }) => {
    await signInAsAdmin(page, accounts.admin.email)
    // Where the keyboard is: not in a dialog, and the page is no longer
    // hidden behind one.
    const focus = () =>
      page.evaluate(() => {
        const active = document.activeElement
        const main = document.querySelector('main')
        return {
          inDialog: active?.closest('[role=dialog]') != null,
          pageHidden: main?.closest('[aria-hidden=true], [inert]') != null,
        }
      })
    const onThePage = { inDialog: false, pageHidden: false }

    await page.keyboard.press('Control+k')
    await expect(paletteInput(page)).toBeFocused()
    expect(await focus()).toEqual({ inDialog: true, pageHidden: true })
    await page.keyboard.press('Control+k')
    await expect(palette(page)).toHaveCount(0)
    await expect.poll(focus).toEqual(onThePage)

    await page.keyboard.press('Control+k')
    await expect(paletteInput(page)).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(palette(page)).toHaveCount(0)
    await expect.poll(focus).toEqual(onThePage)

    // The page has the keyboard again: its shortcut still works.
    await page.keyboard.press('Control+k')
    await expect(paletteInput(page)).toBeFocused()
  })

  test('search jumps to a page (SHELL-06)', async ({ page }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await page.keyboard.press('Control+k')
    await paletteInput(page).fill('roles')

    const pages = palette(page).getByRole('group', { name: 'Go to' })
    await expect(pages.getByRole('option')).toHaveText(['Roles'])
    await pages.getByRole('option', { name: 'Roles' }).click()

    await expect(page.getByRole('heading', { level: 1, name: 'Roles' })).toBeVisible()
    await expect(page).toHaveURL(/\/roles$/)
    await expect(palette(page)).toBeHidden()
  })

  test('search shows the exact asset ID first, and says when nothing matches (SHELL-07)', async ({
    page,
  }) => {
    // Ten assets whose IDs all contain "QA-A-PAL-1". The one that is exactly
    // that is the last of them in the collection, and still has to come first.
    const ids = Array.from({ length: 9 }, (_, index) => `qa-a-pal-${index}`)
    const exact = 'qa-a-pal-z'
    try {
      await Promise.all([
        ...ids.map((id, index) =>
          db.doc(`items/${id}`).set({
            assetId: `QA-A-PAL-1${index}`,
            name: `QA-A palette asset ${index}`,
            categoryId: 'cat-equipment',
            departmentId: 'dept-workshop',
            status: 'active',
          }),
        ),
        db.doc(`items/${exact}`).set({
          assetId: 'QA-A-PAL-1',
          name: 'QA-A palette exact',
          categoryId: 'cat-equipment',
          departmentId: 'dept-workshop',
          status: 'active',
        }),
      ])

      await signInAsAdmin(page, accounts.admin.email)
      await page.keyboard.press('Control+k')
      const assets = palette(page).getByRole('group', { name: 'Assets' })

      await paletteInput(page).fill('QA-2025-0001')
      await expect(assets.getByRole('option').first()).toContainText('QA-2025-0001')

      await paletteInput(page).fill('QA-A-PAL-1')
      await expect(assets.getByRole('option').first()).toContainText('QA-A palette exact')
      await expect(assets.getByRole('option')).toHaveCount(8)

      await paletteInput(page).fill('zzzz-nothing')
      await expect(palette(page).getByText('Nothing found.')).toBeVisible()
      await expect(palette(page).getByRole('option')).toHaveCount(0)
    } finally {
      await Promise.all([...ids, exact].map((id) => removeAsset(id)))
    }
  })

  test('Ctrl+K works while typing in a field (SHELL-08)', async ({ page }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await open(page, 'All assets')
    const field = page.getByLabel('Search assets', { exact: true })
    await field.click()
    await expect(field).toBeFocused()

    await page.keyboard.press('Control+k')
    await expect(palette(page)).toBeVisible()
    await expect(paletteInput(page)).toBeFocused()
    // Nothing went into the field underneath, nor into the address.
    await expect(field).toHaveValue('')
    await expect(paletteInput(page)).toHaveValue('')
    await expect(page).toHaveURL(/\/assets$/)
  })
})

test.describe('top bar', () => {
  test('the theme switch changes and remembers the theme (SHELL-10)', async ({
    page,
  }) => {
    await signInAsAdmin(page, accounts.admin.email)
    expect(await isDark(page)).toBe(false)
    const lightBackground = await page.evaluate(
      () => getComputedStyle(document.body).backgroundColor,
    )

    await page.getByRole('button', { name: 'Switch to dark theme' }).click()
    await expect(
      page.getByRole('button', { name: 'Switch to light theme' }),
    ).toBeVisible()
    expect(await isDark(page)).toBe(true)
    // It really looks different, not only a class on the page.
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
      .not.toBe(lightBackground)

    await page.reload()
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
    expect(await isDark(page)).toBe(true)

    await page.getByRole('button', { name: 'Switch to light theme' }).click()
    await expect(page.getByRole('button', { name: 'Switch to dark theme' })).toBeVisible()
    expect(await isDark(page)).toBe(false)
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
      .toBe(lightBackground)
  })

  test('the account menu shows who is signed in (SHELL-12)', async ({ page }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await page.getByRole('button', { name: 'Account menu' }).click()
    const menu = page.getByRole('menu')
    await expect(
      menu.getByText(accounts.admin.displayName, { exact: true }),
    ).toBeVisible()
    await expect(menu.getByText(accounts.admin.email, { exact: true })).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: 'Sign out' })).toBeVisible()
  })

  test('the backend badge reads "Emulators" on the local site (SHELL-15)', async ({
    page,
  }) => {
    // The other half of the case, no badge on the live site, needs the live site.
    await signInAsAdmin(page, accounts.admin.email)
    const badge = page.getByRole('banner').getByText('Emulators', { exact: true })
    await expect(badge).toBeVisible()
    await expect(badge).toHaveAttribute(
      'title',
      'Which Firebase backend this build is connected to',
    )
  })
})
