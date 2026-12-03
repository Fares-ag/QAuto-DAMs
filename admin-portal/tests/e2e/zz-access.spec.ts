// Sign-in and access: the cases of the QA catalogue (docs/qa/cases.json) that
// access.spec.ts and zz-p0.spec.ts do not already cover. Accounts a test
// changes are put back as the seed made them.
import { expect, test, type Page } from '@playwright/test'

import {
  accounts,
  emulatorAuth,
  emulatorDb,
  signIn,
  signInAsAdmin,
  waitForDoc,
} from './helpers'
import { choose, historyOf, open, secondBrowser, withAsset } from './support'

const db = emulatorDb()
const auth = emulatorAuth()

const SIGN_IN_REQUEST = '**/accounts:signInWithPassword**'
const FIRESTORE_REQUESTS = '**/google.firestore.v1.Firestore/**'
const LEGACY_WARNING = 'You can browse, but changes will be refused.'

const refusal = (page: Page) =>
  page.getByRole('heading', { name: 'No access to the Admin portal' })

/**
 * Goes to an address inside the portal the way following a link does: the
 * app stays loaded. (page.goto loads the whole app again, which a test only
 * needs when the case is about a reload or the address bar.)
 */
async function visit(page: Page, path: string) {
  await page.evaluate((to) => window.history.pushState(null, '', to), path)
}

/** The sign-in form's button, whatever it reads at the moment. */
const submitButton = (page: Page) =>
  page.getByRole('button', { name: /^(Sign in|Signing in…|Checking access…)$/ })

/**
 * Holds every request to `url` until the returned function is called, so the
 * page can be looked at while the request is still on its way.
 */
async function hold(page: Page, url: string) {
  let release = () => {}
  const released = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(url, async (route) => {
    await released
    await route.continue()
  })
  return release
}

/** A seeded account exactly as the seed made it: profile and claims. */
async function snapshotAccount(uid: string) {
  const profile = db.doc(`users/${uid}`)
  const before = (await profile.get()).data()
  const claims = (await auth.getUser(uid)).customClaims ?? null
  return async () => {
    await auth.setCustomUserClaims(uid, claims)
    if (before === undefined) await profile.delete()
    else await profile.set(before)
  }
}

test.describe('who gets in', () => {
  test('a view-only user is refused, also at an address typed in directly (AUTH-07)', async ({
    page,
  }) => {
    await page.goto('/')
    await signIn(page, accounts.viewer.email)
    await expect(refusal(page)).toBeVisible()
    await expect(page.getByText(`${accounts.viewer.email} is not set up`)).toBeVisible()

    await page.goto('/users')
    await expect(refusal(page)).toBeVisible()
    await expect(page).toHaveURL(/\/no-access$/)
    await expect(page.getByRole('heading', { name: 'Users', exact: true })).toHaveCount(0)
  })

  test('opening the portal signed out goes to sign-in, with no page shown first (AUTH-28)', async ({
    page,
  }) => {
    // Notes whether the portal's navigation was ever put on screen.
    await page.addInitScript(() => {
      const state = window as unknown as { sawPortal: boolean }
      state.sawPortal = false
      new MutationObserver(() => {
        if (document.querySelector('nav[aria-label="Main"]')) state.sawPortal = true
      }).observe(document, { childList: true, subtree: true })
    })
    const sawPortal = () =>
      page.evaluate(() => (window as unknown as { sawPortal: boolean }).sawPortal)

    await page.goto('/')
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    await expect(page).toHaveURL(/\/login$/)
    expect(await sawPortal()).toBe(false)

    await page.goto('/users')
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    await expect(page).toHaveURL(/\/login\?redirect=%2Fusers$/)
    expect(await sawPortal()).toBe(false)
    await expect(page.getByRole('heading', { name: 'Users', exact: true })).toHaveCount(0)
  })

  test('someone already signed in skips the sign-in and refusal pages (AUTH-27)', async ({
    page,
  }) => {
    await signInAsAdmin(page, accounts.admin.email)

    await page.goto('/login')
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/)

    await page.goto('/no-access')
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/)
  })

  // One test per address, each in a browser that has never signed in.
  for (const target of ['//example.com', '/%5Cexample.com', '/login', '/no-access']) {
    test(`a trick redirect address is ignored: redirect=${target} (AUTH-17)`, async ({
      page,
      baseURL,
    }) => {
      const home = new URL(baseURL ?? '')
      const left: string[] = []
      page.on('framenavigated', (frame) => {
        if (frame === page.mainFrame() && !frame.url().startsWith(home.origin))
          left.push(frame.url())
      })

      await page.goto(`/login?redirect=${target}`)
      await signIn(page, accounts.admin.email)
      await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
      // It settles on the dashboard: no bounce back to the sign-in pages.
      await expect(page.getByText('Welcome back, Aisha.')).toBeVisible()
      expect(new URL(page.url()).origin).toBe(home.origin)
      expect(new URL(page.url()).pathname).toBe('/')
      expect(left).toEqual([])
    })
  }

  test('signing out in one tab signs out the other tabs (AUTH-33)', async ({ page }) => {
    await signInAsAdmin(page, accounts.admin.email)
    const second = await page.context().newPage()
    await second.goto('/assets')
    const assets = second.getByRole('table', { name: 'Assets' })
    await expect(assets.getByRole('row').nth(1)).toBeVisible()

    await page.getByRole('button', { name: 'Account menu' }).click()
    await page.getByRole('menuitem', { name: 'Sign out' }).click()
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()

    // The other tab is not touched: it finds out on its own.
    await expect(second.getByRole('heading', { name: 'Sign in' })).toBeVisible({
      timeout: 20_000,
    })
    await expect(second).toHaveURL(/\/login/)
    await expect(assets).toHaveCount(0)
    await expect(second.getByRole('navigation', { name: 'Main' })).toHaveCount(0)
    // And the tab that signed out stays signed out.
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toHaveCount(0)
  })
})

