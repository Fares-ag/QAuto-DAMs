// Who gets into the portal, end to end: the real app, real Firebase Auth and
// the real security rules, on the emulators.
import { expect, test } from '@playwright/test'

import { accounts, signIn, signInAsAdmin } from './helpers'

test.describe('sign-in and access', () => {
  test('an administrator gets in and can sign out', async ({ page }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await expect(page.getByText('Welcome back, Aisha.')).toBeVisible()
    // No legacy-access warning for a properly provisioned admin.
    await expect(page.getByText('changes will be refused')).toHaveCount(0)

    await page.getByRole('button', { name: 'Account menu' }).click()
    await expect(page.getByText(accounts.admin.email)).toBeVisible()
    await page.getByRole('menuitem', { name: 'Sign out' }).click()

    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    await expect(page).toHaveURL(/\/login/)
  })

  test('signing out leaves no cached data in the browser', async ({ page }) => {
    const firestoreCaches = () =>
      page.evaluate(async () =>
        (await indexedDB.databases())
          .map((database) => database.name ?? '')
          .filter((name) => name.startsWith('firestore/')),
      )

    await signInAsAdmin(page, accounts.admin.email)
    // Visiting the asset list puts every asset in the local cache.
    await page.getByRole('link', { name: 'All assets' }).click()
    await expect(page.getByRole('table', { name: 'Assets' })).toBeVisible()
    expect(await firestoreCaches()).not.toEqual([])

    await page.getByRole('button', { name: 'Account menu' }).click()
    await page.getByRole('menuitem', { name: 'Sign out' }).click()
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()

    // The page reloads itself once the cache is cleared; a look that lands
    // on that reload is simply taken again.
    await expect
      .poll(() => firestoreCaches().catch(() => ['(page is reloading)']))
      .toEqual([])
  })

  test('the session survives a reload', async ({ page }) => {
    await signInAsAdmin(page, accounts.admin.email)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  })

  test('an operator is refused, and can sign out from the refusal', async ({ page }) => {
    await page.goto('/')
    await signIn(page, accounts.operator.email)

    await expect(
      page.getByRole('heading', { name: 'No access to the Admin portal' }),
    ).toBeVisible()
    await expect(page.getByText(`${accounts.operator.email} is not set up`)).toBeVisible()
    await expect(page).toHaveURL(/\/no-access/)

    // The portal's pages stay closed to them.
    await page.goto('/assets')
    await expect(
      page.getByRole('heading', { name: 'No access to the Admin portal' }),
    ).toBeVisible()

    await page.getByRole('button', { name: 'Sign out' }).click()
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  })

  test('a finance user is refused', async ({ page }) => {
    await page.goto('/')
    await signIn(page, accounts.finance.email)
    await expect(
      page.getByRole('heading', { name: 'No access to the Admin portal' }),
    ).toBeVisible()
  })

  test('an account nobody provisioned is refused', async ({ page }) => {
    await page.goto('/')
    await signIn(page, accounts.noProfile.email)
    await expect(
      page.getByRole('heading', { name: 'No access to the Admin portal' }),
    ).toBeVisible()
  })

  test('a disabled account cannot sign in', async ({ page }) => {
    await page.goto('/')
    await signIn(page, accounts.disabled.email)
    await expect(page.getByRole('alert')).toHaveText(
      'This account has been disabled. Contact your administrator.',
    )
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  })

  test('a wrong password gives one neutral message', async ({ page }) => {
    await page.goto('/')
    await signIn(page, accounts.admin.email, 'not-the-password')
    await expect(page.getByRole('alert')).toHaveText('Incorrect email or password.')

    // The same message for an address with no account: no way to probe.
    await signIn(page, 'nobody@qauto.test', 'whatever-1')
    await expect(page.getByRole('alert')).toHaveText('Incorrect email or password.')
  })

  test('a legacy admin profile is admitted with a warning', async ({ page }) => {
    await signInAsAdmin(page, accounts.legacyAdmin.email)
    await expect(
      page.getByText('You can browse, but changes will be refused.'),
    ).toBeVisible()
  })

  test('a deep link is kept across sign-in', async ({ page }) => {
    await page.goto('/assets?status=pending')
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    await expect(page).toHaveURL(/\/login\?redirect=/)

    await signIn(page, accounts.admin.email)
    await expect(page.getByRole('heading', { name: 'All assets' })).toBeVisible()
    await expect(page).toHaveURL(/\/assets\?status=pending/)
  })

  test('a redirect to another site is ignored', async ({ page, baseURL }) => {
    await page.goto('/login?redirect=https%3A%2F%2Fevil.example%2F')
    await signIn(page, accounts.admin.email)
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
    expect(new URL(page.url()).origin).toBe(new URL(baseURL ?? '').origin)
  })

  test('forgot password asks for the email first, then answers neutrally', async ({
    page,
  }) => {
    await page.goto('/login')
    await page.getByRole('button', { name: 'Forgot password?' }).click()
    await expect(page.getByRole('alert')).toContainText('Enter your email above')

    await page.getByLabel('Email').fill('nobody@qauto.test')
    await page.getByRole('button', { name: 'Forgot password?' }).click()
    await expect(page.getByRole('status')).toHaveText(
      'If an account exists for nobody@qauto.test, a password reset link has been sent to it.',
    )
  })
})