test.describe('the sign-in form', () => {
  test('an unknown email gets the same message as a wrong password (AUTH-11)', async ({
    page,
  }) => {
    await page.goto('/login')
    await signIn(page, accounts.admin.email, 'not-the-password')
    const alert = page.getByRole('alert')
    await expect(alert).toHaveText('Incorrect email or password.')
    const forWrongPassword = await alert.innerText()

    await page.reload()
    await signIn(page, 'nobody@qauto.test', 'whatever-1')
    await expect(alert).toHaveText('Incorrect email or password.')
    expect(await alert.innerText()).toBe(forWrongPassword)
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  })

  test('forgot password answers the same for an unknown email (AUTH-19)', async ({
    page,
  }) => {
    await page.goto('/login')
    await page.getByLabel('Email').fill('nobody@qauto.test')
    await page.getByRole('button', { name: 'Forgot password?' }).click()
    await expect(page.getByRole('status')).toHaveText(
      'If an account exists for nobody@qauto.test, a password reset link has been sent to it.',
    )
    // Nothing gives away that there is no such account.
    await expect(page.getByRole('alert')).toHaveCount(0)

    // Word for word what an address that does have an account gets.
    await page.getByLabel('Email').fill(accounts.operator.email)
    await page.getByRole('button', { name: 'Forgot password?' }).click()
    await expect(page.getByRole('status')).toHaveText(
      `If an account exists for ${accounts.operator.email}, a password reset link has been sent to it.`,
    )
  })

  test('the password can be shown and hidden again (AUTH-21)', async ({ page }) => {
    await page.goto('/login')
    const password = page.getByLabel('Password', { exact: true })
    await password.fill('Secret-123')
    await expect(password).toHaveAttribute('type', 'password')

    await page.getByRole('button', { name: 'Show password' }).click()
    await expect(password).toHaveAttribute('type', 'text')
    await expect(password).toHaveValue('Secret-123')
    await expect(page.getByRole('button', { name: 'Show password' })).toHaveCount(0)

    await page.getByRole('button', { name: 'Hide password' }).click()
    await expect(password).toHaveAttribute('type', 'password')
    await expect(page.getByRole('button', { name: 'Show password' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Hide password' })).toHaveCount(0)
  })

  test('the sign-in button waits for both fields, and Enter submits (AUTH-22)', async ({
    page,
  }) => {
    await page.goto('/login')
    const button = submitButton(page)
    await expect(button).toHaveText('Sign in')
    await expect(button).toBeDisabled()
    await page.getByLabel('Email').fill(accounts.admin.email)
    await expect(button).toBeDisabled()
    await page.getByLabel('Email').fill('')
    await page.getByLabel('Password', { exact: true }).fill('Passw0rd!')
    await expect(button).toBeDisabled()
    await page.getByLabel('Email').fill(accounts.admin.email)
    await expect(button).toBeEnabled()

    // Each step of signing in is held back long enough to read the button.
    const letSignInThrough = await hold(page, SIGN_IN_REQUEST)
    const letProfileThrough = await hold(page, FIRESTORE_REQUESTS)
    await page.getByLabel('Password', { exact: true }).press('Enter')
    await expect(button).toHaveText('Signing in…')
    await expect(button).toBeDisabled()
    letSignInThrough()
    await expect(button).toHaveText('Checking access…')
    letProfileThrough()
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
  })

  test('an invalid email address is refused politely (AUTH-23)', async ({ page }) => {
    await page.goto('/login')
    await signIn(page, 'not-an-email', 'whatever-1')
    await expect(page.getByRole('alert')).toHaveText('Enter a valid email address.')
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  })

  test('signing in while offline explains the problem (AUTH-25)', async ({
    page,
    context,
  }) => {
    await page.goto('/login')
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
    await context.setOffline(true)
    try {
      await signIn(page, accounts.admin.email)
      await expect(page.getByRole('alert')).toHaveText(
        'Could not reach the server. Check your connection and try again.',
      )
      // The form is usable again for another try.
      await expect(submitButton(page)).toBeEnabled()
    } finally {
      await context.setOffline(false)
    }
  })

  test('"Forgot password?" cannot be used while a sign-in is in progress (AUTH-26)', async ({
    page,
  }) => {
    await page.goto('/login')
    const forgot = page.getByRole('button', { name: 'Forgot password?' })
    await expect(forgot).toBeEnabled()

    const letSignInThrough = await hold(page, SIGN_IN_REQUEST)
    await signIn(page, accounts.admin.email, 'not-the-password')
    await expect(submitButton(page)).toHaveText('Signing in…')
    await expect(forgot).toBeDisabled()

    letSignInThrough()
    await expect(page.getByRole('alert')).toHaveText('Incorrect email or password.')
    await expect(forgot).toBeEnabled()
  })
})

test.describe('an old-style administrator', () => {
  const legacy = accounts.legacyAdmin

  test('has changes refused with a clear message (AUTH-13)', async ({ page }) => {
    // QA-2025-0010 is Inactive in the seed, so another status is picked.
    const { id, data } = await waitForDoc('items', 'assetId', 'QA-2025-0010')
    const asset = db.doc(`items/${id}`)
    const picked = data.status === 'maintenance' ? 'Retired' : 'Maintenance'
    try {
      await signInAsAdmin(page, legacy.email)
      await expect(page.getByText(LEGACY_WARNING)).toBeVisible()

      await visit(page, `/assets/${id}`)
      await page.getByRole('button', { name: 'Change status' }).click()
      await page.getByRole('menuitem', { name: picked, exact: true }).click()
      await expect(page.getByText('You do not have permission to do that.')).toBeVisible()
      await expect(page.getByText(`Status changed to ${picked}.`)).toHaveCount(0)

      await page.reload()
      await expect(page.getByText('QA-2025-0010', { exact: true }).first()).toBeVisible()
      await page.getByRole('button', { name: 'Change status' }).click()
      // Still offered, so it is still not the asset's status.
      await expect(
        page.getByRole('menuitem', { name: picked, exact: true }),
      ).toBeVisible()
      expect((await asset.get()).data()?.status).toBe(data.status)
      expect(await historyOf(id, 'status_update')).toHaveLength(0)
    } finally {
      await asset.set(data)
    }
  })

  test('loses the warning without a reload once the role is applied to them (AUTH-14)', async ({
    page,
    browser,
    baseURL,
  }) => {
    const restore = await snapshotAccount(legacy.uid)
    const admin = await secondBrowser(browser, baseURL)
    try {
      await withAsset('qa-a-auth14', { assetId: 'QA-A-AUTH14' }, async () => {
        await signInAsAdmin(page, legacy.email)
        await expect(page.getByText(LEGACY_WARNING)).toBeVisible()

        await signInAsAdmin(admin.page, accounts.admin.email)
        await open(admin.page, 'Roles')
        const card = admin.page.getByRole('listitem', { name: 'Admin', exact: true })
        await card.getByRole('button', { name: 'Apply to users' }).click()
        await expect(
          admin.page.getByText(/^Applied Admin to \d+ users?\.$/),
        ).toBeVisible()

        // The portal watches the profile, so the banner goes on its own:
        // there is no "Check again" left to press by the time it is repaired.
        await expect(page.getByText(LEGACY_WARNING)).toHaveCount(0)
        await expect(page.getByRole('button', { name: 'Check again' })).toHaveCount(0)

        // And changes are accepted now.
        await visit(page, '/assets/qa-a-auth14')
        await page.getByRole('button', { name: 'Change status' }).click()
        await page.getByRole('menuitem', { name: 'Maintenance', exact: true }).click()
        await expect(page.getByText('Status changed to Maintenance.')).toBeVisible()
        await expect
          .poll(async () => (await historyOf('qa-a-auth14', 'status_update')).length)
          .toBe(1)
        expect(await historyOf('qa-a-auth14', 'status_update')).toMatchObject([
          { actorId: legacy.uid, metadata: { status: 'maintenance' } },
        ])
      })
    } finally {
      await admin.context.close()
      await restore()
    }
  })

  test('"Check again" clears the warning when only the sign-in was repaired (AUTH-14)', async ({
    page,
  }) => {
    const restore = await snapshotAccount(legacy.uid)
    try {
      await withAsset('qa-a-auth14b', { assetId: 'QA-A-AUTH14B' }, async () => {
        await signInAsAdmin(page, legacy.email)
        await expect(page.getByText(LEGACY_WARNING)).toBeVisible()

        // Administrator access granted on the account itself. The profile
        // does not change, so nothing tells the open page.
        await auth.setCustomUserClaims(legacy.uid, { admin: true })
        await expect(page.getByText(LEGACY_WARNING)).toBeVisible()

        await page.getByRole('button', { name: 'Check again' }).click()
        await expect(page.getByText(LEGACY_WARNING)).toHaveCount(0)

        await visit(page, '/assets/qa-a-auth14b')
        await page.getByRole('button', { name: 'Change status' }).click()
        await page.getByRole('menuitem', { name: 'Retired', exact: true }).click()
        await expect(page.getByText('Status changed to Retired.')).toBeVisible()
        await expect
          .poll(
            async () =>
              (await db.doc('items/qa-a-auth14b').get()).data()?.status as unknown,
          )
          .toBe('retired')
      })
    } finally {
      await restore()
    }
  })
})

test.describe('"Check again" on the refusal page', () => {
  test('someone made an administrator gets in without signing in again (AUTH-29)', async ({
    page,
    browser,
    baseURL,
  }) => {
    const target = accounts.roleTarget
    const restore = await snapshotAccount(target.uid)
    const admin = await secondBrowser(browser, baseURL)
    try {
      await page.goto('/')
      await signIn(page, target.email)
      await expect(refusal(page)).toBeVisible()
      await expect(page.getByRole('button', { name: 'Check again' })).toBeEnabled()

      await signInAsAdmin(admin.page, accounts.admin.email)
      await open(admin.page, 'Users')
      await admin.page
        .getByRole('row')
        .filter({ hasText: target.email })
        .getByRole('button', { name: /^Actions for/ })
        .click()
      await admin.page.getByRole('menuitem', { name: 'Edit' }).click()
      await choose(admin.page, 'Role', 'Admin')
      await admin.page.getByRole('button', { name: 'Save' }).click()
      await expect
        .poll(
          async () =>
            (await db.doc(`users/${target.uid}`).get()).data()?.roleId as unknown,
        )
        .toBe('adminset')

      // The refusal page watches the profile too: the dashboard opens
      // without "Check again" being pressed, and without a new sign-in.
      await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible({
        timeout: 20_000,
      })
      await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/$/)
      await expect(page.getByText(LEGACY_WARNING)).toHaveCount(0)
    } finally {
      await admin.context.close()
      await restore()
    }
  })

  test('lets in an account that was set up after it was refused (AUTH-29)', async ({
    page,
  }) => {
    // An account with no profile cannot watch for one: the rules refuse the
    // read. This is the case the button exists for.
    const target = accounts.noProfile
    const restore = await snapshotAccount(target.uid)
    try {
      await page.goto('/')
      await signIn(page, target.email)
      await expect(refusal(page)).toBeVisible()

      const adminProfile = (await db.doc(`users/${accounts.admin.uid}`).get()).data()
      await auth.setCustomUserClaims(target.uid, { admin: true })
      await db.doc(`users/${target.uid}`).set({
        email: target.email,
        name: target.displayName,
        displayName: target.displayName,
        roleId: 'adminset',
        role: 'adminset',
        permissions: adminProfile?.permissions as string[],
        isActive: true,
        isDisabled: false,
      })
      // Still refused: nothing has been pressed.
      await expect(refusal(page)).toBeVisible()

      await page.getByRole('button', { name: 'Check again' }).click()
      await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
      await expect(page.getByText('Welcome back, Nadia.')).toBeVisible()
    } finally {
      await restore()
    }
  })
})
